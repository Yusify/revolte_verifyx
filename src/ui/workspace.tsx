'use client';

import {
  ArrowRight,
  Building2,
  ChevronRight,
  CircleDot,
  Clock4,
  Globe2,
  LayoutDashboard,
  LogOut,
  Menu,
  Moon,
  Plus,
  ScanLine,
  ShieldCheck,
  Sun,
  Ticket,
  Users,
  X,
} from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import type { Business, User } from '../shared/types';
import { apiCall, errorCode, useData } from './client';
import { Brand, ErrorMessage, Heading, Loading } from './common';
import { AccountsTable, BusinessesTable, CouponTable, EditDialog, type Editor } from './management';
import { Overview } from './overview';
import { Redemptions } from './redemptions';
import { Cashier } from './scanner';
import { words, type Locale, type Words } from './words';

type View = 'overview' | 'coupons' | 'businesses' | 'team' | 'activity' | 'terminal';
type Theme = 'light' | 'dark';
type Preferences = {
  t: Words;
  locale: Locale;
  theme: Theme;
  onLocale: () => void;
  onTheme: () => void;
};

const navigation = [
  { id: 'overview', Icon: LayoutDashboard },
  { id: 'coupons', Icon: Ticket },
  { id: 'businesses', Icon: Building2 },
  { id: 'team', Icon: Users },
  { id: 'activity', Icon: Clock4 },
] as const;

function PreferencesButtons({ t, locale, theme, onLocale, onTheme }: Preferences) {
  const ThemeIcon = theme === 'dark' ? Sun : Moon;
  return (
    <div className="preferences">
      <button className="button secondary small lang" aria-label={t.language} onClick={onLocale}>
        <Globe2 size={16} aria-hidden />
        {locale === 'en' ? 'EN' : 'AZ'}
      </button>
      <button
        className="icon-button"
        aria-label={theme === 'dark' ? t.light : t.dark}
        title={theme === 'dark' ? t.light : t.dark}
        onClick={onTheme}
      >
        <ThemeIcon size={18} aria-hidden />
      </button>
    </div>
  );
}

function SignIn({
  prefs,
  login,
  onRetry,
  serviceError,
  sessionEnded,
}: {
  prefs: Preferences;
  login: (user: User) => void;
  onRetry: () => void;
  serviceError?: string;
  sessionEnded: boolean;
}) {
  const { t } = prefs;
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const fields = new FormData(event.currentTarget);
    setBusy(true);
    setError(undefined);
    try {
      const result = await apiCall<{ user: User }>('auth/login', 'POST', {
        email: fields.get('email'),
        password: fields.get('password'),
      });
      login(result.user);
    } catch (reason) {
      setError(errorCode(reason));
    } finally {
      setBusy(false);
    }
  }
  return (
    <main className="login-shell">
      <section className="login-story">
        <Brand subtitle={t.product} />
        <div className="story-core">
          <div className="story-art" aria-hidden>
            <div className="story-orbit one" />
            <div className="story-orbit two" />
            <div className="story-orbit three" />
            <span className="story-ticket">
              <ScanLine size={60} strokeWidth={1.3} />
            </span>
            <span className="story-chip a">
              <Ticket size={19} />
            </span>
            <span className="story-chip b">
              <ShieldCheck size={19} />
            </span>
          </div>
          <p className="eyebrow">{t.overline}</p>
          <h1>{t.heroTitle}</h1>
          <p>{t.heroText}</p>
        </div>
        <div className="story-features">
          <div>
            <span>
              <ScanLine size={20} aria-hidden />
            </span>
            <div>
              <strong>{t.heroFast}</strong>
              <p>{t.heroFastText}</p>
            </div>
          </div>
          <div>
            <span>
              <ShieldCheck size={20} aria-hidden />
            </span>
            <div>
              <strong>{t.heroSafe}</strong>
              <p>{t.heroSafeText}</p>
            </div>
          </div>
        </div>
      </section>
      <section className="login-side">
        <div className="login-top">
          <span className="workspace-pill">
            <CircleDot size={14} aria-hidden />
            {t.online}
          </span>
          <PreferencesButtons {...prefs} />
        </div>
        <div className="login-card">
          <span className="signin-icon">
            <ShieldCheck size={24} aria-hidden />
          </span>
          <h2>{t.welcome}</h2>
          <p>{t.signInIntro}</p>
          <ErrorMessage
            t={t}
            error={error ?? serviceError ?? (sessionEnded ? 'unauthenticated' : undefined)}
            retry={!error && serviceError ? onRetry : undefined}
          />
          <form onSubmit={submit}>
            <label>
              {t.email}
              <input
                type="email"
                name="email"
                autoComplete="username"
                maxLength={254}
                placeholder="name@example.com"
                required
              />
            </label>
            <label>
              {t.password}
              <input
                type="password"
                name="password"
                autoComplete="current-password"
                maxLength={128}
                required
              />
            </label>
            <button className="button primary large" disabled={busy}>
              {busy ? t.signingIn : t.signIn}
              <ArrowRight size={18} aria-hidden />
            </button>
          </form>
        </div>
        <footer className="login-footer">
          VerifyX <span>·</span> {t.system}
        </footer>
      </section>
    </main>
  );
}

function AdminContent({
  prefs,
  user,
  view,
  navigate,
}: {
  prefs: Preferences;
  user: User;
  view: Exclude<View, 'terminal'>;
  navigate: (value: View) => void;
}) {
  const { t, locale } = prefs;
  const [revision, setRevision] = useState(0);
  const [business, setBusiness] = useState('');
  const [mode, setMode] = useState('live');
  const [page, setPage] = useState(1);
  const [editor, setEditor] = useState<Editor>();
  const scoped = user.role === 'super_admin';
  const businesses = useData<{ items: Business[] }>('businesses', revision);
  const available = businesses.data?.items ?? [];
  const query = new URLSearchParams({ mode });
  if (business && scoped) query.set('business', business);
  const reportQuery = query.toString();
  query.set('page', String(page));

  const canCreateCoupon = scoped && view === 'coupons';
  const onEdit = (value: Editor) => setEditor(value);
  const heading = {
    overview: { title: t.dashboardTitle, text: t.dashboardText },
    coupons: { title: t.coupons, text: t.couponsText },
    businesses: { title: t.businesses, text: t.businessesText },
    team: { title: t.team, text: t.teamText },
    activity: { title: t.activity, text: t.historyText },
  }[view];
  const add = canCreateCoupon
    ? ({ label: t.newCoupon, kind: 'coupon' } as const)
    : view === 'businesses'
      ? ({ label: t.newBusiness, kind: 'business' } as const)
      : view === 'team'
        ? ({ label: t.newAccount, kind: 'account' } as const)
        : undefined;

  return (
    <>
      <Heading
        {...heading}
        action={
          add && (
            <button
              className="button primary"
              onClick={() => setEditor({ kind: add.kind })}
              disabled={add.kind !== 'business' && !available.some((item) => item.enabled)}
            >
              <Plus size={17} aria-hidden />
              {add.label}
            </button>
          )
        }
      />
      {['overview', 'coupons', 'activity'].includes(view) && (
        <div className="filter-row">
          {scoped && (
            <label className="filter">
              <Building2 size={16} aria-hidden />
              <select
                aria-label={t.business}
                value={business}
                onChange={(event) => {
                  setBusiness(event.target.value);
                  setPage(1);
                }}
              >
                <option value="">{t.allBusinesses}</option>
                {available.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          <label className="filter">
            <Ticket size={16} aria-hidden />
            <select
              aria-label={t.coupons}
              value={mode}
              onChange={(event) => {
                setMode(event.target.value);
                setPage(1);
              }}
            >
              <option value="live">{t.live}</option>
              <option value="test">{t.test}</option>
            </select>
          </label>
        </div>
      )}
      {view !== 'businesses' && (
        <ErrorMessage
          error={businesses.error}
          t={t}
          retry={() => setRevision((value) => value + 1)}
        />
      )}
      {view === 'overview' && (
        <Overview
          query={reportQuery}
          t={t}
          locale={locale}
          revision={revision}
          onHistory={() => {
            setPage(1);
            navigate('activity');
          }}
        />
      )}
      {view === 'coupons' && (
        <CouponTable
          path={`coupons?${query}`}
          user={user}
          t={t}
          locale={locale}
          revision={revision}
          page={page}
          onPage={setPage}
          onEdit={onEdit}
        />
      )}
      {view === 'activity' && (
        <Redemptions
          path={`redemptions?${query}`}
          t={t}
          locale={locale}
          page={page}
          onPage={setPage}
        />
      )}
      {view === 'businesses' && (
        <BusinessesTable
          items={available}
          t={t}
          error={businesses.error}
          loading={businesses.loading}
          onEdit={onEdit}
        />
      )}
      {view === 'team' && (
        <AccountsTable businesses={available} t={t} revision={revision} onEdit={onEdit} />
      )}
      {editor && (
        <EditDialog
          editor={editor}
          businesses={available}
          user={user}
          selection={business}
          t={t}
          onClose={() => setEditor(undefined)}
          onSave={(createdTest) => {
            setEditor(undefined);
            setRevision((value) => value + 1);
            if (createdTest !== undefined) {
              setMode(createdTest ? 'test' : 'live');
              setBusiness('');
              setPage(1);
            }
          }}
        />
      )}
    </>
  );
}

function Workspace({
  user,
  prefs,
  logout,
}: {
  user: User;
  prefs: Preferences;
  logout: () => Promise<void>;
}) {
  const { t } = prefs;
  const [view, setView] = useState<View>(user.role === 'cashier' ? 'terminal' : 'overview');
  const [menu, setMenu] = useState(false);
  const [receiptVisible, setReceiptVisible] = useState(false);
  const [error, setError] = useState<string>();
  const [ending, setEnding] = useState(false);
  const navigate = (target: View) => {
    setView(target);
    setMenu(false);
  };
  async function exit() {
    setEnding(true);
    setError(undefined);
    try {
      await logout();
    } catch (reason) {
      setError(errorCode(reason));
    } finally {
      setEnding(false);
    }
  }
  const items =
    user.role === 'cashier'
      ? [{ id: 'terminal', Icon: ScanLine } as const]
      : navigation.filter((item) => user.role === 'super_admin' || item.id !== 'businesses');
  const initials = user.name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((word) => Array.from(word)[0])
    .join('')
    .toLocaleUpperCase(prefs.locale);
  return (
    <div className={`workspace-shell${receiptVisible ? ' receipt-workspace' : ''}`}>
      {!receiptVisible && (
        <aside id="workspace-nav" className={`sidebar ${menu ? 'open' : ''}`}>
          <div className="sidebar-brand">
            <Brand subtitle={t.product} />
          </div>
          <nav aria-label={t.menu}>
            <p className="nav-label">{t.workspace}</p>
            {items.map(({ id, Icon }) => (
              <button
                type="button"
                key={id}
                aria-current={id === view ? 'page' : undefined}
                onClick={() => navigate(id)}
              >
                <Icon size={19} aria-hidden />
                {t[id]}
                {id === view && <ChevronRight size={15} className="nav-arrow" aria-hidden />}
              </button>
            ))}
          </nav>
          <div className="sidebar-foot">
            <div className="user-block">
              <span className="avatar">{initials}</span>
              <div>
                <strong>{user.name}</strong>
                <small>{t[user.role]}</small>
              </div>
              <button
                className="icon-button"
                aria-label={t.signOut}
                title={t.signOut}
                disabled={ending}
                onClick={exit}
              >
                <LogOut size={17} aria-hidden />
              </button>
            </div>
          </div>
        </aside>
      )}
      <div className="workspace-main">
        {!receiptVisible && (
          <header className="topbar">
            <div className="breadcrumb">
              <button
                className="icon-button mobile-menu"
                aria-label={menu ? t.close : t.menu}
                aria-controls="workspace-nav"
                aria-expanded={menu}
                onClick={() => setMenu(!menu)}
              >
                {menu ? <X size={20} aria-hidden /> : <Menu size={20} aria-hidden />}
              </button>
              <span>{t.workspace}</span>
              <ChevronRight size={14} aria-hidden />
              <strong>{t[view]}</strong>
            </div>
            <div className="top-controls">
              <span className="workspace-pill top-status">
                <span className="online-dot" />
                {t.online}
              </span>
              <PreferencesButtons {...prefs} />
            </div>
          </header>
        )}
        <main className="workspace-content">
          {!receiptVisible && <ErrorMessage t={t} error={error} />}
          {view === 'terminal' ? (
            <Cashier user={user} t={t} locale={prefs.locale} onReceiptChange={setReceiptVisible} />
          ) : (
            <AdminContent user={user} prefs={prefs} view={view} navigate={navigate} />
          )}
        </main>
      </div>
    </div>
  );
}

export function VerifyX() {
  const [locale, setLocale] = useState<Locale>('en');
  const [theme, setTheme] = useState<Theme>('light');
  const [revision, setRevision] = useState(0);
  const [user, setUser] = useState<User | null>();
  const [error, setError] = useState<string>();
  const [sessionEnded, setSessionEnded] = useState(false);

  function updateTheme(value: Theme) {
    document.documentElement.dataset.theme = value;
    setTheme(value);
  }
  function updateLocale(value: Locale) {
    document.documentElement.lang = value;
    setLocale(value);
  }
  useEffect(() => {
    let active = true;
    queueMicrotask(() => {
      if (!active) return;
      try {
        const stored = localStorage.getItem('verifyx-theme');
        updateTheme(
          stored === 'dark' ||
            (!stored && window.matchMedia('(prefers-color-scheme: dark)').matches)
            ? 'dark'
            : 'light',
        );
        updateLocale(localStorage.getItem('verifyx-locale') === 'az' ? 'az' : 'en');
      } catch {
        /* Storage can be disabled in embedded previews. */
      }
    });
    return () => {
      active = false;
    };
  }, []);
  useEffect(() => {
    const controller = new AbortController();
    apiCall<{ user: User }>('auth/session', 'GET', undefined, controller.signal)
      .then((result) => {
        if (!controller.signal.aborted) {
          setUser(result.user);
          setError(undefined);
        }
      })
      .catch((reason) => {
        if (!controller.signal.aborted) {
          const code = errorCode(reason);
          setError(code === 'unauthenticated' ? undefined : code);
          setUser(null);
        }
      });
    return () => controller.abort();
  }, [revision]);
  useEffect(() => {
    const ended = () => {
      setUser(null);
      setSessionEnded(true);
    };
    window.addEventListener('verifyx-session-ended', ended);
    return () => window.removeEventListener('verifyx-session-ended', ended);
  }, []);

  const t = words[locale];
  const prefs = {
    t,
    locale,
    theme,
    onLocale: () => {
      const value = locale === 'en' ? 'az' : 'en';
      updateLocale(value);
      try {
        localStorage.setItem('verifyx-locale', value);
      } catch {}
    },
    onTheme: () => {
      const value = theme === 'light' ? 'dark' : 'light';
      updateTheme(value);
      try {
        localStorage.setItem('verifyx-theme', value);
      } catch {}
    },
  };
  if (user === undefined)
    return (
      <main className="screen-loading">
        <Brand />
        <Loading t={t} />
      </main>
    );
  if (!user)
    return (
      <SignIn
        prefs={prefs}
        serviceError={error}
        sessionEnded={sessionEnded}
        onRetry={() => setRevision((value) => value + 1)}
        login={(next) => {
          setUser(next);
          setError(undefined);
          setSessionEnded(false);
        }}
      />
    );
  return (
    <Workspace
      user={user}
      prefs={prefs}
      logout={async () => {
        await apiCall('auth/logout', 'POST');
        setUser(null);
      }}
    />
  );
}
