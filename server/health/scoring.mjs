// Every health scoring rule lives here. The browser and the server both import
// this file, so what you see while logging is exactly what a league counts.
//
// A day is worth 36: 18 for habits, 9 for cardio, 9 for strength.
// A week (Monday to Sunday) is its days added up.

export const DAY_MAX = 36;
export const CARDIO_CAP = 90; // minutes a day
export const STRENGTH_CAP = 45; // minutes a day
export const REST_MAX = 2; // planned rest days a week
export const SEASON_WEEKS = 14;
export const DAILY = ['food', 'cardio', 'strength', 'sleep', 'water', 'stretch', 'read', 'screen', 'social'];

const DEFAULT_PACE = 16; // points a day assumed until there are a few days to go on
const LOCK_HOUR_UTC = 18; // a week locks on Monday at 18:00 UTC, noon US Central in winter

export const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

// ---------- dates: plain YYYY-MM-DD strings, no time zones ----------
const utc = (key) => {
  const [y, m, d] = key.split('-').map(Number);
  return Date.UTC(y, m - 1, d);
};
export const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
export const isDate = (key) =>
  typeof key === 'string' && DATE_RE.test(key) && new Date(utc(key)).toISOString().slice(0, 10) === key;
export const addDays = (key, n) => new Date(utc(key) + n * 864e5).toISOString().slice(0, 10);
export const mondayOf = (key) => addDays(key, -((new Date(utc(key)).getUTCDay() + 6) % 7));
export const daysBetween = (a, b) => Math.round((utc(b) - utc(a)) / 864e5);
export const weekDays = (monday) => Array.from({ length: 7 }, (_, i) => addDays(monday, i));

export function todayIn(timeZone) {
  const parts = (tz) =>
    new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(
      new Date()
    );
  try {
    return parts(timeZone || 'America/Chicago');
  } catch {
    return parts('America/Chicago');
  }
}

export const lockTime = (monday) => utc(addDays(monday, 7)) + LOCK_HOUR_UTC * 36e5;
export const isLocked = (monday, now = Date.now()) => now >= lockTime(monday);
export const isEditable = (key, { start, today, now = Date.now() }) =>
  key >= start && key <= today && !isLocked(mondayOf(key), now);

// ---------- one day ----------
export const blankDay = () => ({
  eats: [], // [{ n: name, g: [protein, fruit and veg, fiber carbs, treats, healthy fats], t: time, f?: nutrition facts }]
  wa: 0, // water, ounces
  mv: 0, // cardio minutes (hard minutes already doubled)
  st: 0, // strength minutes
  sl: null, // hours slept
  bed: false,
  up: false,
  fx: 0, // stretching minutes
  rd: 0, // reading minutes
  sc: null, // under 4 hours of screen time
  so: null // social media minutes
});

const num = (v, max) => clamp(Number(v) || 0, 0, max);

// Only known fields, in range. Used on everything the server is sent.
export function cleanDay(input) {
  const d = input && typeof input === 'object' ? input : {};
  const day = {
    eats: (Array.isArray(d.eats) ? d.eats : [])
      .filter((e) => e && Array.isArray(e.g))
      .slice(0, 40)
      .map((e) => ({
        n: String(e.n ?? '').slice(0, 60),
        t: String(e.t ?? '').slice(0, 12),
        g: [0, 1, 2, 3, 4].map((j) => Math.round(num(e.g[j], 9))),
        ...(Array.isArray(e.f) && { f: FACTS.map((_, j) => Math.round(num(e.f[j], 9999))) })
      })),
    wa: num(d.wa, 400),
    mv: num(d.mv, CARDIO_CAP),
    st: num(d.st, STRENGTH_CAP),
    sl: d.sl == null ? null : num(d.sl, 14),
    bed: !!d.bed,
    up: !!d.up,
    fx: num(d.fx, 60),
    rd: num(d.rd, 180),
    sc: d.sc == null ? null : !!d.sc,
    so: d.so == null ? null : num(d.so, 960)
  };
  if (d.rest) day.rest = true;
  if (d.rec) day.rec = true;
  return day;
}

// Food is twelve good servings at half a point each. The targets follow what
// tracks best with health and fitness: enough protein, five fruit and veg,
// fiber-rich carbs over refined ones, and a healthy fat. Servings past a target
// add nothing, so eating more than you need never pays. The first treat is
// free and each one after it takes half a point back.
export const FOOD_GOALS = [4, 5, 2, 0, 1]; // protein, fruit and veg, fiber carbs, treats, healthy fats
export const FOOD_SERVINGS = 12;
export function plate(eats) {
  const k = FOOD_GOALS.map((_, j) => eats.reduce((t, x) => t + (x.g[j] || 0), 0));
  const good = FOOD_GOALS.reduce((t, goal, j) => t + Math.min(k[j], goal), 0);
  return { k, good, pts: Math.max(0, good - Math.max(0, k[3] - 1)) / 2 };
}

// Estimated nutrition facts, in the order they're stored on each food. They're
// for information only and never change the score. A goal is something to reach
// and a limit is something to stay under: the FDA daily values, except protein,
// which matches the four palms above.
export const FACTS = [
  { name: 'Calories', unit: '' },
  { name: 'Protein', unit: 'g', goal: 100 },
  { name: 'Carbs', unit: 'g' },
  { name: 'Fiber', unit: 'g', goal: 28 },
  { name: 'Added sugar', unit: 'g', limit: 50 },
  { name: 'Fat', unit: 'g' },
  { name: 'Saturated fat', unit: 'g', limit: 20 },
  { name: 'Sodium', unit: 'mg', limit: 2300 }
];
export function nutrition(eats) {
  const known = eats.filter((x) => x.f);
  return {
    totals: FACTS.map((_, j) => known.reduce((t, x) => t + (x.f[j] || 0), 0)),
    known: known.length,
    missing: eats.length - known.length
  };
}

export const cardioPoints = (d) => Math.min(CARDIO_CAP, d.mv) / 10;
export const strengthPoints = (d) => Math.min(STRENGTH_CAP, d.st) / 5;

// Points for one day on its own. `over` means the day has finished.
export function scoreDay(d, waterTarget, over) {
  const sleep = d.sl == null ? 0 : clamp(4 - Math.ceil(Math.max(0, 6.75 - d.sl) / 0.5 - 1e-9), 0, 4);
  return {
    food: plate(d.eats).pts,
    cardio: cardioPoints(d),
    strength: strengthPoints(d),
    sleep: d.sl == null ? 0 : sleep + (d.bed ? 1 : 0) + (d.up ? 1 : 0),
    water: Math.floor(Math.min(1, d.wa / waterTarget) * 10 + 1e-9) * 0.2,
    stretch: Math.min(10, d.fx) * 0.2,
    read: Math.floor(Math.min(30, d.rd) / 15) * 0.5,
    screen: d.sc === true ? 1 : 0,
    // A finished day with no entry counts as five hours, so skipping it never pays.
    social: d.so == null ? (over ? -3 : 0) : -Math.floor(d.so / 10) * 0.1
  };
}

const sum = (points) => DAILY.reduce((t, c) => t + points[c], 0);
const mean = (list) => (list.length ? list.reduce((a, b) => a + b, 0) / list.length : 0);

// ---------- one person's log ----------
export function createScorer({ days, water, start, today }) {
  const has = (k) => k >= start && k <= today && !!days[k];
  const get = (k) => (days[k] ? { ...blankDay(), ...days[k] } : blankDay());

  // The first two rest days flagged in a week count; any others are ignored.
  const isRest = (k) => {
    const flagged = (x) => !!days[x]?.rest && !days[x]?.rec;
    return flagged(k) && weekDays(mondayOf(k)).filter((x) => x < k && flagged(x)).length < REST_MAX;
  };
  const restsIn = (k) => weekDays(mondayOf(k)).filter(isRest).length;

  // What a non-rest day of training usually scores: the last four weeks, or
  // this week's other days while there's too little history.
  const usualTraining = (k) => {
    const pick = (keys) => keys.filter((x) => x !== k && has(x) && !days[x].rec && !isRest(x)).map(get);
    let list = pick(Array.from({ length: 28 }, (_, i) => addDays(k, -1 - i)));
    if (list.length < 3) list = pick(weekDays(mondayOf(k)));
    return { cardio: mean(list.map(cardioPoints)), strength: mean(list.map(strengthPoints)) };
  };

  const points = (k) => {
    const d = get(k);
    if (d.rec) {
      const past = Array.from({ length: 28 }, (_, i) => addDays(k, -1 - i))
        .filter((x) => has(x) && !days[x].rec)
        .map((x) => scoreDay(get(x), water, true));
      return Object.fromEntries(DAILY.map((c) => [c, mean(past.map((x) => x[c]))]));
    }
    const p = scoreDay(d, water, k < today);
    if (isRest(k)) {
      const usual = usualTraining(k);
      p.cardio = Math.max(p.cardio, usual.cardio);
      p.strength = Math.max(p.strength, usual.strength);
    }
    return p;
  };

  const week = (monday) => {
    const keys = weekDays(monday).filter((k) => k >= start && k <= today);
    const out = Object.fromEntries(DAILY.map((c) => [c, 0]));
    keys.forEach((k) => {
      const p = points(k);
      DAILY.forEach((c) => (out[c] += p[c]));
    });
    out.total = sum(out);
    out.days = keys.length;
    return out;
  };

  // Average of up to four earlier weeks, or null before there is one.
  const usualWeek = (monday) => {
    const totals = [];
    for (let i = 1; i <= 4; i++) {
      const m = addDays(monday, -7 * i);
      if (m < start) break;
      totals.push(week(m).total);
    }
    return totals.length ? mean(totals) : null;
  };

  // This week's score plus the usual pace for the days still to come.
  const projected = (monday) => {
    const now = week(monday);
    const left = clamp(6 - daysBetween(monday, today), 0, 6);
    let pace = DEFAULT_PACE;
    if (daysBetween(start, today) >= 3) {
      const before = addDays(monday, -7) >= mondayOf(start) ? week(addDays(monday, -7)) : { total: 0, days: 0 };
      const n = now.days + before.days;
      if (n) pace = (now.total + before.total) / n;
    }
    return now.total + pace * left;
  };

  return { get, points, dayTotal: (k) => sum(points(k)), isRest, restsIn, week, usualWeek, projected };
}

// ---------- leagues ----------
// Round robin by the circle method. With an odd number, whoever is paired with
// null plays the average of everyone else.
export function pairings(ids, week) {
  const list = ids.length % 2 ? [...ids, null] : [...ids];
  const n = list.length;
  if (n < 2) return [];
  const spin = ((week % (n - 1)) + (n - 1)) % (n - 1);
  const rest = list.slice(1);
  const turned = [list[0], ...rest.slice(spin), ...rest.slice(0, spin)];
  return Array.from({ length: n / 2 }, (_, i) => [turned[i], turned[n - 1 - i]]).map(([a, b]) =>
    a === null ? [b, a] : [a, b]
  );
}

// Higher score wins, then more sleep points. Null means a dead heat.
export function winner(a, b) {
  const gap = Math.round((a.total - b.total) * 10);
  if (gap) return gap > 0 ? 'a' : 'b';
  const sleep = Math.round((a.sleep - b.sleep) * 10);
  return sleep ? (sleep > 0 ? 'a' : 'b') : null;
}
