const crypto = require('crypto');
const { neon } = require('@neondatabase/serverless');

if (!process.env.DATABASE_URL) {
  throw new Error('DATABASE_URL environment variable is required (a Postgres connection string, e.g. from Neon).');
}

const sql = neon(process.env.DATABASE_URL);

// Neon suspends idle computes (scale to zero). The first query after a suspend
// can fail at the socket level while the compute wakes, so transient connection
// errors get a short backoff rather than failing the request outright.
function isTransient(err) {
  const text = `${err?.message || ''} ${err?.sourceError?.message || ''} ${err?.sourceError?.cause?.code || ''}`;
  return /fetch failed|other side closed|UND_ERR_SOCKET|ECONNRESET|ETIMEDOUT|EAI_AGAIN|503|502/i.test(text);
}

async function withRetry(fn, { attempts = 4, baseDelayMs = 250 } = {}) {
  let lastError;
  for (let attempt = 0; attempt < attempts; attempt++) {
    try {
      return await fn();
    } catch (err) {
      lastError = err;
      if (!isTransient(err) || attempt === attempts - 1) throw err;
      await new Promise((r) => setTimeout(r, baseDelayMs * 2 ** attempt));
    }
  }
  throw lastError;
}

async function createSchema() {
  await sql`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      email TEXT UNIQUE NOT NULL,
      password_hash TEXT NOT NULL,
      created_at TEXT NOT NULL,
      reset_token_hash TEXT,
      reset_token_expires TIMESTAMPTZ
    )
  `;
  await sql`ALTER TABLE users ADD COLUMN IF NOT EXISTS reset_token_hash TEXT`;
  await sql`ALTER TABLE users ADD COLUMN IF NOT EXISTS reset_token_expires TIMESTAMPTZ`;
  await sql`ALTER TABLE users ADD COLUMN IF NOT EXISTS email_verified BOOLEAN NOT NULL DEFAULT false`;
  // Bumped whenever sessions must be invalidated (password reset, "sign out
  // everywhere"). Tokens carry the value they were minted with.
  await sql`ALTER TABLE users ADD COLUMN IF NOT EXISTS token_version INTEGER NOT NULL DEFAULT 0`;
  await sql`ALTER TABLE users ADD COLUMN IF NOT EXISTS email_verified_at TIMESTAMPTZ`;
  // Already-verified accounts start their clock now rather than being nagged
  // the moment re-verification ships.
  await sql`UPDATE users SET email_verified_at = now() WHERE email_verified = true AND email_verified_at IS NULL`;
  await sql`ALTER TABLE users ADD COLUMN IF NOT EXISTS verify_token_hash TEXT`;
  // Monthly recap email: opt-in, and the last month already sent so a retry never doubles up.
  await sql`ALTER TABLE users ADD COLUMN IF NOT EXISTS monthly_recap BOOLEAN NOT NULL DEFAULT false`;
  await sql`ALTER TABLE users ADD COLUMN IF NOT EXISTS last_recap_month TEXT`;
  // Throwaway demo accounts (see server/demo/seedDemo.js); cleaned up after a day.
  await sql`ALTER TABLE users ADD COLUMN IF NOT EXISTS is_demo BOOLEAN NOT NULL DEFAULT false`;
  await sql`ALTER TABLE users ADD COLUMN IF NOT EXISTS verify_token_expires TIMESTAMPTZ`;
  // Accounts that existed before verification was introduced stay usable.
  await sql`UPDATE users SET email_verified = true WHERE email_verified = false AND verify_token_hash IS NULL`;

  await sql`
    CREATE TABLE IF NOT EXISTS auth_attempts (
      id TEXT PRIMARY KEY,
      bucket TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    )
  `;
  await sql`CREATE INDEX IF NOT EXISTS idx_auth_attempts_bucket ON auth_attempts(bucket, created_at)`;
  await sql`
    CREATE TABLE IF NOT EXISTS categories (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      name TEXT NOT NULL,
      type TEXT NOT NULL,
      color TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    )
  `;
  await sql`
    CREATE TABLE IF NOT EXISTS transactions (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      date TEXT NOT NULL,
      amount DOUBLE PRECISION NOT NULL,
      category_id TEXT NOT NULL,
      type TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT ''
    )
  `;
  await sql`
    CREATE TABLE IF NOT EXISTS budgets (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      category_id TEXT NOT NULL,
      month TEXT NOT NULL,
      limit_amount DOUBLE PRECISION NOT NULL,
      UNIQUE(user_id, category_id, month)
    )
  `;
  await sql`
    CREATE TABLE IF NOT EXISTS bills (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      name TEXT NOT NULL,
      amount DOUBLE PRECISION NOT NULL,
      due_day INTEGER NOT NULL,
      category_id TEXT,
      frequency TEXT NOT NULL DEFAULT 'monthly',
      active BOOLEAN NOT NULL DEFAULT true,
      paid_months TEXT NOT NULL DEFAULT '[]'
    )
  `;
  await sql`
    CREATE TABLE IF NOT EXISTS goals (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      name TEXT NOT NULL,
      target_amount DOUBLE PRECISION NOT NULL,
      target_date TEXT NOT NULL,
      current_amount DOUBLE PRECISION NOT NULL DEFAULT 0,
      monthly_contribution DOUBLE PRECISION NOT NULL DEFAULT 0,
      expected_return_pct DOUBLE PRECISION NOT NULL DEFAULT 6
    )
  `;
  // Goals come in two kinds: 'retirement' (long-term, with investment growth)
  // and 'savings' (short-term pots for a trip or a purchase, no growth).
  await sql`ALTER TABLE goals ADD COLUMN IF NOT EXISTS kind TEXT NOT NULL DEFAULT 'retirement'`;
  await sql`ALTER TABLE goals ADD COLUMN IF NOT EXISTS color TEXT`;
  await sql`
    CREATE TABLE IF NOT EXISTS accounts (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      name TEXT NOT NULL,
      type TEXT NOT NULL,
      is_liability BOOLEAN NOT NULL DEFAULT false,
      balance DOUBLE PRECISION NOT NULL DEFAULT 0,
      color TEXT NOT NULL DEFAULT '#6366f1',
      created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    )
  `;
  await sql`
    CREATE TABLE IF NOT EXISTS account_snapshots (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      account_id TEXT NOT NULL,
      date TEXT NOT NULL,
      balance DOUBLE PRECISION NOT NULL,
      UNIQUE(account_id, date)
    )
  `;
  // Health: opt-in. A profile row means the person joined; each day's log is one
  // JSON document (its shape is cleanDay in health/scoring.mjs).
  await sql`
    CREATE TABLE IF NOT EXISTS health_profiles (
      user_id TEXT PRIMARY KEY,
      team TEXT NOT NULL,
      water_target INTEGER NOT NULL DEFAULT 90,
      start_date TEXT NOT NULL,
      time_zone TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    )
  `;
  await sql`
    CREATE TABLE IF NOT EXISTS health_days (
      user_id TEXT NOT NULL,
      date TEXT NOT NULL,
      data JSONB NOT NULL,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      PRIMARY KEY (user_id, date)
    )
  `;
  // The iPhone shortcut's private key, stored as a hash, and how its last sync went.
  await sql`
    CREATE TABLE IF NOT EXISTS health_sync (
      user_id TEXT PRIMARY KEY,
      key_hash TEXT UNIQUE NOT NULL,
      last_at TIMESTAMPTZ,
      last_note TEXT
    )
  `;
  await sql`
    CREATE TABLE IF NOT EXISTS health_leagues (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      code TEXT UNIQUE NOT NULL,
      owner_id TEXT NOT NULL,
      start_week TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    )
  `;
  // Members who leave keep their row (left_week), so past weeks still add up.
  await sql`
    CREATE TABLE IF NOT EXISTS health_league_members (
      id TEXT PRIMARY KEY,
      league_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      joined_week TEXT NOT NULL,
      left_week TEXT,
      joined_at TIMESTAMPTZ NOT NULL DEFAULT now()
    )
  `;
  await sql`CREATE UNIQUE INDEX IF NOT EXISTS idx_health_one_league ON health_league_members(user_id) WHERE left_week IS NULL`;
  await sql`CREATE INDEX IF NOT EXISTS idx_health_members_league ON health_league_members(league_id)`;
  // Final results, written once when a week locks.
  await sql`
    CREATE TABLE IF NOT EXISTS health_league_weeks (
      league_id TEXT NOT NULL,
      week TEXT NOT NULL,
      results JSONB NOT NULL,
      PRIMARY KEY (league_id, week)
    )
  `;
  await sql`CREATE INDEX IF NOT EXISTS idx_categories_user ON categories(user_id)`;
  await sql`CREATE INDEX IF NOT EXISTS idx_transactions_user ON transactions(user_id)`;
  await sql`CREATE INDEX IF NOT EXISTS idx_transactions_user_date ON transactions(user_id, date)`;
  await sql`CREATE INDEX IF NOT EXISTS idx_budgets_user ON budgets(user_id)`;
  await sql`CREATE INDEX IF NOT EXISTS idx_bills_user ON bills(user_id)`;
  await sql`CREATE INDEX IF NOT EXISTS idx_goals_user ON goals(user_id)`;
  await sql`CREATE INDEX IF NOT EXISTS idx_accounts_user ON accounts(user_id)`;
  await sql`CREATE INDEX IF NOT EXISTS idx_account_snapshots_user ON account_snapshots(user_id)`;
  await sql`CREATE INDEX IF NOT EXISTS idx_account_snapshots_account ON account_snapshots(account_id, date)`;
}

// Schema setup runs once per cold start. A rejected promise is deliberately NOT
// cached: caching one would poison every later request on this warm instance,
// so a single cold-start blip would take the whole app down until it recycled.
let schemaPromise = null;

function ready() {
  if (!schemaPromise) {
    schemaPromise = withRetry(createSchema).catch((err) => {
      schemaPromise = null; // let the next request try again
      throw err;
    });
  }
  return schemaPromise;
}

// Expense colours follow the validated categorical slot order so a new user's
// spending chart is CVD-safe and legible on both the light and dark surfaces.
const DEFAULT_CATEGORIES = [
  { name: 'Salary', type: 'income', color: '#199e70' },
  { name: 'Freelance', type: 'income', color: '#1baf7a' },
  { name: 'Other Income', type: 'income', color: '#008300' },
  { name: 'Groceries', type: 'expense', color: '#3987e5' },
  { name: 'Rent', type: 'expense', color: '#d95926' },
  { name: 'Utilities', type: 'expense', color: '#199e70' },
  { name: 'Transport', type: 'expense', color: '#c98500' },
  { name: 'Dining Out', type: 'expense', color: '#d55181' },
  { name: 'Entertainment', type: 'expense', color: '#9085e9' },
  { name: 'Other', type: 'expense', color: '#71717a' }
];

async function seedDefaultCategories(userId) {
  for (const cat of DEFAULT_CATEGORIES) {
    await sql`
      INSERT INTO categories (id, user_id, name, type, color)
      VALUES (${crypto.randomUUID()}, ${userId}, ${cat.name}, ${cat.type}, ${cat.color})
    `;
  }
}

module.exports = { sql, ready, seedDefaultCategories, withRetry };
