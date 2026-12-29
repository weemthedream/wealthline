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

// What a phone can fill in, and the most each can be. `au` on a day holds the
// numbers the phone last sent.
const SYNC_MAX = { sl: 14, mv: CARDIO_CAP, st: STRENGTH_CAP, fx: 60, wa: 400 };
const SYNCED = Object.keys(SYNC_MAX);

// Puts a phone's numbers into a day. A number the person typed always wins: only
// blanks, and numbers still as the phone last left them, are filled in.
export function applySynced(day, sent) {
  if (!sent) return day;
  const out = { ...day, au: { ...day.au } };
  for (const k of SYNCED) {
    if (!Number.isFinite(sent[k])) continue;
    const value = num(sent[k], SYNC_MAX[k]);
    if (day.au?.[k] == null ? !day[k] : day[k] === day.au[k]) out[k] = value;
    out.au[k] = value;
  }
  if (!Object.keys(out.au).length) delete out.au;
  return out;
}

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
        ...(Array.isArray(e.f) && {
          f: FACTS.slice(0, clamp(e.f.length, 8, FACTS.length)).map((_, j) => Math.round(num(e.f[j], 9999)))
        })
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
  const synced = SYNCED.filter((k) => Number.isFinite(d.au?.[k]));
  if (synced.length) day.au = Object.fromEntries(synced.map((k) => [k, num(d.au[k], SYNC_MAX[k])]));
  if (d.rest) day.rest = true;
  if (d.rec) day.rec = true;
  return day;
}

// Estimated nutrition facts, in the order they're stored on each food (`f`).
export const FACTS = [
  { name: 'Calories', unit: '' },
  { name: 'Protein', unit: 'g' },
  { name: 'Carbs', unit: 'g' },
  { name: 'Fiber', unit: 'g' },
  { name: 'Added sugar', unit: 'g' },
  { name: 'Fat', unit: 'g' },
  { name: 'Saturated fat', unit: 'g' },
  { name: 'Sodium', unit: 'mg' },
  { name: 'From whole foods', unit: 'cal' } // calories from whole or barely processed food
];
// Foods without facts (added as a plain serving, or logged before facts
// existed) use a typical serving of each group in `g`.
const TYPICAL = [
  [170, 25, 1, 0, 0, 6, 2, 150, 170], // protein
  [70, 1, 16, 3, 0, 0, 0, 20, 70], // fruit and veg
  [120, 4, 22, 5, 0, 2, 0, 60, 120], // fiber carbs
  [220, 2, 28, 1, 18, 10, 4, 180, 0], // treats
  [160, 5, 5, 3, 0, 14, 2, 10, 160] // healthy fats
];
export const factsOf = (x) => {
  if (!x.f) return FACTS.map((_, i) => TYPICAL.reduce((t, row, j) => t + row[i] * (x.g[j] || 0), 0));
  // Logged before whole foods were tracked: count anything that isn't a treat.
  return x.f.length < FACTS.length ? [...x.f, x.g[3] ? 0 : x.f[0]] : x.f;
};

// What a food earns toward protein and fiber, and the calories that raise the
// "stay under" limits. Everything counts, except in the part of a treat that isn't
// whole food. That part earns no fiber or room, and half its protein at most, and
// only when it's a real source of it: none at 10% of its calories, half from 20%.
// So half a fast food burger's protein counts, and the few grams in fries don't.
export function earned(x) {
  const f = factsOf(x);
  if (!x.g[3]) return { protein: f[1], fiber: f[3], calories: f[0] };
  if (!x.f) return { protein: f[1], fiber: x.g[1] || x.g[2] ? f[3] : 0, calories: f[8] };
  const share = clamp(f[8] / (f[0] || 1), 0, 1);
  const rich = clamp(((f[1] * 4) / (f[0] || 1) - 0.1) / 0.2, 0, 0.5);
  return { protein: f[1] * (share + (1 - share) * rich), fiber: f[3] * share, calories: f[8] };
}

// Food is worth 6 points, laid out like the USDA's Healthy Eating Index: things
// to get enough of, and things to stay under.
//
// "Enough" points grow evenly up to the goal, then stop. "Under" points are
// full up to the limit and gone at twice the limit. Limits are the FDA daily
// values, and grow in step for anyone eating over 2,000 calories, not counting treats.
// "Under" points unlock as "enough" points come in, so an empty day scores
// nothing and skipping meals never pays.
export const FOOD_PARTS = [
  { id: 'protein', name: 'Protein', unit: 'g', max: 1.25, goal: 100 },
  { id: 'fiber', name: 'Fiber', unit: 'g', max: 1, goal: 28 },
  { id: 'veg', name: 'Fruit and veg', unit: '', max: 1.25, goal: 5 },
  { id: 'whole', name: 'Whole foods', unit: 'cal', max: 1, goal: 1200 }, // 60% of a 2,000 calorie day
  { id: 'sugar', name: 'Added sugar', unit: 'g', max: 0.75, limit: 50 },
  { id: 'satfat', name: 'Saturated fat', unit: 'g', max: 0.5, limit: 20 },
  { id: 'sodium', name: 'Sodium', unit: 'mg', max: 0.25, limit: 2300 } // least, because it's the hardest to estimate
];
const ENOUGH = FOOD_PARTS.filter((p) => p.goal).reduce((t, p) => t + p.max, 0);
// For what the rest misses, like alcohol and heavily processed food.
export const TREAT_COST = 0.25;

export function plate(eats) {
  const totals = FACTS.map((_, i) => eats.reduce((t, x) => t + (factsOf(x)[i] || 0), 0));
  const count = (j) => eats.reduce((t, x) => t + (x.g[j] || 0), 0);
  const treats = count(3);
  const earn = (key) => eats.reduce((t, x) => t + earned(x)[key], 0);
  const amounts = {
    protein: earn('protein'),
    fiber: earn('fiber'),
    veg: count(1),
    whole: totals[8],
    sugar: totals[4],
    satfat: totals[6],
    sodium: totals[7]
  };
  const stretch = Math.max(1, earn('calories') / 2000);
  let enough = 0;
  const parts = FOOD_PARTS.map((p) => {
    const amount = amounts[p.id];
    if (p.goal) {
      const pts = p.max * Math.min(1, amount / p.goal);
      enough += pts;
      return { ...p, amount, pts };
    }
    const limit = p.limit * stretch;
    return { ...p, amount, limit, pts: p.max * clamp(2 - amount / limit, 0, 1) * (enough / ENOUGH) };
  });
  const cost = TREAT_COST * Math.max(0, treats - 1);
  const pts = Math.round(Math.max(0, parts.reduce((t, p) => t + p.pts, 0) - cost) * 10) / 10;
  return { totals, parts, treats, cost, pts };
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
