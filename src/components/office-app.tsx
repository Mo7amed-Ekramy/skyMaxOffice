'use client';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Coffee, ClipboardList, Sparkles, LayoutDashboard, Settings2, UserRound, LogOut, Globe2, ArrowRight, Plus, Minus, Trash2, MapPin, Check, Clock3, Volume2, VolumeX, BellRing, Send, ChevronRight, ArrowRightLeft, AlertCircle, Leaf, CheckCircle2 } from 'lucide-react';
import type { ReactNode } from 'react';
import type { Snapshot, User, Role, Job, MenuItem, Item, Locale } from '@/lib/types';
import { ACTIVE, CLEANING_TYPES, handlesRequests } from '@/lib/types';
import { translator } from '@/lib/copy';
import { nextServiceOpening, officeTimeToDate } from '@/lib/service-hours';
import { CompanyBrand, DrinkArt, Empty, MenuPicture, Modal } from './ui';
import Admin, { TeamManagement } from './admin';
import { REVIEW_MODE, snapshotResponse, actionResponse, createRequestId, asciiDigits } from '@/lib/client';
import PhoneAlerts from './phone-alerts';
import ReviewBanner from './review-banner';
import ThemeToggle from './theme-toggle';

export type View = 'menu' | 'requests' | 'cleaning' | 'staff' | 'admin' | 'profile';
export type AppProps = { data: Snapshot; locale: Locale; t: (key: string) => string; run: (input: Record<string, unknown>, message?: string, onError?: (message: string) => void) => Promise<Record<string, unknown> | null>; busy: boolean; online: boolean; navigate: (view: View) => void; toast: (message: string, error?: boolean) => void };
const localName = (value: { nameEn: string; nameAr: string }, locale: Locale) => locale === 'ar' ? value.nameAr || value.nameEn : value.nameEn || value.nameAr;
export const dateLabel = (date: string, locale: Locale, timeZone?: string) => new Intl.DateTimeFormat(locale === 'ar' ? 'ar-u-nu-latn' : 'en-GB', { dateStyle: 'medium', timeStyle: 'short', timeZone }).format(new Date(date));
const roleLabels: Record<Role, string> = { EMPLOYEE: 'employee', RUNNER: 'runner', BUFFET: 'buffetStaff', CLEANER: 'cleanerStaff', ADMIN: 'administrator' };
export const roleLabel = (user: Pick<User, 'role'>, t: AppProps['t']) => t(roleLabels[user.role]);
const homeFor = (user: User): View => user.role === 'ADMIN' ? 'admin' : user.role === 'EMPLOYEE' ? 'menu' : 'staff';
export function OfficeApp() {
  return <><ReviewBanner /><WorkspaceApp /></>;
}
function WorkspaceApp() {
  const [data, setData] = useState<Snapshot | null>(null); const [locale, setLocale] = useState<Locale>('en'); const [view, setView] = useState<View>('menu');
  const [busy, setBusy] = useState(false); const [online, setOnline] = useState(true); const [connection, setConnection] = useState('live'); const [notification, setNotification] = useState<{ message: string; error: boolean } | null>(null);
  const refreshId = useRef(0);
  const t = useMemo(() => translator(locale), [locale]);
  const toast = useCallback((message: string, error = false) => setNotification({ message, error }), []);
  const navigate = useCallback((next: View) => { setView(next); window.history.pushState({}, '', `/?view=${next}`); window.scrollTo({ top: 0, behavior: 'instant' }); }, []);
  const refresh = useCallback(async () => {
    const id = ++refreshId.current;
    try {
      const response = await snapshotResponse();
      if (!response.ok) throw new Error();
      const snapshot = await response.json() as Snapshot;
      if (id === refreshId.current) { setData(snapshot); setOnline(true); }
      return snapshot;
    } catch {
      if (id === refreshId.current) { setOnline(false); setConnection('offline'); }
      return null;
    }
  }, []);
  useEffect(() => {
    try { if (localStorage.getItem('office-locale') === 'ar') setLocale('ar'); } catch {}
    const restore = () => { const value = new URLSearchParams(window.location.search).get('view'); if (['menu', 'requests', 'cleaning', 'staff', 'admin', 'profile'].includes(value ?? '')) setView(value as View); };
    restore(); void refresh(); window.addEventListener('popstate', restore); return () => window.removeEventListener('popstate', restore);
  }, [refresh]);
  useEffect(() => { document.documentElement.lang = locale; document.documentElement.dir = locale === 'ar' ? 'rtl' : 'ltr'; try { localStorage.setItem('office-locale', locale); } catch {} }, [locale]);
  useEffect(() => { if (!notification) return; const timer = setTimeout(() => setNotification(null), notification.error ? 6000 : 4000); return () => clearTimeout(timer); }, [notification]);
  useEffect(() => {
    if (REVIEW_MODE) {
      setConnection('review');
      const update = () => void refresh();
      const storage = (event: StorageEvent) => { if (event.key === 'skymax-review-v1') void refresh(); };
      window.addEventListener('office-review-change', update); window.addEventListener('storage', storage);
      const timer = setInterval(update, 10_000);
      return () => { clearInterval(timer); window.removeEventListener('office-review-change', update); window.removeEventListener('storage', storage); };
    }
    if (!data?.user || data.user.mustChangePin) return;
    const stream = new EventSource('/api/events'); stream.onopen = () => setConnection('live'); stream.onmessage = () => void refresh(); stream.onerror = () => { setConnection('reconnecting'); void refresh(); };
    const timer = setInterval(() => void refresh(), 10_000);
    return () => { stream.close(); clearInterval(timer); };
  }, [data?.user?.id, data?.user?.mustChangePin, refresh]);
  useEffect(() => {
    if (REVIEW_MODE) return;
    const offline = () => { setOnline(false); setConnection('offline'); };
    const back = () => void refresh();
    window.addEventListener('offline', offline);
    window.addEventListener('online', back);
    return () => { window.removeEventListener('offline', offline); window.removeEventListener('online', back); };
  }, [refresh]);
  const run: AppProps['run'] = async (input, message, onError) => {
    const showError = onError ?? ((error: string) => toast(error, true));
    if (!online && !(await refresh())) { showError(t('networkError')); return null; }
    setBusy(true);
    try {
      const response = await actionResponse(input);
      const result = await response.json() as Record<string, unknown>;
      if (!response.ok) {
        const code = result.code === 'SERVICE_CLOSED' && data?.settings.officeRoster ? 'OFFICE_CLOSED' : result.code;
        const key = `error_${code}`;
        throw new Error(t(key) === key ? String(result.error) : t(key));
      }
      await refresh(); if (message) toast(message); return result;
    } catch (error) { showError(error instanceof Error ? error.message : t('networkError')); await refresh(); return null; }
    finally { setBusy(false); }
  };
  const languageButton = <button className="language-button" onClick={() => setLocale(locale === 'en' ? 'ar' : 'en')}><Globe2 size={16} /><span>{t('language')}</span></button>;
  const themeButton = <ThemeToggle label={t('darkMode')} />;
  const notice = notification && <div className={`toast ${notification.error ? 'toast-error' : ''}`} role={notification.error ? 'alert' : 'status'}>{notification.error ? <AlertCircle size={18} /> : <CheckCircle2 size={18} />}{notification.message}</div>;
  if (!data) return <main className="loading-page"><div className="loading-brand"><img src="/brand/skymax-mark.png" width={30} height={48} alt="SkyMax Holidays" /></div><p>{t(online ? 'loading' : 'networkError')}</p>{!online && <button className="button" onClick={() => void refresh()}>{t('retry')}</button>}</main>;
  if (!data.user) return <><Login data={data} t={t} run={run} busy={busy} onSignedIn={user => navigate(user.mustChangePin ? 'profile' : homeFor(user))} preferences={<>{themeButton}{languageButton}</>} />{notice}</>;
  const user = data.user; const area = data.areas.find(item => item.id === user.areaId);
  const roster = data.settings.officeRoster;
  const navigation: { key: View; icon: typeof Coffee; label?: string }[] = [];
  if (user.role === 'ADMIN') navigation.push({ key: 'admin', icon: Settings2 });
  else if (roster && user.isTeamLead) {
    if (user.role === 'BUFFET') navigation.push({ key: 'admin', icon: Coffee, label: 'manageMenu' });
    if (user.role === 'CLEANER') navigation.push({ key: 'admin', icon: Sparkles, label: 'cleaningAssignments' });
  }
  if (handlesRequests(user.role, 'MENU', roster) || handlesRequests(user.role, 'CLEANING', roster)) navigation.push({ key: 'staff', icon: LayoutDashboard });
  if (!roster || user.role === 'EMPLOYEE') navigation.push({ key: 'menu', icon: Coffee }, { key: 'requests', icon: ClipboardList }, { key: 'cleaning', icon: Sparkles });
  const current = user.mustChangePin ? 'profile' : view === 'profile' || navigation.some(item => item.key === view) ? view : homeFor(user);
  const props: AppProps = { data, locale, t, run, busy, online, navigate, toast };
  const choose = (key: View) => { if (!user.mustChangePin) navigate(key); };
  const modeLabel = user.role === 'ADMIN' ? 'employeeMode' : 'adminMode';
  const modeSwitch = roster && user.canAdmin && !user.mustChangePin && <button type="button" className="nav-item mode-switch" disabled={busy || !online} onClick={async () => {
    const result = await run({ action: 'setAdminMode', enabled: user.role !== 'ADMIN' });
    if (result?.user) navigate(homeFor(result.user as User));
  }}><ArrowRightLeft size={20} /><span>{t(modeLabel)}</span></button>;
  const navButtons = navigation.map(({ key, icon: Icon, label }) => <button key={key} className={`nav-item ${current === key ? 'nav-active' : ''}`} aria-current={current === key ? 'page' : undefined} onClick={() => choose(key)} disabled={user.mustChangePin}><Icon size={20} /><span>{t(label ?? key)}</span>{key === 'staff' && data.jobs.some(job => job.status === 'REQUESTED') && <span className="nav-dot" />}</button>);
  return <div className="app-shell">
    <aside className="sidebar"><a className="brand" href="/" onClick={event => { event.preventDefault(); choose(homeFor(user)); }}><CompanyBrand caption={t('officeServices')} /></a><nav className="desktop-nav" aria-label={t('menu')}>{navButtons}{modeSwitch}</nav><div className="sidebar-bottom"><div className="sidebar-note"><Leaf size={22} /><p>{t('tagline')}</p></div><button className={`nav-item ${current === 'profile' ? 'nav-active' : ''}`} onClick={() => navigate('profile')}><UserRound size={20} /><span>{t('profile')}</span></button><button className="nav-item" onClick={() => void run({ action: 'logout' })} disabled={busy}><LogOut size={20} /><span>{t('logout')}</span></button><small className="version">{t(roster ? 'officeServices' : 'version')}</small></div></aside>
    <div className="workspace"><header className="topbar"><div className="location"><img className="mobile-company-mark" src="/brand/skymax-mark.png" width={25} height={40} alt="SkyMax Holidays" /><MapPin size={17} /><span>{t(roster ? 'department' : 'deliveryTo')} <strong>{area ? localName(area, locale) : '—'}</strong></span></div><div className="topbar-end"><span className={`live-indicator ${!online ? 'is-offline' : ''}`}><i />{t(online ? connection : 'offline')}</span>{themeButton}{languageButton}<button className="avatar" onClick={() => navigate('profile')} aria-label={t('profile')}>{user.name.slice(0, 1)}</button></div></header>{!online && <div className="offline-banner" role="alert">{t('offlineBanner')} <button className="text-button" onClick={() => void refresh()}>{t('retry')}</button></div>}<main className="main-content" id="main-content">
      {current === 'menu' && <Menu {...props} />}{current === 'requests' && <Requests {...props} />}{current === 'cleaning' && <Cleaning {...props} />}{current === 'staff' && <Staff {...props} />}{current === 'admin' && (user.role === 'ADMIN' ? <Admin {...props} /> : <TeamManagement {...props} />)}{current === 'profile' && <Profile {...props} languageButton={languageButton} />}
    </main><nav className="mobile-nav" aria-label={t('menu')}>{navButtons}{modeSwitch}<button className={`nav-item ${current === 'profile' ? 'nav-active' : ''}`} onClick={() => navigate('profile')}><UserRound size={20} /><span>{t('profile')}</span></button></nav></div>{notice}
  </div>;
}
export default OfficeApp;

function Login({ data, t, run, busy, onSignedIn, preferences }: { data: Snapshot; t: AppProps['t']; run: AppProps['run']; busy: boolean; onSignedIn: (user: User) => void; preferences: ReactNode }) {
  const [userId, setUserId] = useState(''); const [pin, setPin] = useState(''); const [search, setSearch] = useState('');
  const roster = data.settings.officeRoster;
  const pick = (id: string) => { setUserId(id); setPin('246810'); };
  return <main className="login-page">
    <section className="login-story">
      <div className="brand"><CompanyBrand caption={t('officeServices')} /></div>
      <div className="login-intro"><span className="eyebrow">{t('tagline')}</span><h1>{t('welcome')}</h1><p>{t('welcomeCopy')}</p><div className="login-art"><img className="login-photo" src="/login-hero.jpg" alt="" /></div></div>
      {!roster && <small>{t('localPreview')}</small>}
    </section>
    <section className="login-form-side">
      <div className="login-preferences">{preferences}</div>
      <form className="login-form" onSubmit={async event => {
        event.preventDefault();
        const result = await run({ action: 'login', userId, pin });
        if (result?.user) onSignedIn(result.user as User);
      }}>
        <span className="eyebrow">{t('brand')}</span><h2>{t('signIn')}</h2><p className="muted">{t(roster ? 'officePinHint' : 'pinHint')}</p>
        {roster
          ? <label className="field"><span>{t('employeeCode')}</span><input autoComplete="username" inputMode="numeric" pattern="[0-9]+" dir="ltr" required maxLength={20} value={userId} onChange={event => setUserId(asciiDigits(event.target.value))} /></label>
          : <label className="field"><span>{t('chooseName')}</span><input type="search" value={search} onChange={event => setSearch(event.target.value)} placeholder={t('selectName')} aria-label={t('chooseName')} /><select aria-label={t('selectName')} required value={userId} onChange={event => setUserId(event.target.value)}><option value="">{t('selectName')}</option>{data.users.filter(user => user.active && user.name.toLocaleLowerCase().includes(search.toLocaleLowerCase())).map(user => <option key={user.id} value={user.id}>{user.name} · {roleLabel(user, t)}</option>)}</select></label>}
        <label className="field"><span>{t('pin')}</span><input type="password" inputMode="numeric" autoComplete="current-password" pattern="[0-9]{4,6}" maxLength={6} minLength={4} required value={pin} onChange={event => setPin(asciiDigits(event.target.value))} dir="ltr" /></label>
        <button className="button button-wide" disabled={!userId || busy}>{busy ? t('working') : t('signIn')}<ArrowRight size={18} className="directional" /></button>
        {/* The demo quick-login panel (shared sample PIN) is shown only in the
            browser-only review mode, where every account is fake seed data.
            On a real server the seeded demo PINs are random, so the panel and
            its hard-coded PIN must never appear there. */}
        {!roster && REVIEW_MODE && <div className="demo-panel"><p>{t('demoHint')} <strong dir="ltr">246810</strong></p><div className="demo-buttons"><button type="button" onClick={() => pick('ahmed')}>{t('demoEmployee')}</button><button type="button" onClick={() => pick('sara')}>{t('demoStaff')}</button><button type="button" onClick={() => pick('admin')}>{t('demoAdmin')}</button></div></div>}
      </form>
    </section>
  </main>;
}

function PageHeading({ title, subtitle, children }: { title: string; subtitle: string; children?: ReactNode }) { return <div className="page-heading"><div><h1>{title}</h1><p>{subtitle}</p></div>{children}</div>; }

function ServiceClosedNotice({ data, locale, t }: Pick<AppProps, 'data' | 'locale' | 't'>) {
  const { settings } = data;
  const opening = nextServiceOpening(settings);
  const time = opening && new Intl.DateTimeFormat(locale === 'ar' ? 'ar-EG' : 'en-GB', {
    timeZone: settings.timezone,
    weekday: 'long',
    hour: 'numeric',
    minute: '2-digit',
  }).format(opening);
  const message = settings.officeRoster
    ? time ? t('nextOpening').replace('{time}', time) : t(settings.serviceMode === 'CLOSED' ? 'officeClosedManual' : 'officeClosedCopy')
    : t('closedCopy') + (time ? ' ' + t('nextOpening').replace('{time}', time) : '');
  return <p className="notice-banner">{message}</p>;
}
function Menu(props: AppProps) {
  const { data, locale, t, run, busy, online, navigate, toast } = props;
  const [category, setCategory] = useState('ALL'); const [selected, setSelected] = useState<{ item: MenuItem; opener: HTMLButtonElement } | null>(null); const [items, setItems] = useState<Item[]>([]); const [customText, setCustomText] = useState(''); const [note, setNote] = useState('');
  const otherHeading = useRef<HTMLHeadingElement>(null);
  const orderHeading = useRef<HTMLHeadingElement>(null);
  const orderPanel = useRef<HTMLElement>(null);
  const [orderVisible, setOrderVisible] = useState(false);
  useEffect(() => {
    const panel = orderPanel.current;
    if (!panel) return;
    const observer = new IntersectionObserver(([entry]) => setOrderVisible(entry.isIntersecting), {
      rootMargin: '0px 0px -88px 0px',
    });
    observer.observe(panel);
    return () => observer.disconnect();
  }, []);

  function reveal(heading: HTMLHeadingElement | null, target: HTMLElement | null = heading) {
    heading?.focus({ preventScroll: true });
    target?.scrollIntoView({ block: 'start' });
  }
  const requestId = useRef<string | null>(null);
  useEffect(() => { requestId.current = null; }, [items, customText, note]);
  useEffect(() => { try { const previous = sessionStorage.getItem('office-repeat'); if (previous) { const job = JSON.parse(previous) as Job; setItems(job.items); setCustomText(job.customText); setNote(job.note); sessionStorage.removeItem('office-repeat'); } } catch {} }, []);
  const add = (item: Item) => { const index = items.findIndex(other => other.menuId === item.menuId && JSON.stringify(other.options) === JSON.stringify(item.options)); if (index >= 0 && items[index].quantity + item.quantity > 20) { toast(t('quantityLimit'), true); return; } setItems(index < 0 ? [...items, item] : items.map((other, i) => i === index ? { ...other, quantity: other.quantity + item.quantity } : other)); setSelected(null); };
  const total = items.reduce((sum, item) => sum + item.quantity, 0) + (customText.trim() ? 1 : 0);
  const menuItems = data.menu.filter(item => category === 'ALL' || item.category === category);
  const menuById = new Map(data.menu.map(item => [item.id, item]));
  function draftItemIssue(id: string) {
    const item = menuById.get(id);
    if (!item) return 'removedFromMenu';
    return item.available ? null : 'unavailable';
  }
  const cart = items.map(item => ({ item, issue: draftItemIssue(item.menuId) }));
  const needsReview = cart.some(({ issue }) => issue !== null);
  const hour = Number(new Intl.DateTimeFormat('en-GB', { timeZone: data.settings.timezone, hour: 'numeric', hourCycle: 'h23' }).format(new Date()));
  const activeCount = data.jobs.filter(job => job.userId === data.user?.id && ACTIVE.includes(job.status)).length;
  const lastOrder = data.jobs.find(job => job.kind === 'MENU' && job.userId === data.user?.id && ['DELIVERED', 'PARTIAL'].includes(job.status));
  return <><div className="greeting"><span>{t(hour < 12 ? 'goodMorning' : hour < 18 ? 'goodAfternoon' : 'goodEvening')}, {data.user?.name.split(' ')[0]} <span className="greeting-dot">✦</span></span><span className={`service-pill ${data.serviceOpen ? 'open' : 'closed'}`}><i />{t(data.serviceOpen ? 'serviceOpen' : 'serviceClosed')}</span></div><PageHeading title={t('menuTitle')} subtitle={t('menuSubtitle')} />{!data.serviceOpen && <ServiceClosedNotice data={data} locale={locale} t={t} />}{activeCount > 0 && <button className="active-banner" onClick={() => navigate('requests')}><span><Clock3 size={18} />{t('active')} <strong>{activeCount}</strong></span><span>{t('trackRequests')}<ChevronRight size={18} className="directional" /></span></button>}
    <div className="menu-layout"><section className="menu-section">{lastOrder && <button className="repeat-card" onClick={() => { setItems(lastOrder.items); setCustomText(lastOrder.customText); setNote(lastOrder.note); toast(t('repeatLoaded')); }}><span className="repeat-icon"><Coffee size={21} /></span><span><strong>{t('repeat')}</strong><small>{lastOrder.items.map(item => `${item.quantity} × ${localName(item, locale)}`).join(' · ') || lastOrder.customText}</small></span><ArrowRight size={20} className="directional" /></button>}<div className="menu-controls"><div className="category-tabs" role="group" aria-label={t('category')}>{[['ALL', 'allDrinks'], ['HOT', 'hotDrinks'], ['COLD', 'coldDrinks']].map(([value, label]) => <button key={value} className={category === value ? 'selected' : ''} aria-pressed={category === value} onClick={() => setCategory(value)}>{t(label)}</button>)}</div>
      <button type="button" className="secondary-button other-shortcut" onClick={() => reveal(otherHeading.current)}>
        <ClipboardList size={15} />{t('other')}
      </button>
      </div><div className="drink-grid">{menuItems.map(item => <button key={item.id} className={`menu-card ${!item.available ? 'menu-unavailable' : ''}`} disabled={!item.available} onClick={event => setSelected({ item, opener: event.currentTarget })} aria-label={`${t('add')} ${localName(item, locale)}`}><div className="drink-picture"><MenuPicture id={item.id} kind={item.icon} /></div><div className="drink-content"><h3>{localName(item, locale)}</h3><span className="drink-bottom"><span>{t(item.category === 'HOT' ? 'hotDrinks' : 'coldDrinks')}</span>{item.available ? <span className="add-circle"><Plus size={19} /></span> : <span>{t('unavailable')}</span>}</span></div></button>)}</div>{!menuItems.length && <Empty title={t(data.menu.length ? 'noCategoryItems' : 'noMenu')} />}<div className="other-panel"><div className="other-heading"><span className="other-icon"><ClipboardList size={21} /></span><div><h2 ref={otherHeading} tabIndex={-1}>{t('other')}</h2><p>{t('otherHint')}</p></div><span className="priority-chip">{t('highPriority')}</span></div><label className="field"><span className="sr-only">{t('other')}</span><textarea value={customText} onChange={event => setCustomText(event.target.value)} maxLength={200} rows={3} placeholder={t('otherPlaceholder')} data-testid="other-input" /></label><div className="field-footer"><p>{t('otherHelp')}</p><span>{customText.length}/200</span></div></div></section>
    <aside className="order-panel" id="order-panel" ref={orderPanel}>
      <div className="order-heading"><h2 ref={orderHeading} tabIndex={-1}>{t('yourOrder')}</h2><span className="count-pill">{total}</span></div>
      {!total ? <div className="cart-empty">
        <Coffee size={34} strokeWidth={1.3} /><p>{t('orderEmpty')}</p><small>{t('orderEmptyHint')}</small>
      </div> : <div className="cart-items">
        {cart.map(({ item, issue }, index) => <div className="cart-item" key={`${item.menuId}-${index}`}>
          <span className="item-quantity">{item.quantity}×</span>
          <div>
            <strong>{localName(item, locale)}</strong>
            <small>{Object.entries(item.options).map(([key, value]) => `${t(key)}: ${t(value)}`).join(' · ')}</small>
            {issue && <small className="cart-item-issue">{t(issue)}</small>}
          </div>
          <button className="icon-button" aria-label={`${t('remove')} ${localName(item, locale)}`} onClick={() => setItems(items.filter((_, i) => i !== index))}><Trash2 size={16} /></button>
        </div>)}
        {customText.trim() && <div className="cart-custom"><strong>{t('other')}</strong><p dir="auto">{customText}</p></div>}
      </div>}
      <label className="field order-notes"><span>{t('notes')}</span><textarea rows={4} maxLength={300} placeholder={t('notesPlaceholder')} value={note} onChange={event => setNote(event.target.value)} data-testid="order-note" /></label>
      <div className="order-location"><MapPin size={17} /><span>{t('deliveryTo')}<strong>{localName(data.areas.find(area => area.id === data.user?.areaId) ?? { nameEn: '—', nameAr: '—' }, locale)}</strong></span></div>
      {needsReview && <p className="notice-banner cart-availability" role="status">{t('reviewDraftItems')}</p>}
      <button className="button button-wide" disabled={!total || needsReview || busy || !online || !data.serviceOpen} onClick={async () => {
        requestId.current ??= createRequestId();
        const result = await run({ action: 'placeOrder', clientId: requestId.current, items, customText, note }, t('orderSent'));
        if (result) {
          requestId.current = null;
          setItems([]);
          setCustomText('');
          setNote('');
          navigate('requests');
        }
      }}>{busy ? t('working') : t('sendOrder')}<Send size={17} className="directional" /></button>
      {total > 0 && <button className="text-button cart-clear" onClick={() => { setItems([]); setCustomText(''); setNote(''); }}>{t('clear')}</button>}
      <p className="order-footer"><Check size={13} />{t('highPriority')}</p>
    </aside></div>
    {total > 0 && !orderVisible && <button type="button" className="mobile-review button" onClick={() => reveal(orderHeading.current, orderPanel.current)}>
      {t('reviewOrder')}<span>{total}</span>
    </button>}
    {selected && <DrinkDialog item={selected.item} opener={selected.opener} issue={draftItemIssue(selected.item.id)} locale={locale} t={t} onAdd={add} onClose={() => setSelected(null)} />}
  </>;
}

function DrinkDialog({ item, locale, t, onAdd, onClose, opener, issue }: { item: MenuItem; opener: HTMLButtonElement; issue: string | null; locale: Locale; t: AppProps['t']; onAdd: (item: Item) => void; onClose: () => void }) {
  const [quantity, setQuantity] = useState(1); const [options, setOptions] = useState<Record<string, string>>(() => Object.fromEntries(Object.entries(item.options).map(([key, values]) => [key, values.includes('mazboot') ? 'mazboot' : values.includes('normal') ? 'normal' : values[0]])));
  return <Modal title={localName(item, locale)} closeLabel={t('close')} onClose={onClose} opener={opener}><div className="dialog-drink-art"><MenuPicture id={item.id} kind={item.icon} /></div><form onSubmit={event => { event.preventDefault(); if (issue) return; onAdd({ menuId: item.id, nameEn: item.nameEn, nameAr: item.nameAr, quantity, options }); }}>{Object.entries(item.options).map(([key, values]) => <fieldset className="option-group" key={key}><legend>{t(key)}</legend><div className="option-chips">{values.map(value => <label className={options[key] === value ? 'selected' : ''} key={value}><input className="sr-only" type="radio" name={key} value={value} checked={options[key] === value} onChange={() => setOptions({ ...options, [key]: value })} />{t(value)}</label>)}</div></fieldset>)}<div className="quantity-row"><strong>{t('quantity')}</strong><div className="quantity-control"><button type="button" aria-label={t('decrease')} disabled={quantity === 1} onClick={() => setQuantity(quantity - 1)}><Minus size={17} /></button><span>{quantity}</span><button type="button" aria-label={t('increase')} disabled={quantity === 20} onClick={() => setQuantity(quantity + 1)}><Plus size={17} /></button></div></div>{issue && <p className="form-error" role="status">{t(issue)}</p>}<button className="button button-wide" type="submit" disabled={issue !== null}>{t('addToOrder')}<Plus size={18} /></button></form></Modal>;
}

export function JobCard({ job, locale, t, children, primaryAction, timeline = false, timezone }: { job: Job; locale: Locale; t: AppProps['t']; children?: ReactNode; primaryAction?: ReactNode; timeline?: boolean; timezone?: string }) {
  const steps = job.kind === 'MENU' ? ['REQUESTED', 'ACCEPTED', 'ON_THE_WAY', 'DELIVERED'] : ['REQUESTED', 'ACCEPTED', 'IN_PROGRESS', 'DONE']; const step = steps.indexOf(job.status);
  const age = Math.max(0, Math.floor((Date.now() - Date.parse(job.createdAt)) / 60_000));
  return <article className={`job-card job-${job.kind.toLowerCase()}`} data-testid={`job-${job.id}`}><div className="job-topline"><span className="job-number">#{String(job.number).padStart(3, '0')} <span>· {t(job.kind === 'MENU' ? 'menuRequest' : 'cleaningRequest')}</span></span><span className={`status status-${job.status.toLowerCase()}`}>{t(job.status)}</span></div><div className="job-location"><MapPin size={18} /><strong>{locale === 'ar' ? job.areaNameAr : job.areaNameEn}</strong>{job.floor !== null && <span>{t('floor')} {job.floor}</span>}</div><div className="job-meta"><span dir="auto">{job.userName}</span><span>·</span><span className={age >= 5 && job.status === 'REQUESTED' ? 'age-late' : ''}>{age < 1 ? t('justNow') : `${age} ${t('minutesAgo')}`}</span><span className={`priority-chip ${job.kind === 'CLEANING' ? 'normal-priority' : ''}`}>{t(job.kind === 'MENU' ? 'highPriority' : 'normalPriority')}</span></div>
    {primaryAction && <div className="job-primary-action">{primaryAction}</div>}
    <div className="job-items">{job.kind === 'CLEANING' ? <div className="job-cleaning-title"><Sparkles size={19} /><strong>{t(job.cleaningType ?? 'FULL')}</strong></div> : job.items.map((item, index) => <div className="job-item" key={index}><span className="item-quantity">{item.quantity}×</span><div><strong>{localName(item, locale)}</strong><small>{Object.entries(item.options).map(([key, value]) => `${t(key)}: ${t(value)}`).join(' · ')}</small></div></div>)}{job.customText && <div className="job-other"><strong>{t('other')}</strong><p dir="auto">{job.customText}</p></div>}{job.note && <div className="job-note"><strong>{t(job.kind === 'MENU' ? 'notes' : 'cleaningNote')}</strong><p dir="auto">{job.note}</p></div>}{job.preferredAt && <p className="preferred-time"><Clock3 size={15} />{t('preferred')}: {dateLabel(job.preferredAt, locale, timezone)}</p>}</div>{timeline && step >= 0 && <ol className="timeline" aria-label={t('nextStep')}>{steps.map((status, index) => <li key={status} className={index <= step ? 'step-reached' : ''}><i>{index < step ? <Check size={11} /> : <span />}</i><span>{t(status)}</span></li>)}</ol>}{job.reason && <div className="outcome-note"><AlertCircle size={16} /><p dir="auto">{job.reason}</p></div>}{job.handoverNote && <div className="handover-note"><ArrowRightLeft size={15} /><span>{t('handoverReceived')}: {job.handoverNote}</span></div>}<div className="job-bottom"><span>{job.runnerName ? `${t('claimedBy')} ${job.runnerName}` : t('waitingForStaff')}</span><time dateTime={job.createdAt}>{dateLabel(job.createdAt, locale, timezone)}</time></div>{children && <div className="job-actions">{children}</div>}</article>;
}
function Requests(props: AppProps) {
  const { data, locale, t, run, busy, online, navigate, toast } = props; const [filter, setFilter] = useState('active'); const jobs = data.jobs.filter(job => job.userId === data.user?.id).filter(job => filter === 'all' || (filter === 'active' ? ACTIVE.includes(job.status) : !ACTIVE.includes(job.status)));
  return <><PageHeading title={t('trackRequests')} subtitle={t('requestsSubtitle')} /><div className="view-tabs">{['active', 'history', 'all'].map(key => <button key={key} className={filter === key ? 'selected' : ''} aria-pressed={filter === key} onClick={() => setFilter(key)}>{t(key)}{key === 'active' && <span>{data.jobs.filter(job => job.userId === data.user?.id && ACTIVE.includes(job.status)).length}</span>}</button>)}</div><div className="request-list">{jobs.map(job => <JobCard key={job.id} job={job} locale={locale} t={t} timeline timezone={data.settings.timezone}>{job.status === 'REQUESTED' && <button className="text-button danger-text" disabled={busy || !online} onClick={() => { if (window.confirm(t('confirmCancel'))) void run({ action: 'cancel', id: job.id }, t('saved')); }}>{t('cancel')}</button>}{job.kind === 'MENU' && !ACTIVE.includes(job.status) && <button className="secondary-button" onClick={() => { sessionStorage.setItem('office-repeat', JSON.stringify(job)); navigate('menu'); toast(t('repeatLoaded')); }}><Coffee size={16} />{t('repeat')}</button>}</JobCard>)}</div>{!jobs.length && <Empty done={filter === 'active'} title={t(filter === 'active' ? 'noActive' : filter === 'history' ? 'noHistory' : 'noRequests')} text={t('noRequestsHint')} />}</>;
}
function Cleaning(props: AppProps) {
  const { data, locale, t, run, busy, online } = props; const [error, setError] = useState(''); const [form, setForm] = useState(false); const [type, setType] = useState('FULL'); const [note, setNote] = useState(''); const [preferred, setPreferred] = useState(''); const requestId = useRef<string | null>(null);
  useEffect(() => { requestId.current = null; }, [type, note, preferred]);
  const cleaningOpen = !data.settings.officeRoster || data.serviceOpen;
  const area = data.areas.find(item => item.id === data.user?.areaId); const active = data.jobs.find(job => job.kind === 'CLEANING' && job.areaId === area?.id && ACTIVE.includes(job.status)); const logs = data.cleaningLogs.filter(log => log.areaId === area?.id);
  const full = data.lastFullClean;
  return <><PageHeading title={t('cleaningTitle')} subtitle={t('cleaningSubtitle')} /><div className="cleaning-layout"><section><div className="clean-area-card"><span className="clean-area-icon"><Sparkles size={32} strokeWidth={1.4} /></span><div><span className="eyebrow">{t('area')}</span><h2>{area ? localName(area, locale) : '—'}</h2>{area?.floor != null && <p>{t('floor')} {area.floor}</p>}</div><div className="full-clean-summary"><span>{t('lastFullClean')}</span><strong>{full ? dateLabel(full.cleanedAt, locale, data.settings.timezone) : t('neverFullClean')}</strong>{full && <small>{t('by')} {full.runnerName}</small>}</div></div>{!cleaningOpen && <ServiceClosedNotice data={data} locale={locale} t={t} />}{active ? <><p className="muted cleaning-active-copy">{t('cleaningActive')}</p><JobCard job={active} t={t} locale={locale} timeline timezone={data.settings.timezone}>{active.status === 'REQUESTED' && active.userId === data.user?.id && <button className="text-button danger-text" disabled={busy || !online} onClick={() => { if (window.confirm(t('confirmCancel'))) void run({ action: 'cancel', id: active.id }, t('saved')); }}>{t('cancel')}</button>}</JobCard></> : <button className="button cleaning-request-button" disabled={!online || busy || !cleaningOpen} onClick={() => { setError(''); setForm(true); }}><Plus size={18} />{t('requestCleaning')}</button>}</section><section className="clean-history"><h2>{t('cleaningHistory')}</h2>{!logs.length ? <Empty title={t('noCleaningHistory')} /> : logs.slice(0, 8).map(log => <div className="clean-history-row" key={log.id}><span><Check size={17} /></span><div><strong>{t(log.type)}</strong><small>{dateLabel(log.cleanedAt, locale, data.settings.timezone)} · {log.runnerName}</small></div></div>)}</section></div>{form && <Modal title={t('requestCleaning')} closeLabel={t('close')} onClose={() => setForm(false)}><form onSubmit={async event => { event.preventDefault(); setError(''); const time = preferred && (data.settings.officeRoster ? officeTimeToDate(preferred, data.settings.timezone) : new Date(preferred)); if (preferred && (!time || !Number.isFinite(time.getTime()))) { setError(t('error_PREFERRED_TIME_CLOSED')); return; } requestId.current ??= createRequestId(); const result = await run({ action: 'requestCleaning', clientId: requestId.current, cleaningType: type, note, preferredAt: time ? time.toISOString() : '' }, t('cleaningSent'), setError); if (result) { requestId.current = null; setForm(false); setNote(''); setPreferred(''); } }}><fieldset className="option-group"><legend>{t('type')}</legend><div className="option-chips">{CLEANING_TYPES.map(value => <label key={value} className={type === value ? 'selected' : ''}><input className="sr-only" type="radio" name="cleaning-type" checked={type === value} onChange={() => setType(value)} />{t(value)}</label>)}</div></fieldset><label className="field"><span>{t('cleaningNote')}</span><textarea maxLength={300} rows={4} value={note} onChange={event => setNote(event.target.value)} placeholder={t('cleaningPlaceholder')} /></label><label className="field"><span>{t('preferredTime')}</span><input type="datetime-local" value={preferred} onChange={event => setPreferred(event.target.value)} /><small>{t(data.settings.officeRoster ? 'preferredOfficeHint' : 'preferredHint')}{data.settings.officeRoster && <> ? {data.settings.timezone}</>}</small></label>{error && <p className="form-error" role="alert">{error}</p>}<button className="button button-wide" disabled={busy || !online || !cleaningOpen}>{t('requestCleaning')}<Send size={17} /></button></form></Modal>}</>;
}

function Staff(props: AppProps) {
  const { data, locale, t, run, busy, online } = props; const [tab, setTab] = useState(() => typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('tab') === 'myJobs' ? 'myJobs' : 'waiting'); const [kind, setKind] = useState('ALL'); const [sound, setSound] = useState(true); const shift = data.serviceOpen; const [issue, setIssue] = useState<Job | null>(null); const [handover, setHandover] = useState<Job | null>(null);
  const audio = useRef<AudioContext | null>(null); const wake = useRef<WakeLockSentinel | null>(null);
  const current = data.jobs.find(job => job.runnerId === data.user?.id && ACTIVE.includes(job.status) && job.status !== 'REQUESTED');
  const waiting = data.jobs.filter(job => job.status === 'REQUESTED' || job.handoverTo === data.user?.id).sort((a, b) => (a.kind === 'MENU' ? 0 : 1) - (b.kind === 'MENU' ? 0 : 1) || Date.parse(a.createdAt) - Date.parse(b.createdAt));
  const mine = data.jobs.filter(job => job.runnerId === data.user?.id && ACTIVE.includes(job.status));
  const completed = data.jobs.filter(job => !ACTIVE.includes(job.status)); const hasMenuWaiting = waiting.some(job => job.kind === 'MENU');
  const canClaim = !data.settings.officeRoster || data.serviceOpen;
  const alertWaiting = !current && (data.settings.officeRoster
    ? waiting.some(job => job.handoverTo === data.user?.id || (canClaim && job.status === 'REQUESTED'))
    : hasMenuWaiting);
  const jobs = (tab === 'waiting' ? waiting : tab === 'myJobs' ? mine : completed).filter(job => kind === 'ALL' || job.kind === kind);
  const chime = useCallback(() => { const context = audio.current; if (!context || context.state !== 'running' || document.hidden) return; for (const [i, frequency] of [660, 880].entries()) { const oscillator = context.createOscillator(); const gain = context.createGain(); oscillator.connect(gain); gain.connect(context.destination); oscillator.frequency.value = frequency; gain.gain.setValueAtTime(0.04, context.currentTime + i * .16); gain.gain.exponentialRampToValueAtTime(.001, context.currentTime + i * .16 + .2); oscillator.start(context.currentTime + i * .16); oscillator.stop(context.currentTime + i * .16 + .21); } }, []);
  useEffect(() => { if (!shift || !sound || !alertWaiting) return; chime(); const timer = setInterval(chime, 5000); return () => clearInterval(timer); }, [shift, sound, alertWaiting, chime]);
  useEffect(() => { const requestWake = async () => { if (shift && document.visibilityState === 'visible') { try { wake.current = await navigator.wakeLock?.request('screen'); } catch {} } }; if (shift) void requestWake(); document.addEventListener('visibilitychange', requestWake); return () => { document.removeEventListener('visibilitychange', requestWake); void wake.current?.release(); }; }, [shift]);
  useEffect(() => () => { void audio.current?.close(); }, []);
  useEffect(() => { const unlock = () => { try { audio.current ??= new AudioContext(); void audio.current.resume(); } catch {} }; window.addEventListener('pointerdown', unlock); window.addEventListener('keydown', unlock); return () => { window.removeEventListener('pointerdown', unlock); window.removeEventListener('keydown', unlock); }; }, []);
  return <>
    <div className="staff-heading">
      <PageHeading title={t('staff')} subtitle={t(data.settings.officeRoster ? 'teamSubtitle' : 'staffSubtitle')} />
    </div>
    <div className="staff-alerts">
      <div className="shift-bar">
        <span><BellRing size={17} />{t('shiftHint')}</span>
        <button className="text-button" onClick={() => setSound(!sound)}>
          {sound ? <Volume2 size={17} /> : <VolumeX size={17} />}{t(sound ? 'soundOn' : 'soundOff')}
        </button>
      </div>
      {data.settings.officeRoster && <PhoneAlerts locale={locale} t={t} />}
    </div>
    <div className="board-controls">
      <div className="view-tabs">
        {[['waiting', waiting.length], ['myJobs', mine.length], ['completed', completed.length]].map(([key, count]) =>
          <button key={key} className={tab === key ? 'selected' : ''} aria-pressed={tab === key} onClick={() => setTab(String(key))}>
            {t(String(key))}<span>{count}</span>
          </button>
        )}
      </div>
      {!data.settings.officeRoster && <select value={kind} onChange={event => setKind(event.target.value)} aria-label={t('type')}>
        <option value="ALL">{t('all')}</option><option value="MENU">{t('menu')}</option><option value="CLEANING">{t('cleaning')}</option>
      </select>}
    </div>
    {tab === 'waiting' && !canClaim && <ServiceClosedNotice data={data} locale={locale} t={t} />}
    {tab === 'waiting' && current && <div className="notice-banner">{t('finishCurrent')} <button className="text-button" onClick={() => setTab('myJobs')}>{t('myJobs')}<ArrowRight size={15} className="directional" /></button></div>}
    <div className="board-list staff-board" aria-live="polite">
      {jobs.map(job => {
        const offered = job.handoverTo === data.user?.id;
        const menuFirst = !data.settings.officeRoster && job.kind === 'CLEANING' && hasMenuWaiting;
        const blocked = busy || !online || !!current || (!offered && (!canClaim || menuFirst));
        const nextStep = job.kind === 'MENU'
          ? job.status === 'ACCEPTED' ? 'onTheWay' : 'delivered'
          : job.status === 'ACCEPTED' ? 'startCleaning' : 'finishCleaning';
        const primaryAction = tab === 'waiting'
          ? <button className="button" disabled={blocked} onClick={async () => {
              if (await run({ action: offered ? 'acceptHandover' : 'claim', id: job.id })) setTab('myJobs');
            }}>{t(offered ? 'acceptHandover' : 'accept')}<Check size={17} /></button>
          : tab === 'myJobs' && <button className="button" disabled={busy || !online}
              onClick={() => void run({ action: 'advance', id: job.id, expectedStatus: job.status }, t('saved'))}>
              {t(nextStep)}<ArrowRight size={17} className="directional" />
            </button>;
        return <JobCard key={job.id} job={job} t={t} locale={locale} timezone={data.settings.timezone} primaryAction={primaryAction}>
          {tab === 'waiting' && menuFirst && !current && <span className="muted small">{t('drinksFirst')}</span>}
          {tab === 'myJobs' && <>
            <button className="secondary-button" disabled={busy || !online} onClick={() => setHandover(job)}><ArrowRightLeft size={16} />{t('handover')}</button>
            <button className="text-button" disabled={busy || !online} onClick={() => setIssue(job)}>{t('moreActions')}</button>
            {job.handoverTo && <p className="muted small">{t('handoverOffered')} {data.users.find(user => user.id === job.handoverTo)?.name}</p>}
          </>}
        </JobCard>;
      })}
    </div>
    {!jobs.length && <Empty done={tab !== 'myJobs'} title={t(tab === 'waiting' ? 'noWaiting' : tab === 'myJobs' ? 'noMyJobs' : 'noHistory')} text={t(tab === 'waiting' ? 'noWaitingHint' : 'noMyJobsHint')} />}
    {issue && <IssueDialog {...props} job={issue} onClose={() => setIssue(null)} />}
    {handover && <HandoverDialog {...props} job={handover} onClose={() => setHandover(null)} />}
  </>;
}
function IssueDialog({ job, onClose, ...props }: AppProps & { job: Job; onClose: () => void }) { const { t, run, busy, online } = props; const [outcome, setOutcome] = useState('partial'); const [reason, setReason] = useState(''); return <Modal title={t('issueTitle')} closeLabel={t('close')} onClose={onClose}><p className="muted">{t('issueHint')}</p><form onSubmit={async event => { event.preventDefault(); const result = await run({ action: outcome, id: job.id, reason }, t('saved')); if (result) onClose(); }}><label className="field"><span>{t('outcome')}</span><select aria-label={t('outcome')} value={outcome} onChange={event => setOutcome(event.target.value)}><option value="partial">{t('PARTIAL')}</option><option value="unable">{t('UNABLE')}</option><option value="cancel">{t('CANCELLED')}</option></select></label><label className="field"><span>{t('reason')}</span><textarea required maxLength={300} rows={4} value={reason} onChange={event => setReason(event.target.value)} placeholder={t('reasonPlaceholder')} /></label><button className="button button-wide" disabled={busy || !online}>{t('saveOutcome')}</button></form></Modal>; }
function HandoverDialog({ job, onClose, ...props }: AppProps & { job: Job; onClose: () => void }) { const { t, data, run, busy, online } = props; const [runnerId, setRunnerId] = useState(''); const [reason, setReason] = useState(''); return <Modal title={t('handoverTitle')} closeLabel={t('close')} onClose={onClose}><p className="muted">{t('handoverHint')}</p><form onSubmit={async event => { event.preventDefault(); const result = await run({ action: 'offerHandover', id: job.id, runnerId, reason }, t('saved')); if (result) onClose(); }}><label className="field"><span>{t('chooseStaff')}</span><select required value={runnerId} onChange={event => setRunnerId(event.target.value)}><option value="">{t('chooseStaff')}</option>{data.users.filter(user => user.active && !user.mustChangePin && handlesRequests(user.role, job.kind, data.settings.officeRoster) && user.id !== data.user?.id).map(user => <option key={user.id} value={user.id}>{user.name}</option>)}</select></label><label className="field"><span>{t('handoverNote')}</span><textarea required rows={4} maxLength={300} value={reason} onChange={event => setReason(event.target.value)} /></label><button className="button button-wide" disabled={busy || !online}>{t('offerHandover')}</button></form></Modal>; }
function Profile({ languageButton, ...props }: AppProps & { languageButton: ReactNode }) { const { data, locale, t, run, busy, online, toast, navigate } = props; const [currentPin, setCurrentPin] = useState(''); const [newPin, setNewPin] = useState(''); const [confirm, setConfirm] = useState(''); const area = data.areas.find(area => area.id === data.user?.areaId); return <><PageHeading title={t('profileTitle')} subtitle={t('profileSubtitle')} />{data.user?.mustChangePin && <div className="notice-banner" role="alert">{t('firstPin')}</div>}<div className="profile-layout"><section className="profile-card"><span className="large-avatar">{data.user?.name.slice(0, 1)}</span><h2 dir="auto">{data.user?.name}</h2><p>{data.user && roleLabel(data.user, t)}</p><div className="profile-area"><MapPin size={18} />{area ? localName(area, locale) : '—'}</div><div className="profile-language"><span>{t('languageLabel')}</span>{languageButton}</div><button className="secondary-button button-wide" disabled={busy} onClick={() => void run({ action: 'logout' })}><LogOut size={17} />{t('logout')}</button></section><section className="profile-pin"><h2>{t('changePin')}</h2><p className="muted">{t('pinRules')}</p><form onSubmit={async event => { event.preventDefault(); if (newPin !== confirm) { toast(t('pinsMismatch'), true); return; } const result = await run({ action: 'changePin', currentPin, newPin }, t('pinChanged')); if (result) { setCurrentPin(''); setNewPin(''); setConfirm(''); if (data.user?.mustChangePin) navigate(homeFor(data.user)); } }}>{[[t('currentPin'), currentPin, setCurrentPin], [t('newPin'), newPin, setNewPin], [t('confirmPin'), confirm, setConfirm]].map(([label, value, setter], index) => <label className="field" key={index}><span>{String(label)}</span><input type="password" inputMode="numeric" dir="ltr" pattern="[0-9]{4,6}" minLength={4} maxLength={6} required autoComplete={index === 0 ? 'current-password' : 'new-password'} value={String(value)} onChange={event => (setter as (value: string) => void)(asciiDigits(event.target.value))} /></label>)}<button className="button" disabled={busy || !online}>{t('changePin')}</button></form></section></div></>; }
