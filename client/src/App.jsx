import React, { Suspense, lazy, useCallback, useEffect, useRef, useState } from 'react';
import {
  CalendarDays,
  Home,
  Repeat,
  Landmark,
  Target,
  TrendingUp,
  Sun,
  Moon,
  Settings2,
  LogOut,
  ChevronLeft,
  ChevronRight,
  Wallet,
  MailWarning,
  Eye,
  EyeOff,
  PiggyBank,
  HeartPulse,
  SlidersHorizontal
} from 'lucide-react';
import Dashboard from './components/Dashboard.jsx';
import Transactions from './components/Transactions.jsx';
import Budgets from './components/Budgets.jsx';
import Bills from './components/Bills.jsx';
import YearView from './components/YearView.jsx';
import Retirement from './components/Retirement.jsx';
import NetWorth from './components/NetWorth.jsx';
import SavingsGoals from './components/SavingsGoals.jsx';
import CategoriesDrawer from './components/CategoriesDrawer.jsx';
import AuthScreen from './components/AuthScreen.jsx';
import ResetPassword from './components/ResetPassword.jsx';
import VerifyEmail from './components/VerifyEmail.jsx';
import { api } from './api.js';
import { setAmountsHidden } from './chartTheme.jsx';

const HealthPage = lazy(() => import('./components/HealthPage.jsx'));

function currentMonth() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
}

function shiftMonth(month, delta) {
  const [y, m] = month.split('-').map(Number);
  const d = new Date(y, m - 1 + delta, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

function formatMonthLabel(month) {
  const [y, m] = month.split('-').map(Number);
  return new Date(y, m - 1, 1).toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
}

// One list of places to go. Time (month vs. year) is a control on the page,
// not a destination, so it lives next to the date picker instead of in the nav.
const NAV_SECTIONS = [
  {
    heading: 'Spending',
    items: [
      { id: 'overview', label: 'Overview', icon: Home, period: 'month-or-year' },
      { id: 'transactions', label: 'Transactions', short: 'Activity', icon: Repeat, period: 'month' },
      { id: 'budgets', label: 'Budgets', icon: Target, period: 'month' },
      { id: 'bills', label: 'Bills', icon: CalendarDays, period: 'month' }
    ]
  },
  {
    heading: 'Health',
    items: [{ id: 'health', label: 'Health', icon: HeartPulse }]
  },
  {
    heading: 'Planning',
    items: [
      { id: 'goals', label: 'Savings goals', short: 'Goals', icon: PiggyBank },
      { id: 'networth', label: 'Net Worth', short: 'Net worth', icon: Landmark },
      { id: 'retirement', label: 'Retirement', short: 'Retire', icon: TrendingUp }
    ]
  }
];

const NAV_ITEMS = NAV_SECTIONS.flatMap((s) => s.items);

// Phones get five tabs at most; the rest live behind "More".
const PHONE_TABS = ['overview', 'transactions', 'budgets', 'health'];
const PHONE_MORE = NAV_ITEMS.filter((n) => !PHONE_TABS.includes(n.id));

function MoreIcon() {
  return (
    <svg width="19" height="19" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <circle cx="5" cy="12" r="2" />
      <circle cx="12" cy="12" r="2" />
      <circle cx="19" cy="12" r="2" />
    </svg>
  );
}

const HEALTH_VIEWS = [
  { id: 'entry', label: 'Entry' },
  { id: 'matchup', label: 'Matchup' },
  { id: 'league', label: 'League' }
];

function sectionFromHash() {
  const id = window.location.hash.replace('#', '');
  return NAV_ITEMS.some((n) => n.id === id) ? id : 'overview';
}

function PeriodSwitcher({ label, onPrev, onNext, unit }) {
  return (
    <div className="period-switcher">
      <button className="icon-btn" onClick={onPrev} aria-label={`Previous ${unit}`}>
        <ChevronLeft size={16} />
      </button>
      <span className="period-label">{label}</span>
      <button className="icon-btn" onClick={onNext} aria-label={`Next ${unit}`}>
        <ChevronRight size={16} />
      </button>
    </div>
  );
}

function Brand() {
  return (
    <div className="brand">
      <span className="brand-mark">
        <Wallet size={15} strokeWidth={2.25} />
      </span>
      Wealthline
    </div>
  );
}

function ReverifyBanner({ email }) {
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);

  const send = async () => {
    setBusy(true);
    await api.resendVerification(email).catch(() => {});
    setSent(true);
    setBusy(false);
  };

  return (
    <div className="reverify-banner">
      <MailWarning size={15} />
      <span>
        {sent
          ? 'Confirmation link sent — check your inbox.'
          : "It's been a year since you confirmed this email. Please confirm it still reaches you."}
      </span>
      {!sent && (
        <button className="link-btn" onClick={send} disabled={busy}>
          {busy ? 'Sending…' : 'Send link'}
        </button>
      )}
    </div>
  );
}

// Shown at the top of every page in a demo account.
function DemoBanner({ onSignup }) {
  return (
    <div className="demo-banner" role="note">
      <span>
        <strong>Demo account.</strong> Jordan is 25, earns about $58k and all the data is made up. Click around and
        change anything; this copy is yours and is deleted after 24 hours.
      </span>
      <button className="link-btn" onClick={onSignup}>
        Create your own account
      </button>
    </div>
  );
}

// Early in the month the demo's current month is nearly empty, so open on last month.
function initialMonth(user) {
  if (user.isDemo && new Date().getDate() <= 7) return shiftMonth(currentMonth(), -1);
  return currentMonth();
}

function MainApp({ user, onLogout, onSignup, theme, setTheme }) {
  const [section, setSection] = useState(sectionFromHash);
  const [overviewRange, setOverviewRange] = useState('month');
  const [month, setMonth] = useState(() => initialMonth(user));
  const [year, setYear] = useState(new Date().getFullYear());
  const [categories, setCategories] = useState([]);
  const [refreshKey, setRefreshKey] = useState(0);
  const [showCategories, setShowCategories] = useState(false);
  const [showMore, setShowMore] = useState(false);
  const healthRef = useRef(null);
  const [healthView, setHealthView] = useState('entry');
  const [healthJoined, setHealthJoined] = useState(false);
  const onHealthReady = useCallback((joined) => setHealthJoined(joined), []);
  const [amountsHidden, setHidden] = useState(() => {
    try {
      return localStorage.getItem('wealthline-hide-amounts') === '1';
    } catch {
      return false;
    }
  });

  // Set before children render so every money() call this render sees it.
  setAmountsHidden(amountsHidden);

  const toggleAmounts = () => {
    const next = !amountsHidden;
    setHidden(next);
    try {
      localStorage.setItem('wealthline-hide-amounts', next ? '1' : '0');
    } catch {
      /* storage unavailable: setting lasts for this visit only */
    }
  };

  useEffect(() => {
    api
      .getCategories()
      .then(setCategories)
      .catch(() => {});
  }, [refreshKey]);

  // Keep the open section in the URL so refresh and the back button work.
  useEffect(() => {
    const onHash = () => setSection(sectionFromHash());
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  const go = (id) => {
    setShowMore(false);
    if (id === section) return;
    setHealthView('entry');
    setHealthJoined(false);
    window.location.hash = id;
    setSection(id);
    window.scrollTo(0, 0);
  };

  const bump = () => setRefreshKey((k) => k + 1);
  const current = NAV_ITEMS.find((n) => n.id === section);
  const showYear = section === 'overview' && overviewRange === 'year';
  const showMonth = current.period === 'month' || (current.period === 'month-or-year' && !showYear);

  const themeButton = (
    <button
      className="icon-btn"
      onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
      aria-label="Toggle theme"
      title="Toggle light / dark theme"
    >
      {theme === 'dark' ? <Sun size={16} /> : <Moon size={16} />}
    </button>
  );
  const privacyButton = (
    <button
      className={`icon-btn ${amountsHidden ? 'is-on' : ''}`}
      onClick={toggleAmounts}
      aria-pressed={amountsHidden}
      aria-label={amountsHidden ? 'Show amounts' : 'Hide amounts'}
      title={amountsHidden ? 'Show amounts' : 'Hide amounts (privacy mode)'}
    >
      {amountsHidden ? <EyeOff size={16} /> : <Eye size={16} />}
    </button>
  );
  const categoriesButton = (
    <button
      className="icon-btn"
      onClick={() => setShowCategories(true)}
      aria-label="Settings"
      title="Settings: categories, account and email recap"
    >
      <Settings2 size={16} />
    </button>
  );
  const logoutButton = (
    <button className="icon-btn" onClick={onLogout} aria-label="Log out" title="Log out">
      <LogOut size={16} />
    </button>
  );

  return (
    <div className={`app-shell ${section === 'health' ? 'on-health' : ''}`}>
      <aside className="sidebar">
        <Brand />
        <nav className="side-nav" aria-label="Main">
          {NAV_SECTIONS.map((group) => (
            <div className="side-nav-group" key={group.heading}>
              <div className="side-nav-heading">{group.heading}</div>
              {group.items.map((item) => {
                const Icon = item.icon;
                return (
                  <button
                    key={item.id}
                    className={`side-nav-btn ${section === item.id ? 'active' : ''}`}
                    aria-current={section === item.id ? 'page' : undefined}
                    onClick={() => go(item.id)}
                  >
                    <Icon size={17} strokeWidth={2} />
                    {item.label}
                  </button>
                );
              })}
            </div>
          ))}
        </nav>
        <div className="sidebar-footer">
          <span className="user-menu" title={user.email}>
            {user.email}
          </span>
          <div className="sidebar-actions">
            {privacyButton}
            {themeButton}
            {categoriesButton}
            {logoutButton}
          </div>
        </div>
      </aside>

      <div className="app-main">
        <header className="mobile-topbar">
          <Brand />
          <div className="topbar-actions">
            {privacyButton}
            {themeButton}
            {categoriesButton}
            {logoutButton}
          </div>
        </header>

        <main className="main-content">
          {user.isDemo && <DemoBanner onSignup={onSignup} />}
          {user.verificationStale && <ReverifyBanner email={user.email} />}

          <div className="page-head">
            <h1>{current.label}</h1>
            <div className="page-controls">
              {section === 'health' && healthJoined && (
                <>
                  <div className="segmented" role="group" aria-label="Health view">
                    {HEALTH_VIEWS.map((v) => (
                      <button
                        key={v.id}
                        className={healthView === v.id ? 'active' : ''}
                        aria-pressed={healthView === v.id}
                        onClick={() => healthRef.current?.setTab(v.id)}
                      >
                        {v.label}
                      </button>
                    ))}
                  </div>
                  <button
                    className="icon-btn"
                    onClick={() => healthRef.current?.openSettings()}
                    aria-label="Health settings and point system"
                    title="Health settings and point system"
                  >
                    <SlidersHorizontal size={16} />
                  </button>
                </>
              )}
              {section === 'overview' && (
                <div className="segmented" role="group" aria-label="Time range">
                  <button
                    className={overviewRange === 'month' ? 'active' : ''}
                    aria-pressed={overviewRange === 'month'}
                    onClick={() => setOverviewRange('month')}
                  >
                    Month
                  </button>
                  <button
                    className={overviewRange === 'year' ? 'active' : ''}
                    aria-pressed={overviewRange === 'year'}
                    onClick={() => setOverviewRange('year')}
                  >
                    Year
                  </button>
                </div>
              )}
              {showMonth && (
                <PeriodSwitcher
                  unit="month"
                  label={formatMonthLabel(month)}
                  onPrev={() => setMonth(shiftMonth(month, -1))}
                  onNext={() => setMonth(shiftMonth(month, 1))}
                />
              )}
              {showYear && (
                <PeriodSwitcher
                  unit="year"
                  label={year}
                  onPrev={() => setYear(year - 1)}
                  onNext={() => setYear(year + 1)}
                />
              )}
            </div>
          </div>

          {section === 'overview' && !showYear && <Dashboard month={month} refreshKey={refreshKey} onNavigate={go} />}
          {showYear && <YearView year={year} refreshKey={refreshKey} />}
          {section === 'transactions' && <Transactions month={month} categories={categories} onChange={bump} />}
          {section === 'budgets' && <Budgets month={month} categories={categories} onChange={bump} />}
          {section === 'bills' && <Bills month={month} categories={categories} onChange={bump} />}
          {section === 'goals' && <SavingsGoals onChange={bump} />}
          {section === 'networth' && <NetWorth />}
          {section === 'retirement' && <Retirement />}
          {section === 'health' && (
            <Suspense fallback={<div className="loading">Loading…</div>}>
              <HealthPage ref={healthRef} onTab={setHealthView} onReady={onHealthReady} />
            </Suspense>
          )}
        </main>
      </div>

      <nav className="bottom-tab-bar" aria-label="Main">
        {PHONE_TABS.map((id) => {
          const t = NAV_ITEMS.find((n) => n.id === id);
          const Icon = t.icon;
          return (
            <button
              key={t.id}
              className={section === t.id && !showMore ? 'active' : ''}
              aria-current={section === t.id ? 'page' : undefined}
              onClick={() => go(t.id)}
            >
              <Icon size={20} strokeWidth={2} />
              <span>{t.short || t.label}</span>
            </button>
          );
        })}
        <button
          className={showMore || PHONE_MORE.some((n) => n.id === section) ? 'active' : ''}
          aria-expanded={showMore}
          aria-haspopup="menu"
          onClick={() => setShowMore((v) => !v)}
        >
          <MoreIcon />
          <span>More</span>
        </button>
      </nav>

      {showMore && (
        <div className="more-sheet-backdrop" onClick={() => setShowMore(false)}>
          <div className="more-sheet" role="menu" aria-label="More pages" onClick={(e) => e.stopPropagation()}>
            {PHONE_MORE.map((t) => {
              const Icon = t.icon;
              return (
                <button
                  key={t.id}
                  role="menuitem"
                  className={`more-sheet-item ${section === t.id ? 'active' : ''}`}
                  onClick={() => go(t.id)}
                >
                  <Icon size={19} strokeWidth={2} />
                  {t.label}
                </button>
              );
            })}
            <button
              role="menuitem"
              className="more-sheet-item"
              onClick={() => {
                setShowMore(false);
                setShowCategories(true);
              }}
            >
              <Settings2 size={19} strokeWidth={2} />
              Settings
            </button>
          </div>
        </div>
      )}

      {showCategories && (
        <CategoriesDrawer
          categories={categories}
          onClose={() => setShowCategories(false)}
          onChange={bump}
          user={user}
          onSignedOut={onLogout}
        />
      )}
    </div>
  );
}

function tokenForPath(path) {
  if (window.location.pathname !== path) return null;
  return new URLSearchParams(window.location.search).get('token');
}

const getResetToken = () => tokenForPath('/reset-password');
const getVerifyToken = () => tokenForPath('/verify-email');

export default function App() {
  const [user, setUser] = useState(undefined); // undefined = checking, null = logged out, object = logged in
  const [theme, setTheme] = useState(() => localStorage.getItem('wealthline-theme') || 'dark');
  const [resetToken, setResetToken] = useState(getResetToken);
  const [verifyToken, setVerifyToken] = useState(getVerifyToken);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    document.documentElement.style.colorScheme = theme;
    localStorage.setItem('wealthline-theme', theme);
  }, [theme]);

  useEffect(() => {
    if (resetToken || verifyToken) return; // mid-flow; don't race the auth check
    api
      .me()
      .then(setUser)
      .catch(() => setUser(null));
  }, [resetToken, verifyToken]);

  const [authMode, setAuthMode] = useState('login');

  const logout = async () => {
    await api.logout().catch(() => {});
    setAuthMode('login');
    setUser(null);
  };

  // From the demo: leave it and land on the sign-up form.
  const signupFromDemo = async () => {
    await api.logout().catch(() => {});
    setAuthMode('signup');
    setUser(null);
  };

  if (verifyToken) {
    return (
      <VerifyEmail
        token={verifyToken}
        onVerified={(loggedInUser) => {
          window.history.replaceState({}, '', '/');
          setVerifyToken(null);
          setUser(loggedInUser);
        }}
        onBackToLogin={() => {
          window.history.replaceState({}, '', '/');
          setVerifyToken(null);
          setUser(null);
        }}
      />
    );
  }

  if (resetToken) {
    return (
      <ResetPassword
        token={resetToken}
        onDone={(loggedInUser) => {
          window.history.replaceState({}, '', '/');
          setResetToken(null);
          setUser(loggedInUser);
        }}
      />
    );
  }

  if (user === undefined) return <div className="loading">Loading…</div>;
  if (user === null) return <AuthScreen key={authMode} initialMode={authMode} onAuthenticated={setUser} />;
  return <MainApp user={user} onLogout={logout} onSignup={signupFromDemo} theme={theme} setTheme={setTheme} />;
}
