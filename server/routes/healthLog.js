const express = require('express');
const { sql } = require('../database');
const { requireAuth } = require('../auth');
const { loadScoring, leaveLeague } = require('../health/leagues');
const { readFood } = require('../health/foodAi');
const { syncStatus, createSyncKey, removeSyncKey } = require('./healthSync');
const { bucketKey, countRecent, recordAttempt } = require('../rateLimit');

// The Health section: opt-in, private to the account. /api/health is already
// the uptime check, so this lives at /api/health-log.
const router = express.Router();
router.use(requireAuth);

const FOOD_CHARS = 300;
const FOOD_PER_DAY = 30; // descriptions per account, so nobody can run up the AI bill
const HISTORY_DAYS = 130; // enough for four-week averages and a full season

const cleanTeam = (team) =>
  String(team ?? '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 24) || 'My team';
const cleanWater = (water) => Math.min(160, Math.max(40, Math.round(Number(water)) || 90));
const cleanZone = (tz) => (typeof tz === 'string' && /^[A-Za-z0-9_+\-/]{1,64}$/.test(tz) ? tz : 'America/Chicago');

async function getProfile(userId) {
  const [row] = await sql`SELECT * FROM health_profiles WHERE user_id = ${userId}`;
  return row;
}

async function getDays(userId, from) {
  const rows = await sql`SELECT date, data FROM health_days WHERE user_id = ${userId} AND date >= ${from}`;
  return Object.fromEntries(rows.map((r) => [r.date, r.data]));
}

router.get('/', async (req, res, next) => {
  try {
    const s = await loadScoring();
    const profile = await getProfile(req.userId);
    if (!profile) return res.json({ joined: false });
    const days = await getDays(req.userId, s.addDays(s.todayIn(profile.time_zone), -HISTORY_DAYS));
    const sync = await syncStatus(req.userId);
    res.json({ joined: true, team: profile.team, water: profile.water_target, start: profile.start_date, days, sync });
  } catch (err) {
    next(err);
  }
});

router.post('/join', async (req, res, next) => {
  try {
    const s = await loadScoring();
    const tz = cleanZone(req.body?.timeZone);
    await sql`
      INSERT INTO health_profiles (user_id, team, water_target, start_date, time_zone)
      VALUES (${req.userId}, ${cleanTeam(req.body?.team)}, 90, ${s.todayIn(tz)}, ${tz})
      ON CONFLICT (user_id) DO NOTHING
    `;
    const profile = await getProfile(req.userId);
    res
      .status(201)
      .json({ joined: true, team: profile.team, water: profile.water_target, start: profile.start_date, days: {} });
  } catch (err) {
    next(err);
  }
});

router.put('/profile', async (req, res, next) => {
  try {
    const { team, water, timeZone } = req.body || {};
    const [row] = await sql`
      UPDATE health_profiles
      SET team = ${cleanTeam(team)}, water_target = ${cleanWater(water)}, time_zone = ${cleanZone(timeZone)}
      WHERE user_id = ${req.userId} RETURNING user_id
    `;
    if (!row) return res.status(404).json({ error: 'Join Health first' });
    res.status(204).end();
  } catch (err) {
    next(err);
  }
});

router.put('/days/:date', async (req, res, next) => {
  try {
    const s = await loadScoring();
    const { date } = req.params;
    if (!s.isDate(date)) return res.status(400).json({ error: 'That isn’t a date' });
    const profile = await getProfile(req.userId);
    if (!profile) return res.status(404).json({ error: 'Join Health first' });
    // A locked week has already been played, so it can't be rewritten.
    if (!s.isEditable(date, { start: profile.start_date, today: s.todayIn(profile.time_zone) })) {
      return res.status(409).json({ error: 'That week is locked' });
    }
    // The phone may have synced since this page loaded, so keep what it sent for
    // anything the person hasn't changed.
    const [row] = await sql`SELECT data FROM health_days WHERE user_id = ${req.userId} AND date = ${date}`;
    const data = JSON.stringify(s.applySynced(s.cleanDay(req.body), row?.data?.au));
    await sql`
      INSERT INTO health_days (user_id, date, data) VALUES (${req.userId}, ${date}, ${data}::jsonb)
      ON CONFLICT (user_id, date) DO UPDATE SET data = EXCLUDED.data, updated_at = now()
    `;
    res.status(204).end();
  } catch (err) {
    next(err);
  }
});

// "Two eggs and toast" in, servings out. Nothing is stored here: the browser
// adds the result to the day and saves it like any other entry.
router.post('/food', async (req, res, next) => {
  try {
    const text = String(req.body?.text ?? '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, FOOD_CHARS);
    if (!text) return res.status(400).json({ error: 'Type what you ate first.' });
    if (req.user.is_demo) {
      return res.status(403).json({ error: 'Food AI needs a real account. In the demo, add it by hand.' });
    }
    if (!(await getProfile(req.userId))) return res.status(404).json({ error: 'Join Health first' });
    const bucket = bucketKey('food-ai', req.userId);
    if ((await countRecent(bucket, 24 * 60)) >= FOOD_PER_DAY) {
      return res.status(429).json({ error: `That’s ${FOOD_PER_DAY} descriptions in a day. Add the rest by hand.` });
    }
    await recordAttempt(bucket);
    let items;
    try {
      items = await readFood(text, req);
    } catch (err) {
      console.error(err.message);
      // Not 503: the browser retries those, and each retry would be another AI call.
      return res.status(502).json({ error: 'The food AI didn’t answer. Try again, or add it by hand.' });
    }
    if (!items.length)
      return res.status(422).json({ error: 'That doesn’t look like food. Try “chicken wrap and an apple”.' });
    res.json({ items });
  } catch (err) {
    next(err);
  }
});

// The card on Overview: this week's score, day by day.
router.get('/summary', async (req, res, next) => {
  try {
    const s = await loadScoring();
    const profile = await getProfile(req.userId);
    if (!profile) return res.json({ joined: false });
    const today = s.todayIn(profile.time_zone);
    const monday = s.mondayOf(today);
    const days = await getDays(req.userId, s.addDays(monday, -63));
    const score = s.createScorer({ days, water: profile.water_target, start: profile.start_date, today });
    const last = s.addDays(monday, -7);
    res.json({
      joined: true,
      total: score.week(monday).total,
      today: score.dayTotal(today),
      dayMax: s.DAY_MAX,
      // Compared like with like: the same days of last week.
      lastWeekSoFar:
        last >= profile.start_date
          ? s
              .weekDays(last)
              .slice(0, s.daysBetween(monday, today) + 1)
              .reduce((t, k) => t + score.dayTotal(k), 0)
          : null,
      week: s.weekDays(monday).map((date) => ({
        date,
        score: date >= profile.start_date && date <= today ? score.dayTotal(date) : null
      }))
    });
  } catch (err) {
    next(err);
  }
});

router.post('/sync-key', async (req, res, next) => {
  try {
    if (req.user.is_demo) return res.status(403).json({ error: 'Connecting a phone needs a real account.' });
    if (!(await getProfile(req.userId))) return res.status(404).json({ error: 'Join Health first' });
    res.status(201).json({ key: await createSyncKey(req.userId) });
  } catch (err) {
    next(err);
  }
});

router.delete('/sync-key', async (req, res, next) => {
  try {
    await removeSyncKey(req.userId);
    res.status(204).end();
  } catch (err) {
    next(err);
  }
});

// Leave Health and erase everything in it. The budgeting side is untouched.
router.delete('/', async (req, res, next) => {
  try {
    await leaveLeague(req.userId);
    await sql`DELETE FROM health_league_members WHERE user_id = ${req.userId}`;
    await removeSyncKey(req.userId);
    await sql`DELETE FROM health_days WHERE user_id = ${req.userId}`;
    await sql`DELETE FROM health_profiles WHERE user_id = ${req.userId}`;
    res.status(204).end();
  } catch (err) {
    next(err);
  }
});

module.exports = router;
