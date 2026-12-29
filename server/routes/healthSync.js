const crypto = require('crypto');
const express = require('express');
const { sql } = require('../database');
const { loadScoring } = require('../health/leagues');
const { readSync, describe } = require('../health/phoneSync');
const { bucketKey, clientIp, countRecent, recordAttempt } = require('../rateLimit');

// Where the iPhone shortcut sends Apple Health numbers. A shortcut can't log in,
// so it carries a private key that can only add to that person's own health log.
// Only the key's hash is stored. Replies are plain text, for a notification.
const router = express.Router();

const SYNC_DAYS = 3; // today and the two days before
const PER_DAY = 60;
const BAD_KEYS_PER_HOUR = 20;

const hashKey = (key) => crypto.createHash('sha256').update(key).digest('hex');
const newKey = () => 'wl_' + crypto.randomBytes(24).toString('base64url');

router.post('/', async (req, res, next) => {
  const say = (status, text) => res.status(status).type('text/plain').send(text);
  try {
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const key = String(body.key ?? '').trim();
    const guesses = bucketKey('health-sync-ip', clientIp(req));
    if ((await countRecent(guesses, 60)) >= BAD_KEYS_PER_HOUR) return say(429, 'Too many tries. Wait an hour.');
    const [person] = await sql`
      SELECT p.user_id, p.start_date, p.time_zone FROM health_sync s
      JOIN health_profiles p ON p.user_id = s.user_id WHERE s.key_hash = ${hashKey(key)}
    `;
    if (!person) {
      await recordAttempt(guesses);
      return say(401, 'Wealthline didn’t recognize that sync key. Copy a new one from Health settings.');
    }
    const bucket = bucketKey('health-sync', person.user_id);
    if ((await countRecent(bucket, 24 * 60)) >= PER_DAY) return say(429, 'That’s enough syncs for today.');
    await recordAttempt(bucket);

    const s = await loadScoring();
    const today = s.todayIn(person.time_zone);
    const { days, lines, unread } = readSync(body, person.time_zone);
    const open = Array.from({ length: SYNC_DAYS }, (_, i) => s.addDays(today, -i)).filter(
      (k) => days[k] && s.isEditable(k, { start: person.start_date, today })
    );
    for (const k of open) {
      const [row] = await sql`SELECT data FROM health_days WHERE user_id = ${person.user_id} AND date = ${k}`;
      const data = JSON.stringify(s.applySynced(s.cleanDay(row?.data), days[k]));
      await sql`
        INSERT INTO health_days (user_id, date, data) VALUES (${person.user_id}, ${k}, ${data}::jsonb)
        ON CONFLICT (user_id, date) DO UPDATE SET data = EXCLUDED.data, updated_at = now()
      `;
    }
    const got = open.length
      ? open.map((k) => `${k === today ? 'Today' : k === s.addDays(today, -1) ? 'Yesterday' : k}: ${describe(days[k])}`)
      : [lines ? 'Nothing from the last three days.' : 'Connected, but no Health numbers came through.'];
    if (unread) got.push(`${unread} of ${lines} lines couldn’t be read. Check the dates are set to ISO 8601.`);
    const note = got.join('\n').slice(0, 500);
    await sql`UPDATE health_sync SET last_at = now(), last_note = ${note} WHERE user_id = ${person.user_id}`;
    say(200, note);
  } catch (err) {
    next(err);
  }
});

const syncStatus = async (userId) => {
  const [row] = await sql`SELECT last_at, last_note FROM health_sync WHERE user_id = ${userId}`;
  return row ? { at: row.last_at, note: row.last_note } : null;
};

// A new key replaces the old one. It's shown once and can't be read back.
async function createSyncKey(userId) {
  const key = newKey();
  await sql`
    INSERT INTO health_sync (user_id, key_hash) VALUES (${userId}, ${hashKey(key)})
    ON CONFLICT (user_id) DO UPDATE SET key_hash = EXCLUDED.key_hash
  `;
  return key;
}
const removeSyncKey = (userId) => sql`DELETE FROM health_sync WHERE user_id = ${userId}`;

module.exports = { router, syncStatus, createSyncKey, removeSyncKey };
