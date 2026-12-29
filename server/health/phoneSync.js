// Turns what the iPhone shortcut sends into one day's totals. Each field is plain
// text, one sample a line, with its parts split by "|":
//   sleep     start | end | stage
//   workouts  start | duration or end | type
//   water     start | amount | unit
// Only the totals are kept. The lines themselves are never stored.
const MAX_LINES = 3000;
const MINUTE = 60_000;

const STRENGTH = /strength|weight|lifting|resistance|core|crossfit|cross training/i;
const STRETCH = /stretch|flexib|yoga|pilates|cool ?down|mobility|barre/i;
const NOT_ASLEEP = /in ?bed|awake|^[02]$/i;
const OUNCES = { ml: 0.033814, l: 33.814, cup: 8, floz: 1, oz: 1, pint: 16, pt: 16 };

const offsetAt = (time, zone) => {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', {
      timeZone: zone,
      hourCycle: 'h23',
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
      hour: 'numeric',
      minute: 'numeric',
      second: 'numeric'
    })
      .formatToParts(time)
      .map((p) => [p.type, Number(p.value)])
  );
  return Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, parts.second) - time;
};

// ISO 8601 is what the steps ask for. Shortcuts' own style, "Dec 28, 2026 at
// 11:04 PM", also works, read in the person's time zone.
function readTime(text, zone) {
  const s = String(text ?? '')
    .replace(/[\u202f\u00a0]/g, ' ')
    .replace(/ at /i, ' ')
    .trim();
  if (!/\d{4}-\d\d|[a-z]{3,}\.? \d.*\d{4}|\d\/\d+\/\d/i.test(s)) return null; // "2700" is a length, not a year
  if (/T.*(Z|[+-]\d\d:?\d\d)$/.test(s)) return Date.parse(s.replace(/([+-]\d\d)(\d\d)$/, '$1:$2')) || null;
  const wall = Date.parse(/^\d{4}-\d\d-\d\d[T ]/.test(s) ? s.replace(' ', 'T') + 'Z' : s + ' UTC');
  if (!wall) return null;
  const guess = Math.floor(wall / 1000) * 1000;
  return guess - offsetAt(guess - offsetAt(guess, zone), zone);
}

// "45:10", "1:02:30", "1h 5m", "45 min", "2710.4 sec", or plain seconds.
function readDuration(text) {
  const s = String(text ?? '')
    .trim()
    .toLowerCase()
    .replace(/,/g, '');
  if (/^\d+(:\d\d){1,2}(\.\d+)?$/.test(s)) {
    const p = s.split(':').map(Number);
    return (p.length === 3 ? p[0] * 3600 + p[1] * 60 + p[2] : p[0] * 60 + p[1]) * 1000;
  }
  if (/^\d+(\.\d+)?$/.test(s)) return Number(s) * 1000;
  let ms = 0;
  for (const [, n, unit] of s.matchAll(/(\d+(?:\.\d+)?)\s*(h|m|s)/g))
    ms += Number(n) * { h: 3600, m: 60, s: 1 }[unit] * 1000;
  return ms || null;
}

const linesOf = (value) =>
  (Array.isArray(value) ? value.join('\n') : String(value ?? ''))
    .split(/\r?\n/)
    .slice(0, MAX_LINES)
    .map((line) => line.split('|').map((x) => x.trim()))
    .filter((parts) => parts.length > 1);

// Minutes covered by at least one span, so a watch and a phone that recorded the
// same thing count once.
function covered(spans) {
  let total = 0;
  let end = -Infinity;
  for (const [a, b] of [...spans].sort((x, y) => x[0] - y[0])) {
    if (b > end) total += b - Math.max(a, end);
    end = Math.max(end, b);
  }
  return total / MINUTE;
}

// { days: { date: { sl, mv, st, fx, wa } }, lines, unread }
function readSync(body, zone) {
  const dateOf = (time) => new Intl.DateTimeFormat('en-CA', { timeZone: zone }).format(time);
  const spans = {}; // date > field > [start, end]
  const water = {};
  let lines = 0;
  let unread = 0;
  const add = (date, field, span) => ((spans[date] ??= {})[field] ??= []).push(span);
  const read = (value, fn) =>
    linesOf(value).forEach((parts) => {
      lines++;
      if (!fn(parts)) unread++;
    });

  read(body.sleep, ([from, to, stage = '']) => {
    const a = readTime(from, zone);
    const b = readTime(to, zone);
    if (!a || !b || b <= a || b - a > 24 * 60 * MINUTE) return false;
    // A night belongs to the day it ends on: anything after 6 pm counts as tomorrow's.
    if (!NOT_ASLEEP.test(stage)) add(dateOf(b + 6 * 60 * MINUTE), 'sl', [a, b]);
    return true;
  });
  read(body.workouts, ([from, length, ...type]) => {
    const a = readTime(from, zone);
    const b = readTime(length, zone) || (a && readDuration(length) && a + readDuration(length));
    const name = type.join(' ');
    if (!a || !b || b <= a || b - a > 24 * 60 * MINUTE) return false;
    add(dateOf(a), STRETCH.test(name) ? 'fx' : STRENGTH.test(name) ? 'st' : 'mv', [a, b]);
    return true;
  });
  read(body.water, ([from, amount, unit = '']) => {
    const a = readTime(from, zone);
    const n = parseFloat(String(amount).replace(/,/g, ''));
    const named = (unit || String(amount)).toLowerCase().replace(/[^a-z]/g, '');
    const each = OUNCES[named] ?? OUNCES[named.replace(/s$/, '')] ?? (/fl/.test(named) ? 1 : null);
    if (!a || !(n >= 0) || !each) return false;
    const date = dateOf(a);
    water[date] = (water[date] || 0) + n * each;
    return true;
  });

  const days = {};
  for (const [date, fields] of Object.entries(spans)) {
    days[date] = {};
    for (const [field, list] of Object.entries(fields)) {
      const minutes = Math.round(covered(list));
      days[date][field] = field === 'sl' ? Math.round((minutes / 60) * 100) / 100 : minutes;
    }
  }
  for (const [date, oz] of Object.entries(water)) (days[date] ??= {}).wa = Math.round(oz);
  return { days, lines, unread };
}

const hours = (h) => `${Math.floor(Math.round(h * 60) / 60)} h ${Math.round(h * 60) % 60} min`;
const describe = (d) =>
  [
    d.sl != null && `${hours(d.sl)} of sleep`,
    d.mv != null && `${d.mv} min of cardio`,
    d.st != null && `${d.st} min of strength`,
    d.fx != null && `${d.fx} min of stretching`,
    d.wa != null && `${d.wa} oz of water`
  ]
    .filter(Boolean)
    .join(', ');

module.exports = { readSync, describe };
