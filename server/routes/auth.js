const express = require('express');
const crypto = require('crypto');
const { sql, seedDefaultCategories } = require('../database');
const { hashPassword, verifyPassword, createToken, requireAuth, COOKIE_NAME, cookieOptions } = require('../auth');
const { sendPasswordResetEmail, sendVerificationEmail, emailConfigured } = require('../email');
const { rateLimit } = require('../rateLimit');
const { createDemoUser } = require('../demo/seedDemo');
const { leaveLeague } = require('../health/leagues');

// Set DEMO_DISABLED=true to hide the "Try the demo" button and endpoint.
const DEMO_ENABLED = process.env.DEMO_DISABLED !== 'true';

const router = express.Router();

function hashToken(token) {
  return crypto.createHash('sha256').update(token).digest('hex');
}

// Set SIGNUP_DISABLED=true to close registration, or SIGNUP_INVITE_CODE=<secret>
// to require an invite code. Neither set means open registration.
const SIGNUP_DISABLED = process.env.SIGNUP_DISABLED === 'true';
const SIGNUP_INVITE_CODE = process.env.SIGNUP_INVITE_CODE || '';

// Email verification is only enforced when an email provider is actually
// configured — otherwise nobody could ever verify, and signup would be a trap.
const VERIFY_EMAILS = emailConfigured();

// Addresses go stale — people abandon inboxes, and password reset depends on
// the address still working. Confirmation is asked for again after this long.
const REVERIFY_DAYS = Number(process.env.REVERIFY_DAYS || 365);

function verificationStale(user) {
  if (!VERIFY_EMAILS || !user?.email_verified) return false;
  if (!user.email_verified_at) return true;
  const ageDays = (Date.now() - new Date(user.email_verified_at).getTime()) / 86_400_000;
  return ageDays >= REVERIFY_DAYS;
}

function timingSafeEqual(a, b) {
  const bufA = Buffer.from(String(a));
  const bufB = Buffer.from(String(b));
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function appUrl() {
  return process.env.APP_URL || 'http://localhost:5173';
}

// Delivery failures must not fail the surrounding request: the account (or
// reset token) is already written, and a provider outage shouldn't leave the
// user with a 500 and no way forward. They can retry from the "resend" button.
async function issueVerification(userId, email) {
  const rawToken = crypto.randomBytes(32).toString('hex');
  const expires = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
  await sql`
    UPDATE users SET verify_token_hash = ${hashToken(rawToken)}, verify_token_expires = ${expires} WHERE id = ${userId}
  `;
  try {
    await sendVerificationEmail(email, `${appUrl()}/verify-email?token=${rawToken}`);
    return true;
  } catch (err) {
    console.error('Verification email failed to send:', err.message);
    return false;
  }
}

router.get('/config', (req, res) => {
  res.json({
    signupEnabled: !SIGNUP_DISABLED,
    inviteRequired: !SIGNUP_DISABLED && Boolean(SIGNUP_INVITE_CODE),
    verificationRequired: VERIFY_EMAILS,
    demoEnabled: DEMO_ENABLED
  });
});

// "Try the demo": makes a fresh throwaway account full of made-up history and
// signs the visitor into it. Each visitor gets their own copy.
router.post(
  '/demo',
  rateLimit([{ scope: 'demo', by: 'ip', max: 10, windowMinutes: 60 }]),
  async (req, res, next) => {
    try {
      if (!DEMO_ENABLED) return res.status(404).json({ error: 'The demo is turned off on this site.' });
      await res.locals.recordAuthFailure?.(); // each demo counts toward the per-IP cap
      const demo = await createDemoUser(sql);
      res.cookie(COOKIE_NAME, createToken(demo.id, 0), { ...cookieOptions, maxAge: 24 * 60 * 60 * 1000 });
      res.status(201).json({ id: demo.id, email: demo.email, isDemo: true });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/signup',
  rateLimit([{ scope: 'signup', by: 'ip', max: 8, windowMinutes: 60 }]),
  async (req, res, next) => {
    try {
      if (SIGNUP_DISABLED) {
        return res.status(403).json({ error: 'Registration is closed on this instance.' });
      }
      const { email, password, inviteCode } = req.body;
      if (SIGNUP_INVITE_CODE && !timingSafeEqual(inviteCode || '', SIGNUP_INVITE_CODE)) {
        await res.locals.recordAuthFailure?.();
        return res.status(403).json({ error: 'That invite code is not valid.' });
      }
      if (!email || !password || password.length < 8) {
        return res.status(400).json({ error: 'Email and a password of at least 8 characters are required' });
      }
      const normalizedEmail = String(email).trim().toLowerCase();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
        return res.status(400).json({ error: 'That email address does not look valid.' });
      }
      const [existing] = await sql`SELECT id FROM users WHERE email = ${normalizedEmail}`;
      if (existing) return res.status(409).json({ error: 'An account with that email already exists' });

      await res.locals.recordAuthFailure?.(); // signups count toward the per-IP cap

      const id = crypto.randomUUID();
      await sql`
        INSERT INTO users (id, email, password_hash, created_at, email_verified)
        VALUES (${id}, ${normalizedEmail}, ${hashPassword(password)}, ${new Date().toISOString()}, ${!VERIFY_EMAILS})
      `;
      await seedDefaultCategories(id);

      if (VERIFY_EMAILS) {
        const delivered = await issueVerification(id, normalizedEmail);
        return res.status(201).json({ pendingVerification: true, email: normalizedEmail, delivered });
      }

      const token = createToken(id, 0);
      res.cookie(COOKIE_NAME, token, cookieOptions);
      res.status(201).json({ id, email: normalizedEmail });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/login',
  rateLimit([
    { scope: 'login', by: 'email', max: 8, windowMinutes: 15 },
    { scope: 'login', by: 'ip', max: 30, windowMinutes: 15 }
  ]),
  async (req, res, next) => {
    try {
      const { email, password } = req.body;
      if (!email || !password) return res.status(400).json({ error: 'Email and password are required' });
      const normalizedEmail = String(email).trim().toLowerCase();
      const [user] = await sql`SELECT * FROM users WHERE email = ${normalizedEmail}`;
      if (!user || user.is_demo || !verifyPassword(password, user.password_hash)) {
        await res.locals.recordAuthFailure?.();
        return res.status(401).json({ error: 'Invalid email or password' });
      }
      if (VERIFY_EMAILS && !user.email_verified) {
        return res.status(403).json({ error: 'Please verify your email first.', pendingVerification: true });
      }
      const token = createToken(user.id, user.token_version);
      res.cookie(COOKIE_NAME, token, cookieOptions);
      res.json({ id: user.id, email: user.email });
    } catch (err) {
      next(err);
    }
  }
);

router.post('/verify-email', async (req, res, next) => {
  try {
    const { token } = req.body;
    if (!token) return res.status(400).json({ error: 'A verification token is required' });
    const [user] = await sql`
      SELECT * FROM users WHERE verify_token_hash = ${hashToken(token)} AND verify_token_expires > now()
    `;
    if (!user) return res.status(400).json({ error: 'This verification link is invalid or has expired.' });

    await sql`
      UPDATE users
      SET email_verified = true, email_verified_at = now(), verify_token_hash = NULL, verify_token_expires = NULL
      WHERE id = ${user.id}
    `;
    const authToken = createToken(user.id, user.token_version);
    res.cookie(COOKIE_NAME, authToken, cookieOptions);
    res.json({ id: user.id, email: user.email });
  } catch (err) {
    next(err);
  }
});

router.post(
  '/resend-verification',
  rateLimit([{ scope: 'resend', by: 'email', max: 3, windowMinutes: 60 }]),
  async (req, res, next) => {
    try {
      const { email } = req.body;
      if (!email) return res.status(400).json({ error: 'Email is required' });
      await res.locals.recordAuthFailure?.();
      const normalizedEmail = String(email).trim().toLowerCase();
      const [user] = await sql`
        SELECT id, email_verified, email_verified_at FROM users WHERE email = ${normalizedEmail}
      `;
      if (user && VERIFY_EMAILS && (!user.email_verified || verificationStale(user))) {
        await issueVerification(user.id, normalizedEmail);
      }
      // Same response either way, so this can't be used to discover accounts.
      res.json({ message: 'If that account needs verification, a new link is on its way.' });
    } catch (err) {
      next(err);
    }
  }
);

router.post('/logout', (req, res) => {
  res.clearCookie(COOKIE_NAME, cookieOptions);
  res.status(204).end();
});

router.post('/forgot-password', rateLimit([
  { scope: 'forgot', by: 'email', max: 5, windowMinutes: 60 },
  { scope: 'forgot', by: 'ip', max: 15, windowMinutes: 60 }
]), async (req, res, next) => {
  try {
    const { email } = req.body;
    if (!email) return res.status(400).json({ error: 'Email is required' });
    await res.locals.recordAuthFailure?.();
    const normalizedEmail = String(email).trim().toLowerCase();
    const [user] = await sql`SELECT id FROM users WHERE email = ${normalizedEmail} AND is_demo = false`;

    // Always respond the same way whether or not the account exists, so this
    // endpoint can't be used to discover which emails have accounts.
    if (user) {
      const rawToken = crypto.randomBytes(32).toString('hex');
      const expires = new Date(Date.now() + 60 * 60 * 1000).toISOString();
      await sql`
        UPDATE users SET reset_token_hash = ${hashToken(rawToken)}, reset_token_expires = ${expires} WHERE id = ${user.id}
      `;
      const appUrl = process.env.APP_URL || 'http://localhost:5173';
      const resetUrl = `${appUrl}/reset-password?token=${rawToken}`;
      try {
        await sendPasswordResetEmail(normalizedEmail, resetUrl);
      } catch (err) {
        // Same reasoning as verification: never turn a provider outage into a
        // 500 that also leaks whether the account exists.
        console.error('Password reset email failed to send:', err.message);
      }
    }

    res.json({ message: 'If an account exists for that email, a reset link has been sent.' });
  } catch (err) {
    next(err);
  }
});

router.post('/reset-password', async (req, res, next) => {
  try {
    const { token, password } = req.body;
    if (!token || !password || password.length < 8) {
      return res.status(400).json({ error: 'A token and a password of at least 8 characters are required' });
    }
    const [user] = await sql`
      SELECT * FROM users WHERE reset_token_hash = ${hashToken(token)} AND reset_token_expires > now()
    `;
    if (!user) return res.status(400).json({ error: 'This reset link is invalid or has expired' });

    await sql`
      UPDATE users
      SET password_hash = ${hashPassword(password)},
          reset_token_hash = NULL,
          reset_token_expires = NULL,
          token_version = token_version + 1
      WHERE id = ${user.id}
    `;

    // Every session minted before this point is now invalid, so whoever
    // triggered the reset is the only one still signed in.
    const [updated] = await sql`SELECT token_version FROM users WHERE id = ${user.id}`;
    const authToken = createToken(user.id, updated.token_version);
    res.cookie(COOKIE_NAME, authToken, cookieOptions);
    res.json({ id: user.id, email: user.email });
  } catch (err) {
    next(err);
  }
});

const USER_TABLES = [
  'transactions',
  'budgets',
  'bills',
  'goals',
  'account_snapshots',
  'accounts',
  'categories',
  'health_profiles',
  'health_days',
  'health_sync',
  'health_league_members'
];

// Everything the account holds, in one file. Pairs with deletion: people should
// be able to take their data with them before removing it.
router.get('/export', requireAuth, async (req, res, next) => {
  try {
    const data = { exportedAt: new Date().toISOString(), email: req.user.email };
    for (const table of USER_TABLES) {
      data[table] = await sql(`SELECT * FROM ${table} WHERE user_id = $1`, [req.userId]);
    }
    res.setHeader('Content-Disposition', `attachment; filename="wealthline-export-${Date.now()}.json"`);
    res.json(data);
  } catch (err) {
    next(err);
  }
});

router.post('/sign-out-everywhere', requireAuth, async (req, res, next) => {
  try {
    await sql`UPDATE users SET token_version = token_version + 1 WHERE id = ${req.userId}`;
    res.clearCookie(COOKIE_NAME, cookieOptions);
    res.status(204).end();
  } catch (err) {
    next(err);
  }
});

router.delete('/account', requireAuth, async (req, res, next) => {
  try {
    const { password } = req.body || {};
    const [user] = await sql`SELECT password_hash FROM users WHERE id = ${req.userId}`;
    if (!user || !password || !verifyPassword(password, user.password_hash)) {
      return res.status(403).json({ error: 'Enter your current password to delete your account.' });
    }
    await leaveLeague(req.userId); // hands a league they run to someone else
    for (const table of USER_TABLES) {
      await sql(`DELETE FROM ${table} WHERE user_id = $1`, [req.userId]);
    }
    await sql`DELETE FROM users WHERE id = ${req.userId}`;
    res.clearCookie(COOKIE_NAME, cookieOptions);
    res.status(204).end();
  } catch (err) {
    next(err);
  }
});

router.get('/me', requireAuth, (req, res) => {
  // requireAuth already loaded the row; no need to query again.
  res.json({
    id: req.user.id,
    email: req.user.email,
    isDemo: !!req.user.is_demo,
    verificationStale: req.user.is_demo ? false : verificationStale(req.user)
  });
});

module.exports = router;
