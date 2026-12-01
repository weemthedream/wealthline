import React, { useEffect, useState } from 'react';
import { Wallet } from 'lucide-react';
import { api } from '../api.js';

export default function AuthScreen({ onAuthenticated, initialMode = 'login' }) {
  const [mode, setMode] = useState(initialMode); // 'login' | 'signup' | 'forgot'
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [inviteCode, setInviteCode] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [forgotSent, setForgotSent] = useState(false);
  const [pendingVerification, setPendingVerification] = useState(false);
  const [resent, setResent] = useState(false);
  const [config, setConfig] = useState({ signupEnabled: true, inviteRequired: false, verificationRequired: false });
  const [demoBusy, setDemoBusy] = useState(false);

  const startDemo = async () => {
    setError('');
    setDemoBusy(true);
    try {
      onAuthenticated(await api.startDemo());
    } catch (err) {
      setError(err.message);
      setDemoBusy(false);
    }
  };

  useEffect(() => {
    api
      .authConfig()
      .then(setConfig)
      .catch(() => {});
  }, []);

  const submit = async (e) => {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      if (mode === 'forgot') {
        await api.forgotPassword(email);
        setForgotSent(true);
      } else {
        const user =
          mode === 'login' ? await api.login(email, password) : await api.signup(email, password, inviteCode);
        if (user?.pendingVerification) {
          setPendingVerification(true);
          return;
        }
        onAuthenticated(user);
      }
    } catch (err) {
      if (err.data?.pendingVerification) setPendingVerification(true);
      else setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const switchMode = (next) => {
    setMode(next);
    setError('');
    setForgotSent(false);
    setPendingVerification(false);
    setResent(false);
  };

  const resendVerification = async () => {
    await api.resendVerification(email).catch(() => {});
    setResent(true);
  };

  const titles = { login: 'Log in', signup: 'Create your account', forgot: 'Reset your password' };

  return (
    <div className="auth-screen">
      <div className="auth-card">
        <div className="brand" style={{ justifyContent: 'center', marginBottom: 20 }}>
          <span className="brand-mark">
            <Wallet size={15} strokeWidth={2.25} />
          </span>
          Wealthline
        </div>
        <h2 style={{ textAlign: 'center', marginTop: 0 }}>{titles[mode]}</h2>

        {error && <div className="error-box">{error}</div>}

        {pendingVerification ? (
          <div style={{ textAlign: 'center' }}>
            <p className="empty-hint">
              Check <strong>{email}</strong> for a confirmation link to activate your account.
            </p>
            {resent ? (
              <p className="empty-hint">A new link has been sent.</p>
            ) : (
              <button type="button" className="link-btn" onClick={resendVerification}>
                Resend the link
              </button>
            )}
          </div>
        ) : mode === 'forgot' && forgotSent ? (
          <p className="empty-hint" style={{ textAlign: 'center' }}>
            If an account exists for that email, a reset link is on its way. Check your inbox.
          </p>
        ) : (
          <form onSubmit={submit} className="stack-gap-sm">
            <label>
              Email
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                autoComplete="email"
                required
              />
            </label>
            {mode === 'signup' && config.inviteRequired && (
              <label>
                Invite code
                <input
                  type="text"
                  value={inviteCode}
                  onChange={(e) => setInviteCode(e.target.value)}
                  placeholder="Required to create an account"
                  required
                />
              </label>
            )}
            {mode !== 'forgot' && (
              <label>
                Password
                <input
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                  minLength={mode === 'signup' ? 8 : undefined}
                  required
                />
              </label>
            )}
            <button type="submit" className="primary-btn" disabled={busy} style={{ marginTop: 8 }}>
              {busy ? 'Please wait…' : mode === 'login' ? 'Log in' : mode === 'signup' ? 'Sign up' : 'Send reset link'}
            </button>
          </form>
        )}

        {mode === 'login' && (
          <p className="auth-switch">
            <button type="button" className="link-btn" onClick={() => switchMode('forgot')}>
              Forgot password?
            </button>
          </p>
        )}

        <p className="auth-switch">
          {mode === 'forgot' ? (
            <button type="button" className="link-btn" onClick={() => switchMode('login')}>
              Back to log in
            </button>
          ) : mode === 'signup' ? (
            <>
              Already have an account?{' '}
              <button type="button" className="link-btn" onClick={() => switchMode('login')}>
                Log in
              </button>
            </>
          ) : (
            config.signupEnabled && (
              <>
                Don't have an account?{' '}
                <button type="button" className="link-btn" onClick={() => switchMode('signup')}>
                  Sign up
                </button>
              </>
            )
          )}
        </p>

        {config.demoEnabled && mode !== 'forgot' && !pendingVerification && (
          <div className="demo-entry">
            <div className="demo-divider">
              <span>or</span>
            </div>
            <button type="button" className="secondary-btn demo-btn" onClick={startDemo} disabled={demoBusy || busy}>
              {demoBusy ? 'Setting up the demo…' : 'Try the demo'}
            </button>
            <p className="demo-note">
              Look around a sample account: Jordan, 25, with six months of made-up spending, budgets and goals. No
              sign-up needed.
            </p>
          </div>
        )}

        {mode === 'signup' && !pendingVerification && (
          <p className="auth-disclaimer">
            Wealthline is an independently built personal project, not a bank or a registered financial service. Your
            data is private to your account, but please don't store anything you couldn't afford to lose.
          </p>
        )}
      </div>
    </div>
  );
}
