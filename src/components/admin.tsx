'use client';
import { useEffect, useRef, useState } from 'react';
import { Plus, Coffee, UserRound, MapPin, Clock3, KeyRound, LogOut, Shield, ArrowRightLeft, Pencil, ChevronDown, Trash2 } from 'lucide-react';
import type { AppProps } from './office-app';
import { JobCard, roleLabel } from './office-app';
import type { Job, MenuItem, Settings, TeamRole, User } from '@/lib/types';
import { ACTIVE, OFFICE_ROLES, SUPER_ADMIN_CODE, TEAM_ROLES, handlesRequests } from '@/lib/types';
import { asciiDigits } from '@/lib/client';
import { Empty, Modal } from './ui';
type AdminModal = 'user' | 'area' | null;
export default function Admin(props: AppProps) {
  const { data, locale, t, run, busy, online } = props; const [tab, setTab] = useState('menuAdmin'); const [modal, setModal] = useState<AdminModal>(null); const [resetUser, setResetUser] = useState<User | null>(null);
  const roster = data.settings.officeRoster;
  const [search, setSearch] = useState('');
  const [accessUser, setAccessUser] = useState<User | null>(null);
  const [recoveryJob, setRecoveryJob] = useState<Job | null>(null);
  const query = search.trim().toLocaleLowerCase();
  const visibleUsers = data.users.filter(user => !roster || user.name.toLocaleLowerCase().includes(query) || user.id.includes(query));
  const activeAdmins = data.users.filter(user => (user.canAdmin || user.role === 'ADMIN') && user.active).length;
  const ownedJobs = new Map(data.jobs.filter(job => job.runnerId && job.status !== 'REQUESTED' && ACTIVE.includes(job.status)).map(job => [job.runnerId, job]));
  const name = (area: { nameEn: string; nameAr: string }) => locale === 'ar' ? area.nameAr : area.nameEn;
  return <><div className={tab === 'users' ? 'page-heading people-page-heading' : 'page-heading'}><div><h1>{t('adminTitle')}</h1><p>{t('adminSubtitle')}</p></div></div><div className={tab === 'users' ? 'admin-stats admin-stats-secondary' : 'admin-stats'}><div><Coffee size={20} /><span><strong>{data.menu.filter(item => item.available).length}</strong>{t('available')}</span></div><div><UserRound size={20} /><span><strong>{data.users.filter(user => user.active).length}</strong>{t('users')}</span></div><div><MapPin size={20} /><span><strong>{data.areas.length}</strong>{t('areas')}</span></div><div><Clock3 size={20} /><span><strong>{data.jobs.filter(job => job.status === 'REQUESTED').length}</strong>{t('waiting')}</span></div></div><div className="view-tabs admin-tabs">{['menuAdmin', 'users', 'areas', 'service'].map(key => <button key={key} className={tab === key ? 'selected' : ''} aria-pressed={tab === key} onClick={() => setTab(key)}>{t(key)}</button>)}</div>
    {tab === 'menuAdmin' && <MenuManagement {...props} />}
    {tab === 'users' && <section className="admin-panel people-panel">
      <div className="panel-heading">
        <div><h2>{t('users')}</h2><p className="muted small">{t(roster ? 'officeAccountsHint' : 'adminAreaHint')}</p></div>
        <button className="button" disabled={busy || !online} onClick={() => setModal('user')}><Plus size={17} />{t('addUser')}</button>
      </div>
      {roster && <label className="field">
        <span>{t('findEmployee')}</span>
        <input type="search" placeholder={t('employeeSearchHint')} value={search} onChange={event => setSearch(event.target.value)} />
      </label>}
      {roster && <details className="team-leads">
        <summary>{t('teamLeads')}<ChevronDown size={17} aria-hidden="true" /></summary>
        <div className="form-columns">
          {TEAM_ROLES.map(role => {
            const assigned = data.users.find(user => user.role === role && user.isTeamLead)?.id ?? '';
            return <TeamLeadForm key={role + ':' + assigned} role={role} assigned={assigned} {...props} />;
          })}
        </div>
      </details>}
      <div className="table-wrapper"><table className="people-table" role="table" aria-label={t('users')}><thead role="rowgroup"><tr role="row">
        <th role="columnheader" scope="col">{t('name')}</th>
        {roster && <th role="columnheader" scope="col">{t('employeeCode')}</th>}
        <th role="columnheader" scope="col">{t(roster ? 'workRole' : 'role')}</th>
        <th role="columnheader" scope="col">{t(roster ? 'department' : 'area')}</th>
        <th role="columnheader" scope="col">{t('accountStatus')}</th>
        <th role="columnheader" scope="col"><span className="sr-only">{t('accountActions')}</span></th>
      </tr></thead><tbody role="rowgroup">
        {visibleUsers.map(user => {
          const area = data.areas.find(area => area.id === user.areaId);
          const status = !user.active ? 'inactiveUser' : roster && user.mustChangePin ? 'awaitingSetup' : 'activeUser';
          const canReset = user.active && (!roster || user.id !== data.user?.id);
          const lastAdmin = (user.canAdmin || user.role === 'ADMIN') && user.active && activeAdmins === 1;
          const ownedJob = roster ? ownedJobs.get(user.id) : undefined;
          return <tr key={user.id} role="row">
            <td role="cell" className="person-name"><strong dir="auto">{user.name}</strong></td>
            {roster && <td role="cell" className="person-code"><bdi dir="ltr">{user.id}</bdi></td>}
            <td role="cell" className="person-role">{roleLabel(user, t)}{user.canAdmin && <div className="muted small">{t('superAdmin')}</div>}{user.isTeamLead && <div className="muted small">{t(user.role === 'BUFFET' ? 'buffetLead' : 'cleaningLead')}</div>}</td>
            <td role="cell" className="person-area">{area ? name(area) : '—'}</td>
            <td role="cell" className="person-status"><span className={`status ${status === 'activeUser' ? 'status-done' : status === 'awaitingSetup' ? 'status-requested' : 'status-cancelled'}`}>{t(status)}</span></td>
            <td role="cell" className="person-actions"><div className="table-actions">
              {roster && user.id !== SUPER_ADMIN_CODE && <button className="icon-button" aria-label={`${t('editAccess')}: ${user.name}`} title={t('editAccess')} onClick={() => setAccessUser(user)} disabled={busy || !online}><Shield size={17} /></button>}
              {ownedJob && <button className="icon-button" aria-label={`${t('reassignJob')}: ${user.name}`} title={t('reassignJob')} onClick={() => setRecoveryJob(ownedJob)} disabled={busy || !online}><ArrowRightLeft size={17} /></button>}
              <button className="icon-button" aria-label={`${t('resetPin')}: ${user.name}`} title={t('resetPin')} disabled={busy || !online || !canReset} onClick={() => setResetUser(user)}><KeyRound size={17} /></button>
              <button className="icon-button" aria-label={`${t('revoke')}: ${user.name}`} title={t('revoke')} disabled={busy || !online} onClick={() => void run({ action: 'revokeSessions', id: user.id }, t('saved'))}><LogOut size={17} /></button>
              <button className="text-button" title={ownedJob && user.active ? t('error_ACTIVE_DEACTIVATION') : undefined} disabled={busy || !online || lastAdmin || Boolean(ownedJob && user.active)} onClick={() => void run({ action: 'toggleUser', id: user.id, active: !user.active }, t('saved'))}>{t(user.active ? 'deactivate' : 'activate')}</button>
            </div></td>
          </tr>;
        })}
        {!visibleUsers.length && <tr className="people-empty" role="row"><td role="cell" colSpan={roster ? 6 : 5}>{t('emptyResults')}</td></tr>}
      </tbody></table></div>
    </section>}
    {tab === 'areas' && <section className="admin-panel"><div className="panel-heading"><h2>{t('areas')}</h2><button className="button" disabled={busy || !online} onClick={() => setModal('area')}><Plus size={17} />{t('addArea')}</button></div><div className="area-grid">{data.areas.map(area => <div className="area-card" key={area.id}><MapPin size={23} /><h3>{name(area)}</h3>{area.nameEn !== area.nameAr && <p>{locale === 'ar' ? area.nameEn : area.nameAr}</p>}{area.floor !== null && <span>{t('floor')} {area.floor}</span>}</div>)}</div></section>}
    {tab === 'service' && <ServiceForm {...props} />}{modal && <CreateForm {...props} kind={modal} onClose={() => setModal(null)} />}{resetUser && <ResetPin {...props} user={resetUser} onClose={() => setResetUser(null)} />}
    {accessUser && <EditAccess {...props} user={accessUser} onClose={() => setAccessUser(null)} />}
    {recoveryJob && <RecoverJob {...props} job={recoveryJob} busyWorkers={ownedJobs} onClose={() => setRecoveryJob(null)} />}
  </>;
}
function RecoverJob({ job, busyWorkers, onClose, ...props }: AppProps & { job: Job; busyWorkers: Map<string | null, Job>; onClose: () => void }) {
  const { data, t, run, locale, busy, online } = props;
  const [runnerId, setRunnerId] = useState('');
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');
  const available = data.users.filter(user => user.active && !user.mustChangePin && user.id !== job.runnerId && !busyWorkers.has(user.id) && handlesRequests(user.role, job.kind, true));
  return <Modal title={t('reassignJob')} closeLabel={t('close')} onClose={onClose}>
    <JobCard job={job} t={t} locale={locale} timezone={data.settings.timezone} />
    <form onSubmit={async event => {
      event.preventDefault();
      setError('');
      const result = await run({ action: 'recoverJob', id: job.id, expectedOwnerId: job.runnerId, runnerId, reason }, t('saved'), setError);
      if (result) onClose();
    }}>
      <p className="muted small">{t('recoveryHint')}</p>
      <label className="field">
        <span>{t('chooseStaff')}</span>
        <select aria-label={t('chooseStaff')} required value={runnerId} onChange={event => setRunnerId(event.target.value)}>
          <option value="">{t(available.length ? 'chooseStaff' : 'recoveryNoStaff')}</option>
          {available.map(user => <option key={user.id} value={user.id}>{user.name}</option>)}
        </select>
      </label>
      <label className="field"><span>{t('recoveryReason')}</span><textarea rows={3} required maxLength={300} value={reason} onChange={event => setReason(event.target.value)} /></label>
      {error && <p className="form-error" role="alert">{error}</p>}
      <button className="button button-wide" disabled={busy || !online || !available.some(user => user.id === runnerId)}>{t('reassignJob')}</button>
    </form>
  </Modal>;
}

function TeamLeadForm({ role, assigned, data, t, run, busy, online }: AppProps & { role: TeamRole; assigned: string }) {
  const [id, setId] = useState(assigned);
  const [error, setError] = useState('');
  const title = t(role === 'BUFFET' ? 'buffetLead' : 'cleaningLead');
  const members = data.users.filter(user => user.active && user.role === role);
  return <form aria-label={title} onSubmit={async event => {
    event.preventDefault();
    setError('');
    await run({ action: 'setTeamLead', role, id }, t('saved'), setError);
  }}>
    <label className="field">
      <span>{title}</span>
      <select aria-label={title} value={id} onChange={event => setId(event.target.value)}>
        <option value="">{t('noTeamLead')}</option>
        {members.map(user => <option key={user.id} value={user.id}>{user.name}</option>)}
      </select>
      <small>{t(role === 'BUFFET' ? 'buffetLeadHint' : 'cleaningLeadHint')}</small>
    </label>
    {error && <p className="form-error" role="alert">{error}</p>}
    <button className="secondary-button" disabled={busy || !online || id === assigned}>{t('saveTeamLead')}</button>
  </form>;
}

function MenuManagement(props: AppProps) {
  const { data, locale, t, run, busy, online } = props;
  const [editing, setEditing] = useState<MenuItem | 'new' | null>(null);
  const [deleting, setDeleting] = useState<{ name: string; id: string; opener: HTMLButtonElement } | null>(null);
  const [deleteError, setDeleteError] = useState('');
  const addButton = useRef<HTMLButtonElement>(null);
  return <section className="admin-panel">
    <div className="panel-heading">
      <h2>{t(data.user?.role === 'BUFFET' ? 'manageMenu' : 'menuAdmin')}</h2>
      <button ref={addButton} className="button" disabled={busy || !online} onClick={() => setEditing('new')}><Plus size={17} />{t('addItem')}</button>
    </div>
    <div className="admin-menu-list">
      {data.menu.map(item => {
        const name = locale === 'ar' ? item.nameAr : item.nameEn;
        return <div className="admin-menu-row" key={item.id}>
          <span className="small-drink-icon"><Coffee size={21} /></span>
          <div><strong>{name}</strong><small>{locale === 'ar' ? item.nameEn : item.nameAr} · {t(item.category === 'HOT' ? 'hotDrinks' : 'coldDrinks')}</small></div>
          <div className="table-actions">
            {data.settings.officeRoster && <button className="icon-button" aria-label={t('editItem') + ': ' + name} title={t('editItem')} disabled={busy || !online} onClick={() => setEditing(item)}><Pencil size={17} /></button>}
            <button type="button" className="icon-button danger-text" aria-label={t('deleteItem') + ': ' + name} title={t('deleteItem')} disabled={busy || !online} onClick={event => {
              setDeleteError('');
              setDeleting({ id: item.id, name, opener: event.currentTarget });
            }}><Trash2 size={17} /></button>
            <button className={item.available ? 'availability-toggle toggle-on' : 'availability-toggle'} role="switch" aria-checked={item.available} aria-label={t('available') + ': ' + name} disabled={busy || !online} onClick={() => void run({ action: 'toggleMenu', id: item.id, available: !item.available }, t('saved'))}><i /><span>{t(item.available ? 'available' : 'unavailable')}</span></button>
          </div>
        </div>;
      })}
    </div>
    {!data.menu.length && <Empty title={t('noMenu')} />}
    {editing && <MenuItemForm {...props} item={editing === 'new' ? undefined : editing} onClose={() => setEditing(null)} />}
    {deleting && <Modal title={t('deleteItem')} closeLabel={t('close')} opener={deleting.opener} onClose={() => setDeleting(null)}>
      <p className="delete-item-name" dir="auto"><strong>{deleting.name}</strong></p>
      <p className="muted">{t('deleteItemHint')}</p>
      {deleteError && <p className="form-error" role="alert">{deleteError}</p>}
      <div className="confirmation-actions">
        <button type="button" className="secondary-button" onClick={() => setDeleting(null)}>{t('cancelAction')}</button>
        <button type="button" className="button button-danger" disabled={busy || !online} onClick={async () => {
          setDeleteError('');
          if (await run({ action: 'deleteMenu', id: deleting.id }, t('itemDeleted'), setDeleteError)) {
            setDeleting(null);
            requestAnimationFrame(() => addButton.current?.focus());
          }
        }}>{t('deleteItem')}<Trash2 size={17} /></button>
      </div>
    </Modal>}
  </section>;
}

function MenuItemForm({ item, onClose, t, run, busy, online }: AppProps & { item?: MenuItem; onClose: () => void }) {
  const [values, setValues] = useState({
    nameEn: item?.nameEn ?? '', nameAr: item?.nameAr ?? '',
    category: item?.category ?? 'HOT',
  });
  const [error, setError] = useState('');
  return <Modal title={t(item ? 'editItem' : 'addItem')} closeLabel={t('close')} onClose={onClose}>
    <form onSubmit={async event => {
      event.preventDefault();
      setError('');
      const changes = item && Object.fromEntries(Object.entries(values).filter(([key, value]) => item[key as keyof typeof values] !== value));
      const input = item ? { action: 'updateMenu', id: item.id, ...changes } : { action: 'createMenu', ...values };
      if (await run(input, t('saved'), setError)) onClose();
    }}>
      {(['nameEn', 'nameAr'] as const).map(key =>
        <label className="field" key={key}>
          <span>{t(key)}</span>
          <input dir={key.endsWith('Ar') ? 'rtl' : undefined} required={key.startsWith('name')} maxLength={key.startsWith('name') ? 80 : 160} value={values[key]} onChange={event => setValues({ ...values, [key]: event.target.value })} />
        </label>
      )}
      <label className="field"><span>{t('category')}</span><select aria-label={t('category')} value={values.category} onChange={event => setValues({ ...values, category: event.target.value as MenuItem['category'] })}>
        <option value="HOT">{t('hotDrinks')}</option><option value="COLD">{t('coldDrinks')}</option>
      </select></label>
      {error && <p className="form-error" role="alert">{error}</p>}
      <button className="button button-wide" disabled={busy || !online || Boolean(item && Object.entries(values).every(([key, value]) => item[key as keyof typeof values] === value))}>{t(item ? 'saveItem' : 'create')}</button>
    </form>
  </Modal>;
}

export function TeamManagement(props: AppProps) {
  const { data } = props;
  if (!data.settings.officeRoster || !data.user?.isTeamLead) return null;
  if (data.user.role === 'BUFFET') return <MenuManagement {...props} />;
  if (data.user.role === 'CLEANER') return <CleaningAssignments {...props} />;
  return null;
}

function CleaningAssignments(props: AppProps) {
  const { data, t, locale, busy, online } = props;
  const [jobToReassign, setJobToReassign] = useState<Job | null>(null);
  const ownedJobs = new Map(data.jobs.filter(job => job.kind === 'CLEANING' && job.runnerId && job.status !== 'REQUESTED' && ACTIVE.includes(job.status)).map(job => [job.runnerId, job]));
  return <section className="admin-panel">
    <div className="panel-heading"><h2>{t('cleaningAssignments')}</h2></div>
    {ownedJobs.size ? <div className="board-list">
      {Array.from(ownedJobs.values(), job => <JobCard key={job.id} job={job} t={t} locale={locale} timezone={data.settings.timezone}>
        <button className="button" disabled={busy || !online} onClick={() => setJobToReassign(job)}><ArrowRightLeft size={17} />{t('reassignJob')}</button>
      </JobCard>)}
    </div> : <Empty title={t('noCleaningAssignments')} />}
    {jobToReassign && <RecoverJob {...props} job={jobToReassign} busyWorkers={ownedJobs} onClose={() => setJobToReassign(null)} />}
  </section>;
}

function WorkRoleField({ t, role, onRole, office }: {
  t: AppProps['t']; role: string; onRole: (role: string) => void; office: boolean | undefined;
}) {
  const roles = office ? OFFICE_ROLES : ['EMPLOYEE', 'RUNNER', 'ADMIN'] as const;
  const label = t(office ? 'workRole' : 'role');
  return <label className="field">
    <span>{label}</span>
    <select aria-label={label} value={role} onChange={event => onRole(event.target.value)}>
      {roles.map(value => <option key={value} value={value}>{roleLabel({role: value}, t)}</option>)}
    </select>
  </label>;
}

function EditAccess({ user, onClose, ...props }: AppProps & { user: User; onClose: () => void }) {
  const { t, run, busy, online } = props;
  const [role, setRole] = useState<string>(user.role);
  const [error, setError] = useState('');
  return <Modal title={t('editAccess') + ' · ' + user.name} closeLabel={t('close')} onClose={onClose}>
    <form onSubmit={async event => {
      event.preventDefault();
      setError('');
      const result = await run({ action: 'updateUserAccess', id: user.id, role }, t('saved'), setError);
      if (result) onClose();
    }}>
      <WorkRoleField t={t} role={role} onRole={setRole} office />
      {error && <p className="form-error" role="alert">{error}</p>}
      <button className="button button-wide" disabled={busy || !online || role === user.role}>{t('saveAccess')}</button>
    </form>
  </Modal>;
}

function CreateForm({ kind, onClose, ...props }: AppProps & { kind: Exclude<AdminModal, null>; onClose: () => void }) {
  const { t, run, busy, online, data, locale } = props;
  const office = data.settings.officeRoster;
  const [values, setValues] = useState<Record<string, string>>({ role: 'EMPLOYEE', floor: '0', areaId: data.areas[0]?.id ?? '' });
  const [error, setError] = useState('');
  const field = (key: string, label: string, type = 'text') => <label className="field">
    <span>{t(label)}</span>
    <input type={type} required maxLength={key === 'pin' ? 6 : key === 'code' ? 20 : 80} min={key === 'floor' ? -5 : undefined} max={key === 'floor' ? 99 : undefined} dir={key === 'nameAr' ? 'rtl' : key === 'pin' || key === 'code' ? 'ltr' : undefined} pattern={key === 'pin' ? '[0-9]{4,6}' : key === 'code' ? '[0-9]+' : undefined} inputMode={key === 'pin' || key === 'code' ? 'numeric' : undefined} value={values[key] ?? ''} onChange={event => setValues({ ...values, [key]: event.target.value })} />
  </label>;
  return <Modal title={t(kind === 'user' ? 'addUser' : 'addArea')} closeLabel={t('close')} onClose={onClose}>
    <form onSubmit={async event => {
      event.preventDefault();
      setError('');
      if (await run({ action: kind === 'user' ? 'createUser' : 'createArea', ...values }, t('saved'), setError)) onClose();
    }}>
      {kind === 'user' ? <>
        {field('name', 'name')}{office && field('code', 'employeeCode')}
        <WorkRoleField t={t} role={values.role} onRole={role => setValues({ ...values, role })} office={office} />
        <label className="field"><span>{t(office ? 'department' : 'area')}</span><select required value={values.areaId} onChange={event => setValues({ ...values, areaId: event.target.value })}>
          {data.areas.map(area => <option key={area.id} value={area.id}>{locale === 'ar' ? area.nameAr : area.nameEn}</option>)}
        </select></label>
        {office ? <>
          <label className="field">
            <span>{t('birthYear')}</span>
            <input type="password" autoComplete="off" inputMode="numeric" dir="ltr" required minLength={4} maxLength={4} pattern="[0-9]{4}"
              value={values.birthYear ?? ''} onChange={event => setValues({ ...values, birthYear: asciiDigits(event.target.value) })} />
          </label>
          <p className="muted small">{t('birthYearPinHint')}</p>
        </> : <>
          {field('pin', 'temporaryPin', 'password')}<p className="muted small">{t('newUserHint')} {t('pinRules')}</p>
        </>}
      </> : <>{field('nameEn', 'nameEn')}{field('nameAr', 'nameAr')}{field('floor', 'floor', 'number')}</>}
      {error && <p className="form-error" role="alert">{error}</p>}
      <button className="button button-wide" disabled={busy || !online}>{t('create')}<Plus size={17} /></button>
    </form>
  </Modal>;
}

function ResetPin({ user, onClose, ...props }: AppProps & { user: User; onClose: () => void }) {
  const { data, t, run, busy, online } = props;
  const [pin, setPin] = useState('');
  const [issued, setIssued] = useState('');
  const roster = data.settings.officeRoster;
  return <Modal title={`${t('resetPin')} ? ${user.name}`} closeLabel={t('close')} onClose={onClose}>
    {issued ? <>
      <p>{t('shareTemporaryPin')}</p>
      <label className="field"><span>{t('temporaryPin')}</span><input dir="ltr" readOnly value={issued} onFocus={event => event.target.select()} /></label>
      <button className="button button-wide" onClick={onClose}>{t('close')}</button>
    </> : <form onSubmit={async event => {
      event.preventDefault();
      const result = await run({ action: 'resetPin', id: user.id, pin }, t('saved'));
      if (typeof result?.temporaryPin === 'string') setIssued(result.temporaryPin);
      else if (result) onClose();
    }}>
      {!roster && <label className="field"><span>{t('temporaryPin')}</span><input type="password" inputMode="numeric" dir="ltr" required maxLength={6} minLength={4} pattern="[0-9]{4,6}" value={pin} onChange={event => setPin(event.target.value.replace(/\D/g, ''))} /></label>}
      <p className="muted small">{t(roster ? 'resetOfficePinHint' : 'newUserHint')} {!roster && t('pinRules')}</p>
      <button className="button button-wide" disabled={busy || !online}>{t(roster ? 'generateTemporaryPin' : 'resetPin')}</button>
    </form>}
  </Modal>;
}
function ServiceForm(props: AppProps) {
  const { data, t, run, busy, online } = props; const [config, setConfig] = useState<Settings>(data.settings); const serialized = JSON.stringify(data.settings);
  useEffect(() => { setConfig(JSON.parse(serialized) as Settings); }, [serialized]);
  return <section className="admin-panel service-panel"><h2>{t('service')}</h2><form onSubmit={async event => { event.preventDefault(); await run({ action: 'updateSettings', ...config }, t('saved')); }}><label className="field"><span>{t('officeName')}</span><input required maxLength={60} value={config.officeName} onChange={event => setConfig({ ...config, officeName: event.target.value })} /></label><label className="field"><span>{t(data.settings.officeRoster ? 'bothServicesMode' : 'serviceMode')}</span><select value={config.serviceMode} onChange={event => setConfig({ ...config, serviceMode: event.target.value as Settings['serviceMode'] })}>{['OPEN', 'SCHEDULE', 'CLOSED'].map(mode => <option key={mode} value={mode}>{t(mode)}</option>)}</select><small>{t(data.settings.officeRoster ? 'officeHoursHint' : 'localHoursHint')}</small></label><label className="field"><span>{t('timezone')}</span><input required value={config.timezone} onChange={event => setConfig({ ...config, timezone: event.target.value })} dir="ltr" /></label><div className="form-columns"><label className="field"><span>{t('starts')}</span><input type="time" required value={config.start} onChange={event => setConfig({ ...config, start: event.target.value })} /></label><label className="field"><span>{t('ends')}</span><input type="time" required value={config.end} onChange={event => setConfig({ ...config, end: event.target.value })} /></label></div><fieldset className="option-group"><legend>{t('days')}</legend><div className="option-chips">{['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'].map((day, index) => <label key={day} className={config.days.includes(index) ? 'selected' : ''}><input className="sr-only" type="checkbox" checked={config.days.includes(index)} onChange={() => setConfig({ ...config, days: config.days.includes(index) ? config.days.filter(value => value !== index) : [...config.days, index] })} />{t(day)}</label>)}</div></fieldset><button className="button" disabled={busy || !online}>{t('saveSettings')}</button></form></section>;
}
