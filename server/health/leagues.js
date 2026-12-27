const crypto = require('crypto');
const { sql } = require('../database');

// scoring.mjs is shared with the browser, so it's an ES module.
let scoring;
const loadScoring = () => (scoring ??= import('./scoring.mjs'));

const MAX_MEMBERS = 12;
// No 0/O, 1/I/L: codes get read out loud and typed on phones.
const CODE_LETTERS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const newCode = () => Array.from({ length: 8 }, () => CODE_LETTERS[crypto.randomInt(CODE_LETTERS.length)]).join('');

async function activeMembership(userId) {
  const [row] = await sql`
    SELECT m.*, l.name, l.code, l.owner_id, l.start_week
    FROM health_league_members m JOIN health_leagues l ON l.id = m.league_id
    WHERE m.user_id = ${userId} AND m.left_week IS NULL
  `;
  return row;
}

// Leaves the current league, if any. The owner's role passes to whoever joined
// next, and a league with nobody left is deleted.
async function leaveLeague(userId) {
  const s = await loadScoring();
  const mine = await activeMembership(userId);
  if (!mine) return false;
  await finalizeWeeks(mine.league_id, mine.start_week);
  await sql`UPDATE health_league_members SET left_week = ${s.mondayOf(s.todayIn())} WHERE id = ${mine.id}`;
  const [heir] = await sql`
    SELECT user_id FROM health_league_members
    WHERE league_id = ${mine.league_id} AND left_week IS NULL ORDER BY joined_at, id LIMIT 1
  `;
  if (!heir) {
    await sql`DELETE FROM health_league_weeks WHERE league_id = ${mine.league_id}`;
    await sql`DELETE FROM health_league_members WHERE league_id = ${mine.league_id}`;
    await sql`DELETE FROM health_leagues WHERE id = ${mine.league_id}`;
  } else if (mine.owner_id === userId) {
    await sql`UPDATE health_leagues SET owner_id = ${heir.user_id} WHERE id = ${mine.league_id}`;
  }
  return true;
}

// One scorer per member. Only totals ever leave this file.
async function loadScorers(members, from) {
  const s = await loadScoring();
  const ids = members.map((m) => m.user_id);
  if (!ids.length) return new Map();
  const profiles = await sql`SELECT * FROM health_profiles WHERE user_id = ANY(${ids})`;
  const rows = await sql`SELECT user_id, date, data FROM health_days WHERE user_id = ANY(${ids}) AND date >= ${from}`;
  const byUser = {};
  rows.forEach((r) => ((byUser[r.user_id] ??= {})[r.date] = r.data));
  return new Map(
    members.flatMap((m) => {
      const p = profiles.find((x) => x.user_id === m.user_id);
      if (!p) return [];
      const today = s.todayIn(p.time_zone);
      const score = s.createScorer({
        days: byUser[m.user_id] || {},
        water: p.water_target,
        start: p.start_date,
        today
      });
      return [[m.id, { team: p.team, score }]];
    })
  );
}

const playedIn = (week) => (m) => m.joined_week <= week && (!m.left_week || week < m.left_week);

function playWeek(s, members, scorers, week, index) {
  const ids = members.filter((m) => playedIn(week)(m) && scorers.has(m.id)).map((m) => m.id);
  const totals = new Map(ids.map((id) => [id, scorers.get(id).score.week(week)]));
  const versus = new Map();
  s.pairings(ids, index).forEach(([a, b]) => {
    versus.set(a, b);
    if (b) versus.set(b, a);
  });
  return ids.map((id) => {
    const mine = totals.get(id);
    const against = versus.get(id) ?? null;
    const others = ids.filter((x) => x !== id).map((x) => totals.get(x));
    let foe = null;
    if (against) foe = totals.get(against);
    else if (others.length) {
      const avg = (f) => others.reduce((t, o) => t + o[f], 0) / others.length;
      foe = { total: avg('total'), sleep: avg('sleep') };
    }
    const usual = scorers.get(id).score.usualWeek(week);
    const won = foe && s.winner(mine, foe);
    return {
      member: id,
      score: mine.total,
      against,
      theirs: foe ? foe.total : null,
      won: foe ? (won === null ? null : won === 'a') : undefined,
      beatUsual: usual === null ? undefined : mine.total > usual
    };
  });
}

// Once a week locks its results are written down, so later edits, departures
// and deleted accounts can't change who won.
async function finalizeWeeks(leagueId, startWeek) {
  const s = await loadScoring();
  const done = new Set(
    (await sql`SELECT week FROM health_league_weeks WHERE league_id = ${leagueId}`).map((r) => r.week)
  );
  const due = [];
  for (let w = startWeek; s.isLocked(w); w = s.addDays(w, 7)) if (!done.has(w)) due.push(w);
  if (!due.length) return;
  const members = await sql`SELECT * FROM health_league_members WHERE league_id = ${leagueId} ORDER BY joined_at, id`;
  const scorers = await loadScorers(members, s.addDays(due[0], -63));
  for (const week of due) {
    const results = playWeek(s, members, scorers, week, s.daysBetween(startWeek, week) / 7);
    await sql`
      INSERT INTO health_league_weeks (league_id, week, results)
      VALUES (${leagueId}, ${week}, ${JSON.stringify(results)}::jsonb) ON CONFLICT DO NOTHING
    `;
  }
}

// What a member may see: everyone's team name, scores and record, plus points per
// category for the one team they play this week. Never what anyone logged, no
// emails, no account ids and nothing from the budgeting side.
async function leagueView(userId) {
  const s = await loadScoring();
  const mine = await activeMembership(userId);
  if (!mine) return { league: null };
  await finalizeWeeks(mine.league_id, mine.start_week);

  const members = await sql`
    SELECT * FROM health_league_members WHERE league_id = ${mine.league_id} ORDER BY joined_at, id
  `;
  const [me] = await sql`SELECT time_zone FROM health_profiles WHERE user_id = ${userId}`;
  const week = s.mondayOf(s.todayIn(me?.time_zone));
  const index = Math.max(0, s.daysBetween(mine.start_week, week) / 7);
  const season = Math.floor(index / s.SEASON_WEEKS);
  const seasonStart = s.addDays(mine.start_week, season * s.SEASON_WEEKS * 7);
  const played = await sql`
    SELECT week, results FROM health_league_weeks
    WHERE league_id = ${mine.league_id} AND week >= ${seasonStart} ORDER BY week
  `;

  const active = members.filter((m) => !m.left_week);
  const scorers = await loadScorers(active, s.addDays(week, -63));
  const live = playWeek(s, active, scorers, week, index);
  const round = (n) => (n == null ? null : Math.round(n * 10) / 10);

  const record = new Map(active.map((m) => [m.id, { won: 0, lost: 0, tied: 0 }]));
  const tally = (id, won) => {
    const r = record.get(id);
    if (r && won !== undefined) r[won === null ? 'tied' : won ? 'won' : 'lost']++;
  };
  played.forEach((w) =>
    w.results.forEach((r) => {
      tally(r.member, r.won);
      tally(r.member, r.beatUsual);
    })
  );

  const teams = active
    .filter((m) => scorers.has(m.id))
    .map((m) => ({
      id: m.id,
      team: scorers.get(m.id).team,
      me: m.user_id === userId,
      owner: m.user_id === mine.owner_id,
      startsNextWeek: m.joined_week > week,
      ...record.get(m.id),
      score: round(scorers.get(m.id).score.week(week).total),
      projected: round(scorers.get(m.id).score.projected(week))
    }));
  // Points per category for this week's opponent, or the average on a bye.
  const myGame = live.find((g) => g.member === mine.id);
  const rivals = !myGame
    ? []
    : myGame.against
      ? [myGame.against]
      : live.map((g) => g.member).filter((id) => id !== mine.id);
  const rivalWeeks = rivals.map((id) => scorers.get(id).score.week(week));
  const opponentPoints = rivalWeeks.length
    ? Object.fromEntries(s.DAILY.map((c) => [c, round(rivalWeeks.reduce((t, w) => t + w[c], 0) / rivalWeeks.length)]))
    : null;

  const nameOf = (id) => (id ? teams.find((t) => t.id === id)?.team || 'Former member' : 'League average');

  return {
    league: {
      name: mine.name,
      code: mine.code,
      owner: mine.owner_id === userId,
      maxMembers: MAX_MEMBERS,
      season: season + 1,
      week: (index % s.SEASON_WEEKS) + 1,
      teams,
      opponentPoints,
      games: live
        .filter((g, i) => !g.against || live.findIndex((x) => x.member === g.against) > i)
        .map((g) => ({ a: g.member, b: g.against, theirs: round(g.theirs) })),
      results: played
        .map((w) => ({
          week: s.daysBetween(seasonStart, w.week) / 7 + 1,
          r: w.results.find((x) => x.member === mine.id)
        }))
        .filter((x) => x.r)
        .map(({ week: n, r }) => ({
          week: n,
          score: round(r.score),
          theirs: round(r.theirs),
          won: r.won === undefined ? undefined : r.won,
          against: nameOf(r.against)
        }))
    }
  };
}

module.exports = { loadScoring, activeMembership, leaveLeague, leagueView, newCode, MAX_MEMBERS };
