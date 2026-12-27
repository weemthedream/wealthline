// Demo accounts: a believable, made-up person to show Wealthline to others.
//
// Each "Try the demo" click gets its own throwaway copy, so visitors can click,
// edit and delete freely without affecting anyone else. Copies are removed
// after DEMO_TTL_HOURS. All dates are generated relative to today, so the demo
// always looks current.
//
// The persona: Jordan, 25, a marketing coordinator on a $58k salary
// (about $3,600/month take-home, paid every other Friday). Shares an
// apartment, has a car and student loans, does some freelance design on the
// side, and is saving for a trip, an emergency fund and retirement.

const crypto = require('crypto');

const DEMO_TTL_HOURS = 24;
const DEMO_DOMAIN = 'demo.wealthline.invalid';
const USER_TABLES = [
  'transactions',
  'budgets',
  'bills',
  'goals',
  'account_snapshots',
  'accounts',
  'categories',
  'health_profiles',
  'health_days'
];
const MONTHS_OF_HISTORY = 6;

// ---------- small helpers ----------
function rng(seed) {
  // mulberry32: small, fast, good enough for made-up data
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const iso = (d) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const monthKey = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
const daysIn = (y, m) => new Date(y, m + 1, 0).getDate();
const cents = (n) => Math.round(n * 100) / 100;

// One multi-row INSERT per table keeps seeding to a handful of round trips.
async function insertRows(sql, table, columns, rows) {
  if (!rows.length) return;
  const chunk = Math.floor(30000 / columns.length);
  for (let i = 0; i < rows.length; i += chunk) {
    const part = rows.slice(i, i + chunk);
    const params = [];
    const values = part
      .map((row) => `(${row.map((v) => (params.push(v), `$${params.length}`)).join(', ')})`)
      .join(', ');
    await sql(`INSERT INTO ${table} (${columns.join(', ')}) VALUES ${values}`, params);
  }
}

// ---------- the persona's data ----------
const CATEGORIES = [
  ['Salary', 'income', '#199e70'],
  ['Freelance', 'income', '#1baf7a'],
  ['Other Income', 'income', '#008300'],
  ['Rent', 'expense', '#d95926'],
  ['Groceries', 'expense', '#3987e5'],
  ['Dining Out', 'expense', '#d55181'],
  ['Transport', 'expense', '#c98500'],
  ['Utilities', 'expense', '#0f8f8a'],
  ['Subscriptions', 'expense', '#7c5cd6'],
  ['Shopping', 'expense', '#e07b39'],
  ['Entertainment', 'expense', '#9085e9'],
  ['Health & Fitness', 'expense', '#2f9e44'],
  ['Student Loan', 'expense', '#8a6d3b'],
  ['Gifts', 'expense', '#c2255c'],
  ['Other', 'expense', '#71717a']
];

const BUDGETS = {
  Groceries: 400,
  'Dining Out': 220,
  Transport: 200,
  Entertainment: 120,
  Shopping: 150,
  Subscriptions: 30,
  'Health & Fitness': 60,
  Gifts: 75
};

// [name, amount, dueDay, category]
const BILLS = [
  ['Rent (Maple Court Apts)', 1150, 1, 'Rent'],
  ['Gym membership', 35, 3, 'Health & Fitness'],
  ['Spotify', 11.99, 5, 'Subscriptions'],
  ['Netflix', 15.49, 9, 'Subscriptions'],
  ['Car insurance', 118, 12, 'Transport'],
  ['Student loan payment', 280, 15, 'Student Loan'],
  ['Phone plan', 45, 18, 'Utilities'],
  ['Internet (split with roommate)', 35, 22, 'Utilities']
];

const PICK = {
  groceries: ['Kroger', 'Aldi', 'Meijer', "Trader Joe's", 'Kroger', 'Aldi'],
  coffee: ['Starbucks', 'Biggby Coffee', 'Starbucks'],
  dining: [
    'Chipotle',
    'Panera Bread',
    'DoorDash',
    'Taco Bell',
    'Local brewery',
    "Applebee's",
    'Sushi night',
    'Pizza with friends'
  ],
  gas: ['Speedway', 'Shell', 'Meijer Gas'],
  shopping: ['Amazon', 'Target', 'Amazon', 'Old Navy', 'Best Buy'],
  fun: ['AMC Theatres', 'Bowling with coworkers', 'Steam game', 'Trivia night', 'Mini golf']
};

function buildTransactions(today, rand) {
  const tx = [];
  const add = (date, category, amount, description, type = 'expense') => {
    if (date > today) return; // never invent the future
    tx.push({ date: iso(date), category, amount: cents(amount), description, type });
  };
  const between = (lo, hi) => lo + rand() * (hi - lo);
  const pick = (list) => list[Math.floor(rand() * list.length)];

  const start = new Date(today.getFullYear(), today.getMonth() - MONTHS_OF_HISTORY, 1);

  // Paychecks every other Friday.
  const payday = new Date(start);
  while (payday.getDay() !== 5) payday.setDate(payday.getDate() + 1);
  for (const d = new Date(payday); d <= today; d.setDate(d.getDate() + 14)) {
    add(new Date(d), 'Salary', 1662.31, 'Payroll direct deposit', 'income');
  }

  for (let k = 0; k <= MONTHS_OF_HISTORY; k++) {
    const y = start.getFullYear();
    const m = start.getMonth() + k;
    const first = new Date(y, m, 1);
    const dim = daysIn(first.getFullYear(), first.getMonth());
    const day = (n) => new Date(first.getFullYear(), first.getMonth(), Math.min(n, dim));
    const ago = MONTHS_OF_HISTORY - k; // 0 = this month, 1 = last month, ...

    for (const [name, amount, due, cat] of BILLS) add(day(due), cat, amount, name);
    add(day(20), 'Utilities', between(48, 96), 'Consumers Energy');

    for (let i = 0; i < 7; i++)
      add(day(2 + i * 4 + Math.floor(rand() * 3)), 'Groceries', between(24, 78), pick(PICK.groceries));
    for (let i = 0; i < 6; i++)
      add(day(1 + Math.floor(rand() * dim)), 'Dining Out', between(4.5, 7.5), pick(PICK.coffee));
    for (let i = 0; i < 6; i++)
      add(day(1 + Math.floor(rand() * dim)), 'Dining Out', between(11, 34), pick(PICK.dining));
    for (let i = 0; i < 3; i++) add(day(5 + i * 9), 'Transport', between(34, 52), pick(PICK.gas));
    if (rand() < 0.6) add(day(8 + Math.floor(rand() * 15)), 'Transport', between(12, 26), 'Uber');
    for (let i = 0; i < 3; i++)
      add(day(3 + Math.floor(rand() * (dim - 3))), 'Shopping', between(14, 48), pick(PICK.shopping));
    for (let i = 0; i < 2; i++)
      add(day(6 + Math.floor(rand() * (dim - 6))), 'Entertainment', between(12, 38), pick(PICK.fun));
    if (rand() < 0.5) add(day(10 + Math.floor(rand() * 15)), 'Health & Fitness', between(9, 28), 'CVS Pharmacy');

    // A few story beats so the charts and alerts have something to say.
    if (ago === 4) add(day(17), 'Transport', 342.6, 'Midas - brake repair');
    if (ago === 3 || ago === 1) add(day(24), 'Freelance', ago === 1 ? 425 : 300, 'Freelance logo design', 'income');
    if (ago === 2) {
      add(day(14), 'Entertainment', 89.5, 'Concert tickets');
      add(day(26), 'Gifts', 60, "Gift for Mom's birthday");
    }
    if (ago === 1) {
      // Last month: dining ran over (birthday dinners, a weekend away) and holiday shopping started.
      add(day(8), 'Dining Out', 72.4, 'Birthday dinner out');
      add(day(15), 'Dining Out', 58.1, 'Weekend in Chicago - food');
      add(day(16), 'Transport', 48, 'Parking - Chicago');
      add(day(28), 'Shopping', 164.99, 'Amazon - Black Friday deals');
      add(day(29), 'Gifts', 45, 'Holiday gift for roommate');
    }
    if (ago === 0) add(day(2), 'Other Income', 25, 'Venmo from roommate (groceries)', 'income');
  }
  return tx.sort((a, b) => (a.date < b.date ? -1 : 1));
}

async function createDemoUser(sql) {
  await cleanupExpiredDemos(sql);

  const today = new Date();
  today.setHours(23, 59, 59, 0);
  const rand = rng(crypto.randomInt(1, 2 ** 31));
  const userId = crypto.randomUUID();
  const email = `jordan-${crypto.randomBytes(4).toString('hex')}@${DEMO_DOMAIN}`;
  // Nobody can log in with a password: the only way in is the demo button.
  const unusableHash = `demo$${crypto.randomBytes(32).toString('hex')}`;

  await sql`
    INSERT INTO users (id, email, password_hash, created_at, email_verified, is_demo)
    VALUES (${userId}, ${email}, ${unusableHash}, ${new Date().toISOString()}, true, true)
  `;

  const catId = {};
  await insertRows(
    sql,
    'categories',
    ['id', 'user_id', 'name', 'type', 'color'],
    CATEGORIES.map(([name, type, color]) => {
      catId[name] = crypto.randomUUID();
      return [catId[name], userId, name, type, color];
    })
  );

  const tx = buildTransactions(today, rand);
  await insertRows(
    sql,
    'transactions',
    ['id', 'user_id', 'date', 'amount', 'category_id', 'type', 'description'],
    tx.map((t) => [crypto.randomUUID(), userId, t.date, t.amount, catId[t.category], t.type, t.description])
  );

  const months = [];
  for (let k = MONTHS_OF_HISTORY; k >= 0; k--)
    months.push(monthKey(new Date(today.getFullYear(), today.getMonth() - k, 1)));
  await insertRows(
    sql,
    'budgets',
    ['id', 'user_id', 'category_id', 'month', 'limit_amount'],
    months.flatMap((m) =>
      Object.entries(BUDGETS).map(([name, limit]) => [crypto.randomUUID(), userId, catId[name], m, limit])
    )
  );

  const thisMonth = monthKey(today);
  await insertRows(
    sql,
    'bills',
    ['id', 'user_id', 'name', 'amount', 'due_day', 'category_id', 'frequency', 'active', 'paid_months'],
    BILLS.map(([name, amount, due, cat]) => {
      const paid = months.filter((m) => m !== thisMonth || due <= today.getDate());
      return [crypto.randomUUID(), userId, name, amount, due, catId[cat], 'monthly', true, JSON.stringify(paid)];
    })
  );

  const inMonths = (n) => iso(new Date(today.getFullYear(), today.getMonth() + n, 15));
  await insertRows(
    sql,
    'goals',
    [
      'id',
      'user_id',
      'name',
      'target_amount',
      'target_date',
      'current_amount',
      'monthly_contribution',
      'expected_return_pct',
      'kind',
      'color'
    ],
    [
      [crypto.randomUUID(), userId, 'Emergency fund (3 months)', 6000, '', 2350, 200, 0, 'savings', '#1A7F4E'],
      [crypto.randomUUID(), userId, 'Spring break trip to Miami', 1200, inMonths(4), 450, 150, 0, 'savings', '#E8833A'],
      [crypto.randomUUID(), userId, 'New laptop', 1400, '', 1400, 0, 0, 'savings', '#4F46E5'],
      [
        crypto.randomUUID(),
        userId,
        'Retirement at 65',
        1000000,
        `${today.getFullYear() + 40}-06-01`,
        8400,
        290,
        7,
        'retirement',
        null
      ]
    ]
  );

  // Net worth: balances today, plus month-end snapshots showing six months of progress.
  const accounts = [
    { name: 'Checking', type: 'checking', liability: false, color: '#3987e5', now: 2140, step: 60 },
    { name: 'High-yield savings', type: 'savings', liability: false, color: '#199e70', now: 4200, step: 350 },
    { name: '401(k)', type: 'investment', liability: false, color: '#7c5cd6', now: 8400, step: 420 },
    { name: 'Credit card', type: 'credit_card', liability: true, color: '#d55181', now: 640, step: -40 },
    { name: 'Student loan', type: 'loan', liability: true, color: '#8a6d3b', now: 18500, step: -195 }
  ].map((a) => ({ ...a, id: crypto.randomUUID() }));
  await insertRows(
    sql,
    'accounts',
    ['id', 'user_id', 'name', 'type', 'is_liability', 'balance', 'color'],
    accounts.map((a) => [a.id, userId, a.name, a.type, a.liability, a.now, a.color])
  );
  const snapshots = [];
  for (const a of accounts) {
    for (let k = MONTHS_OF_HISTORY; k >= 1; k--) {
      const endOfMonth = new Date(today.getFullYear(), today.getMonth() - k + 1, 0);
      const wobble = (rand() - 0.5) * Math.abs(a.step) * 0.6;
      snapshots.push([
        crypto.randomUUID(),
        userId,
        a.id,
        iso(endOfMonth),
        cents(Math.max(0, a.now - a.step * k + wobble))
      ]);
    }
    snapshots.push([crypto.randomUUID(), userId, a.id, iso(today), a.now]);
  }
  await insertRows(sql, 'account_snapshots', ['id', 'user_id', 'account_id', 'date', 'balance'], snapshots);

  return { id: userId, email };
}

async function cleanupExpiredDemos(sql) {
  const cutoff = new Date(Date.now() - DEMO_TTL_HOURS * 3600 * 1000).toISOString();
  const rows = await sql`SELECT id FROM users WHERE is_demo = true AND created_at < ${cutoff} LIMIT 50`;
  if (!rows.length) return 0;
  const ids = rows.map((r) => r.id);
  for (const table of USER_TABLES) await sql(`DELETE FROM ${table} WHERE user_id = ANY($1)`, [ids]);
  await sql`DELETE FROM users WHERE id = ANY(${ids}) AND is_demo = true`;
  return ids.length;
}

module.exports = { createDemoUser, cleanupExpiredDemos, buildTransactions, rng, DEMO_TTL_HOURS };
