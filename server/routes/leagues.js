const express = require('express');
const crypto = require('crypto');
const { sql } = require('../database');
const { requireAuth } = require('../auth');
const { rateLimit } = require('../rateLimit');
const { loadScoring, activeMembership, leaveLeague, leagueView, newCode, MAX_MEMBERS } = require('../health/leagues');

const router = express.Router();
router.use(requireAuth);

const joinLimit = rateLimit([{ scope: 'league-join', by: 'ip', max: 20, windowMinutes: 15 }]);

router.get('/', async (req, res, next) => {
  try {
    res.json(await leagueView(req.userId));
  } catch (err) {
    next(err);
  }
});

// Both ways in need a Health profile, a real account and no current league.
async function canPlay(req, res, next) {
  try {
    if (req.user.is_demo) {
      return res.status(403).json({ error: 'Create your own account to play in a league with friends.' });
    }
    const [profile] = await sql`SELECT time_zone FROM health_profiles WHERE user_id = ${req.userId}`;
    if (!profile) return res.status(400).json({ error: 'Join Health first' });
    if (await activeMembership(req.userId)) {
      return res.status(409).json({ error: 'You’re already in a league. Leave it first to join another.' });
    }
    const s = await loadScoring();
    req.week = s.mondayOf(s.todayIn(profile.time_zone));
    req.nextWeek = s.addDays(req.week, 7);
    next();
  } catch (err) {
    next(err);
  }
}

router.post('/', canPlay, async (req, res, next) => {
  try {
    const name = String(req.body?.name ?? '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 32);
    if (!name) return res.status(400).json({ error: 'Give your league a name' });
    const id = crypto.randomUUID();
    await sql`
      INSERT INTO health_leagues (id, name, code, owner_id, start_week)
      VALUES (${id}, ${name}, ${newCode()}, ${req.userId}, ${req.week})
    `;
    await sql`
      INSERT INTO health_league_members (id, league_id, user_id, joined_week)
      VALUES (${crypto.randomUUID()}, ${id}, ${req.userId}, ${req.week})
    `;
    res.status(201).json(await leagueView(req.userId));
  } catch (err) {
    next(err);
  }
});

router.post('/join', joinLimit, canPlay, async (req, res, next) => {
  try {
    const code = String(req.body?.code ?? '')
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, '');
    const [league] = await sql`SELECT * FROM health_leagues WHERE code = ${code}`;
    if (!league) {
      await res.locals.recordAuthFailure();
      return res.status(404).json({ error: 'No league has that code. Check it with your friend.' });
    }
    // Joining in the first week plays right away. After that a new team starts
    // on Monday, so nobody's game changes halfway through.
    const week = league.start_week >= req.week ? req.week : req.nextWeek;
    const [added] = await sql`
      INSERT INTO health_league_members (id, league_id, user_id, joined_week)
      SELECT ${crypto.randomUUID()}, ${league.id}, ${req.userId}, ${week}
      WHERE (SELECT COUNT(*) FROM health_league_members WHERE league_id = ${league.id} AND left_week IS NULL) < ${MAX_MEMBERS}
      RETURNING id
    `;
    if (!added) return res.status(409).json({ error: `That league is full. The most is ${MAX_MEMBERS} teams.` });
    res.status(201).json(await leagueView(req.userId));
  } catch (err) {
    next(err);
  }
});

router.post('/leave', async (req, res, next) => {
  try {
    await leaveLeague(req.userId);
    res.json({ league: null });
  } catch (err) {
    next(err);
  }
});

// A fresh code, for when the old one has been passed around too far.
router.post('/new-code', async (req, res, next) => {
  try {
    const [row] = await sql`UPDATE health_leagues SET code = ${newCode()} WHERE owner_id = ${req.userId} RETURNING id`;
    if (!row) return res.status(403).json({ error: 'Only the person who runs the league can do that' });
    res.json(await leagueView(req.userId));
  } catch (err) {
    next(err);
  }
});

router.delete('/members/:id', async (req, res, next) => {
  try {
    const mine = await activeMembership(req.userId);
    if (!mine || mine.owner_id !== req.userId) {
      return res.status(403).json({ error: 'Only the person who runs the league can do that' });
    }
    const [member] = await sql`
      SELECT user_id FROM health_league_members
      WHERE id = ${req.params.id} AND league_id = ${mine.league_id} AND left_week IS NULL AND user_id <> ${req.userId}
    `;
    if (!member) return res.status(404).json({ error: 'That team isn’t in your league' });
    await leaveLeague(member.user_id);
    res.json(await leagueView(req.userId));
  } catch (err) {
    next(err);
  }
});

module.exports = router;
