import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { randomBytes, randomInt, randomUUID, createHash } from 'node:crypto';
import { ACTIVE, CLEANING_TYPES, OFFICE_ROLES, SUPER_ADMIN_CODE, handlesRequests, nextJobStatus } from './types.ts';
import type { Settings, Snapshot, User, Role, Item, Job, Area, MenuItem, CleaningLog, Status, Locale } from './types.ts';
import { isServiceOpen } from './service-hours.ts';
import { checkPin, hashPin, isBirthYear, pinValid, pinValidFor } from './pin.ts';
export { isServiceOpen } from './service-hours.ts';

export class AppError extends Error {
  code: string;
  status: number;
  constructor(code: string, message: string, status = 400) { super(message); this.code = code; this.status = status; }
}
type Row = Record<string, unknown>;
export type PhoneAlert = { jobId: string; type: 'request' } | { jobId: string; type: 'handover' | 'reassigned'; workerId: string };
export type PhoneSubscription = { endpoint: string; keys: { p256dh: string; auth: string } };
type PushKeys = { publicKey: string; privateKey: string };
function fail(code: string, message: string, status = 400): never { throw new AppError(code, message, status); }
const text = (value: unknown, max: number, required = false) => {
  if (value !== undefined && value !== null && typeof value !== 'string') fail('INVALID_INPUT', 'Please check the form.');
  const result = String(value ?? '').trim();
  if (result.length > max || (required && !result)) fail('INVALID_INPUT', `Please enter between 1 and ${max} characters.`);
  return result;
};
export function generateTemporaryPin() {
  let pin: string;
  do { pin = String(randomInt(100000, 1000000)); } while (!pinValid(pin));
  return pin;
}
const tokenHash = (token: string) => createHash('sha256').update(token).digest('hex');
function publicUser(row: Row): User {
  const workRole = row.role as Role;
  const canAdmin = Boolean(row.can_admin);
  const inAdminMode = canAdmin && Boolean(row.admin_mode);
  return {
    id: String(row.id),
    name: String(row.name),
    role: inAdminMode ? 'ADMIN' : workRole,
    areaId: row.area_id ? String(row.area_id) : null,
    active: Boolean(row.active),
    mustChangePin: Boolean(row.must_change_pin),
    ...(canAdmin && { canAdmin, workRole }),
    ...(Boolean(row.team_lead) && { isTeamLead: true }),
  };
}

type RosterEntry = { code: string; name: string; department: string; role: Role; pin: string };

export function createStore(filename: string, roster?: RosterEntry[]) {
  if (filename !== ':memory:') mkdirSync(dirname(filename), { recursive: true });
  const db = new DatabaseSync(filename);
  db.exec(`PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;
    CREATE TABLE IF NOT EXISTS areas (id TEXT PRIMARY KEY, name_en TEXT NOT NULL, name_ar TEXT NOT NULL, floor INTEGER);
    CREATE TABLE IF NOT EXISTS users (id TEXT PRIMARY KEY, name TEXT NOT NULL, role TEXT NOT NULL, area_id TEXT REFERENCES areas(id), pin_hash TEXT NOT NULL, active INTEGER NOT NULL DEFAULT 1, must_change_pin INTEGER NOT NULL DEFAULT 0, failed INTEGER NOT NULL DEFAULT 0, locked_until TEXT, can_admin INTEGER NOT NULL DEFAULT 0);
    CREATE TABLE IF NOT EXISTS team_leads (role TEXT PRIMARY KEY CHECK(role IN ('BUFFET','CLEANER')), user_id TEXT NOT NULL UNIQUE REFERENCES users(id));
    CREATE TABLE IF NOT EXISTS sessions (token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id), created_at TEXT NOT NULL, expires_at TEXT NOT NULL, admin_mode INTEGER NOT NULL DEFAULT 0);
    CREATE TABLE IF NOT EXISTS menu (id TEXT PRIMARY KEY, name_en TEXT NOT NULL, name_ar TEXT NOT NULL, category TEXT NOT NULL, icon TEXT NOT NULL, available INTEGER NOT NULL DEFAULT 1, options TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS settings (id INTEGER PRIMARY KEY CHECK(id=1), value TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS requests (number INTEGER PRIMARY KEY AUTOINCREMENT, id TEXT UNIQUE NOT NULL, client_id TEXT UNIQUE NOT NULL, kind TEXT NOT NULL, user_id TEXT NOT NULL REFERENCES users(id), area_id TEXT NOT NULL REFERENCES areas(id), runner_id TEXT REFERENCES users(id), status TEXT NOT NULL DEFAULT 'REQUESTED', items TEXT NOT NULL DEFAULT '[]', custom_text TEXT NOT NULL DEFAULT '', note TEXT NOT NULL DEFAULT '', cleaning_type TEXT, preferred_at TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, reason TEXT NOT NULL DEFAULT '', handover_to TEXT REFERENCES users(id), handover_note TEXT NOT NULL DEFAULT '');
    CREATE UNIQUE INDEX IF NOT EXISTS one_active_cleaning ON requests(area_id) WHERE kind='CLEANING' AND status IN ('REQUESTED','ACCEPTED','IN_PROGRESS');
    CREATE INDEX IF NOT EXISTS request_queue ON requests(status,kind,created_at);
    CREATE INDEX IF NOT EXISTS request_owner ON requests(user_id,created_at);
    CREATE TABLE IF NOT EXISTS cleaning_logs (id TEXT PRIMARY KEY, request_id TEXT UNIQUE NOT NULL REFERENCES requests(id), area_id TEXT NOT NULL REFERENCES areas(id), runner_id TEXT NOT NULL REFERENCES users(id), type TEXT NOT NULL, cleaned_at TEXT NOT NULL);
    CREATE INDEX IF NOT EXISTS latest_full_clean ON cleaning_logs(area_id,cleaned_at DESC) WHERE type='FULL';
    CREATE TABLE IF NOT EXISTS phone_alert_keys (id INTEGER PRIMARY KEY CHECK(id=1), public_key TEXT NOT NULL, private_key TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS phone_subscriptions (endpoint TEXT PRIMARY KEY, session_hash TEXT NOT NULL UNIQUE REFERENCES sessions(token_hash) ON DELETE CASCADE, p256dh TEXT NOT NULL, auth TEXT NOT NULL, locale TEXT NOT NULL);
  `);
  const get = (sql: string, ...args: (string | number | null)[]) => db.prepare(sql).get(...args) as Row | undefined;
  const all = (sql: string, ...args: (string | number | null)[]) => db.prepare(sql).all(...args) as Row[];
  const run = (sql: string, ...args: (string | number | null)[]) => db.prepare(sql).run(...args);
  const transaction = <T>(work: () => T): T => { db.exec('BEGIN IMMEDIATE'); try { const result = work(); db.exec('COMMIT'); return result; } catch (error) { db.exec('ROLLBACK'); throw error; } };
  const settings = () => JSON.parse(String(get('SELECT value FROM settings WHERE id=1')?.value)) as Settings;
  const menuColumns = all('PRAGMA table_info(menu)').map(column => String(column.name));
  if (menuColumns.includes('description_en')) db.exec('ALTER TABLE menu DROP COLUMN description_en');
  if (menuColumns.includes('description_ar')) db.exec('ALTER TABLE menu DROP COLUMN description_ar');
  transaction(() => {
    if (!all('PRAGMA table_info(users)').some(column => column.name === 'can_admin')) db.exec('ALTER TABLE users ADD COLUMN can_admin INTEGER NOT NULL DEFAULT 0');
    if (!all('PRAGMA table_info(sessions)').some(column => column.name === 'admin_mode')) db.exec('ALTER TABLE sessions ADD COLUMN admin_mode INTEGER NOT NULL DEFAULT 0');
    if (get('SELECT id FROM settings WHERE id=1') && settings().officeRoster) {
      run("UPDATE sessions SET admin_mode=1 WHERE user_id=? AND EXISTS (SELECT 1 FROM users WHERE id=? AND role='ADMIN')", SUPER_ADMIN_CODE, SUPER_ADMIN_CODE);
      run("UPDATE users SET role='EMPLOYEE' WHERE role='ADMIN'");
      run("UPDATE users SET role='EMPLOYEE',can_admin=1,active=1 WHERE id=? AND (role<>'EMPLOYEE' OR can_admin<>1 OR active<>1)", SUPER_ADMIN_CODE);
      run('UPDATE users SET can_admin=0 WHERE id<>? AND can_admin<>0', SUPER_ADMIN_CODE);
      run('UPDATE sessions SET admin_mode=0 WHERE user_id<>? AND admin_mode<>0', SUPER_ADMIN_CODE);
    }
  });
  if (!get('SELECT id FROM settings WHERE id=1')) {
    transaction(() => {
      const config: Settings = roster
        ? { officeName: 'SkyMax', serviceMode: 'SCHEDULE', timezone: 'Africa/Cairo', start: '09:00', end: '17:00', days: [0, 1], officeRoster: true }
        : { officeName: 'SkyMax', serviceMode: 'OPEN', timezone: 'Africa/Cairo', start: '08:00', end: '17:00', days: [0, 1, 2, 3, 4] };
      run('INSERT INTO settings VALUES(1,?)', JSON.stringify(config));
      if (roster) {
        const departments = new Map<string, string>();
        for (const department of new Set(roster.map(person => person.department))) {
          const id = randomUUID();
          departments.set(department, id);
          run('INSERT INTO areas VALUES(?,?,?,NULL)', id, department, department);
        }
        for (const person of roster) {
          const areaId = departments.get(person.department);
          if (!areaId) throw new Error('Missing department for roster account');
          const superAdmin = person.code === SUPER_ADMIN_CODE;
          const role = superAdmin || person.role === 'ADMIN' ? 'EMPLOYEE' : person.role;
          run('INSERT INTO users(id,name,role,area_id,pin_hash,must_change_pin,can_admin) VALUES(?,?,?,?,?,1,?)', person.code, person.name, role, areaId, hashPin(person.pin), Number(superAdmin));
        }
      } else {
        for (const area of [['area-1', 'Office 201', 'مكتب ٢٠١', 2], ['area-2', 'Office 202', 'مكتب ٢٠٢', 2], ['area-3', 'Meeting room', 'غرفة الاجتماعات', 1]]) run('INSERT INTO areas VALUES(?,?,?,?)', ...area as [string, string, string, number]);
        // Demo accounts are opt-in only (OFFICE_DEMO_SEED=1, local development).
        // Each one gets a random PIN, printed once to this server's console at
        // first start, and must be changed at first sign-in. Never enable this
        // on a shared or production instance.
        if (process.env.OFFICE_DEMO_SEED === '1') {
          const demoPins: string[] = [];
          for (const [id, name, role, area] of [['ahmed', 'Ahmed Hassan', 'EMPLOYEE', 'area-1'], ['mariam', 'Mariam Ali', 'EMPLOYEE', 'area-2'], ['sara', 'Sara', 'RUNNER', 'area-1'], ['sami', 'Sami', 'RUNNER', 'area-1'], ['admin', 'Office Admin', 'ADMIN', 'area-1']]) {
            const pin = generateTemporaryPin();
            demoPins.push(`${id}: ${pin}`);
            run('INSERT INTO users(id,name,role,area_id,pin_hash,must_change_pin) VALUES(?,?,?,?,?,1)', id, name, role, area, hashPin(pin));
          }
          console.warn(`OFFICE_DEMO_SEED is on: one-time demo PINs (change on first sign-in): ${demoPins.join(', ')}`);
        }
      }
      const options = { sugar: ['sada', 'reeha', 'mazboot', 'zeyada'], milk: ['none', 'normal', 'extra'], temperature: ['hot'] };
      const sugarOnly = { sugar: options.sugar, temperature: ['hot'] };
      const menu = [
        ['turkish', 'Turkish coffee', 'قهوة تركي', 'HOT', 'turkish', sugarOnly],
        ['coffee', 'Coffee', 'قهوة', 'HOT', 'coffee', options],
        ['nescafe', 'Nescafé', 'نسكافيه', 'HOT', 'coffee', options],
        ['tea', 'Tea', 'شاي', 'HOT', 'tea', sugarOnly],
        ['green-tea', 'Green tea', 'شاي أخضر', 'HOT', 'tea', sugarOnly],
        ['mint-tea', 'Mint tea', 'شاي نعناع', 'HOT', 'tea', sugarOnly],
        ['anise', 'Anise', 'ينسون', 'HOT', 'tea', sugarOnly],
        ['hibiscus-hot', 'Hot hibiscus', 'كركديه ساخن', 'HOT', 'tea', sugarOnly],
        ['water', 'Water', 'ماء', 'COLD', 'water', { temperature: ['chilled', 'room'] }],
        ['hibiscus-cold', 'Iced hibiscus', 'كركديه بارد', 'COLD', 'juice', { sugar: options.sugar, temperature: ['chilled', 'iced'] }],
        ['soft-drink', 'Soft drink', 'مشروب غازي', 'COLD', 'juice', { temperature: ['chilled', 'iced'] }],
      ];
      for (const item of menu) run('INSERT INTO menu(id,name_en,name_ar,category,icon,options) VALUES(?,?,?,?,?,?)', ...item.slice(0, 5) as string[], JSON.stringify(item[5]));
    });
  }
  const leadJoin = 'LEFT JOIN team_leads lead ON lead.user_id=u.id AND lead.role=u.role';
  const usersWithLead = `SELECT u.*,lead.user_id IS NOT NULL AS team_lead FROM users u ${leadJoin}`;
  const userById = (id: string) => { const row = get(`${usersWithLead} WHERE u.id=? AND u.active=1`, id); return row ? publicUser(row) : fail('UNAUTHENTICATED', 'Please sign in again.', 401); };
  const userForToken = (token: string): User | null => {
    if (!token) return null;
    const row = get(`SELECT u.*,s.admin_mode,lead.user_id IS NOT NULL AS team_lead FROM sessions s JOIN users u ON u.id=s.user_id ${leadJoin} WHERE s.token_hash=? AND s.expires_at>? AND u.active=1`, tokenHash(token), new Date().toISOString());
    return row ? publicUser(row) : null;
  };
  const requireAdmin = (user: User) => { if (user.role !== 'ADMIN') fail('FORBIDDEN', 'Administrator access is required.', 403); };
  const keepAnotherAdmin = (id: string) => {
    if (!get("SELECT id FROM users WHERE id<>? AND active=1 AND (role='ADMIN' OR can_admin=1)", id)) fail('LAST_ADMIN', 'Keep at least one active administrator.');
  };
  const jobById = (id: string) => get('SELECT * FROM requests WHERE id=?', id) ?? fail('NOT_FOUND', 'Request not found.', 404);
  const currentJob = (userId: string) => get("SELECT id FROM requests WHERE runner_id=? AND status IN ('ACCEPTED','ON_THE_WAY','IN_PROGRESS')", userId);
  const clientId = (value: unknown) => { const id = text(value, 80, true); if (!/^[a-zA-Z0-9-]{8,80}$/.test(id)) fail('INVALID_INPUT', 'Invalid request reference.'); return id; };
  const areaFor = (user: User) => user.areaId && get('SELECT id FROM areas WHERE id=?', user.areaId) ? user.areaId : fail('NO_AREA', 'Ask your administrator to assign your office.');

  return {
    close: () => db.close(),
    health: () => Boolean(get('SELECT 1 AS healthy')),
    settings,
    userById,
    userForToken,
    login(id: string, pin: string) {
      id = text(id, 80);
      const row = get(`${usersWithLead} WHERE u.id=? AND u.active=1`, id);
      const officeRoster = settings().officeRoster;
      const badPin = () => fail(officeRoster ? 'OFFICE_BAD_PIN' : 'BAD_PIN', officeRoster ? 'Employee code or PIN is incorrect.' : 'Name or PIN is incorrect.', 401);
      if (!row) return badPin();
      if (row.locked_until && String(row.locked_until) > new Date().toISOString()) fail('LOCKED', 'Too many attempts. Please try again in 15 minutes.', 429);
      const pinHash = String(row.pin_hash);
      if (!/^\d{4,6}$/.test(pin) || !checkPin(pin, pinHash)) {
        const failures = Number(row.failed) + 1;
        run('UPDATE users SET failed=?,locked_until=? WHERE id=? AND pin_hash=?', failures >= 5 ? 0 : failures, failures >= 5 ? new Date(Date.now() + 15 * 60_000).toISOString() : null, id, pinHash);
        return badPin();
      }
      const token = randomBytes(32).toString('base64url');
      const adminMode = Number(Boolean(row.can_admin));
      // Privileged accounts (super admin / administrators) get short-lived
      // sessions: 7 days instead of the standard 90, so a leaked or forgotten
      // admin session stops working sooner.
      const privileged = Boolean(row.can_admin) || row.role === 'ADMIN' || id === SUPER_ADMIN_CODE;
      const sessionMs = (privileged ? 7 : 90) * 86400_000;
      transaction(() => {
        if (!get('UPDATE users SET failed=0,locked_until=NULL WHERE id=? AND active=1 AND pin_hash=? RETURNING id', id, pinHash)) return badPin();
        run('INSERT INTO sessions(token_hash,user_id,created_at,expires_at,admin_mode) VALUES(?,?,?,?,?)', tokenHash(token), id, new Date().toISOString(), new Date(Date.now() + sessionMs).toISOString(), adminMode);
        run('DELETE FROM sessions WHERE user_id=? AND token_hash NOT IN (SELECT token_hash FROM sessions WHERE user_id=? ORDER BY created_at DESC LIMIT 5)', id, id);
      });
      return { token, maxAge: Math.floor(sessionMs / 1000), user: publicUser({ ...row, admin_mode: adminMode }) };
    },
    logout(token: string) { run('DELETE FROM sessions WHERE token_hash=?', tokenHash(token)); },
    phoneAlertKeys(generate: () => PushKeys): PushKeys {
      return transaction(() => {
        const keys = get('SELECT public_key,private_key FROM phone_alert_keys WHERE id=1');
        if (keys) return { publicKey: String(keys.public_key), privateKey: String(keys.private_key) };
        const pair = generate();
        run('INSERT INTO phone_alert_keys VALUES(1,?,?)', pair.publicKey, pair.privateKey);
        return pair;
      });
    },
    phoneAlertsEnabled(token: string) {
      return Boolean(get('SELECT endpoint FROM phone_subscriptions WHERE session_hash=?', tokenHash(token)));
    },
    savePhoneSubscription(token: string, subscription: PhoneSubscription, locale: Locale) {
      transaction(() => {
        const session = tokenHash(token);
        run('DELETE FROM phone_subscriptions WHERE session_hash=? OR endpoint=?', session, subscription.endpoint);
        run('INSERT INTO phone_subscriptions VALUES(?,?,?,?,?)', subscription.endpoint, session, subscription.keys.p256dh, subscription.keys.auth, locale);
      });
    },
    disablePhoneAlerts(token: string) {
      run('DELETE FROM phone_subscriptions WHERE session_hash=?', tokenHash(token));
    },
    forgetPhoneSubscription(endpoint: string, sessionHash: string) {
      run('DELETE FROM phone_subscriptions WHERE endpoint=? AND session_hash=?', endpoint, sessionHash);
    },
    phoneAlertRecipients(alert: PhoneAlert) {
      const job = get('SELECT * FROM requests WHERE id=?', alert.jobId);
      const config = settings();
      if (!config.officeRoster || !job) return [];
      if (alert.type === 'request' && (job.status !== 'REQUESTED' || !isServiceOpen(config))) return [];
      if (alert.type === 'handover' && job.handover_to !== alert.workerId) return [];
      if (alert.type === 'reassigned' && (job.runner_id !== alert.workerId || !ACTIVE.includes(job.status as Status))) return [];
      const role = job.kind === 'MENU' ? 'BUFFET' : 'CLEANER';
      const target = alert.type === 'request' ? null : alert.workerId;
      return all(`SELECT p.*,u.id AS worker_id FROM phone_subscriptions p
        JOIN sessions s ON s.token_hash=p.session_hash JOIN users u ON u.id=s.user_id
        WHERE s.expires_at>? AND s.admin_mode=0 AND u.active=1 AND u.must_change_pin=0 AND u.role=?
        AND (? IS NULL OR u.id=?)`, new Date().toISOString(), role, target, target)
        .filter(row => alert.type === 'reassigned' || !currentJob(String(row.worker_id)))
        .map(row => ({
          subscription: { endpoint: String(row.endpoint), keys: { p256dh: String(row.p256dh), auth: String(row.auth) } },
          locale: row.locale === 'ar' ? 'ar' as const : 'en' as const,
          kind: job.kind as Job['kind'],
          sessionHash: String(row.session_hash),
        }));
    },
    snapshot(user: User | null): Snapshot {
      const config = settings();
      const areaFromRow = (row: Row) => ({ id: String(row.id), nameEn: String(row.name_en), nameAr: String(row.name_ar), floor: row.floor === null ? null : Number(row.floor) });
      const areas = config.officeRoster && user?.role !== 'ADMIN'
        ? all('SELECT * FROM areas WHERE id=?', user?.areaId ?? null).map(areaFromRow)
        : all('SELECT * FROM areas ORDER BY floor,name_en').map(areaFromRow);
      const serviceOpen = isServiceOpen(config);
      if (user?.mustChangePin || (config.officeRoster && !user)) return { user, users: [], areas, menu: [], jobs: [], cleaningLogs: [], lastFullClean: null, settings: config, serviceOpen };
      const menu = all('SELECT * FROM menu ORDER BY rowid').map(row => ({ id: String(row.id), nameEn: String(row.name_en), nameAr: String(row.name_ar), category: row.category, icon: row.icon, available: Boolean(row.available), options: JSON.parse(String(row.options)) })) as MenuItem[];
      let users: User[];
      if (user?.role === 'ADMIN') users = all(`${usersWithLead} ORDER BY u.name`).map(publicUser);
      else if (config.officeRoster) users = all(`${usersWithLead} WHERE u.active=1 AND u.role=? AND u.role IN ('BUFFET','CLEANER') ORDER BY u.name`, user?.role ?? null).map(publicUser);
      else users = all('SELECT * FROM users WHERE active=1 ORDER BY name').map(publicUser);
      let rows: Row[] = [];
      if (user) {
        const filter = user.role === 'EMPLOYEE' ? "(r.user_id=? OR (r.kind='CLEANING' AND r.area_id=?))"
          : user.role === 'BUFFET' ? "r.kind='MENU'" : user.role === 'CLEANER' ? "r.kind='CLEANING'" : '1=1';
        const args = user.role === 'EMPLOYEE' ? [user.id, user.areaId] : [];
        const query = `SELECT r.*,u.name AS user_name,a.name_en AS area_name_en,a.name_ar AS area_name_ar,a.floor,s.name AS runner_name FROM requests r JOIN users u ON u.id=r.user_id JOIN areas a ON a.id=r.area_id LEFT JOIN users s ON s.id=r.runner_id WHERE ${filter}`;
        const activeStatuses = "('REQUESTED','ACCEPTED','ON_THE_WAY','IN_PROGRESS')";
        rows = [
          ...all(`${query} AND r.status IN ${activeStatuses} ORDER BY r.created_at DESC,r.number DESC`, ...args),
          ...all(`${query} AND r.status NOT IN ${activeStatuses} ORDER BY r.created_at DESC,r.number DESC LIMIT 200`, ...args),
        ];
      }
      const jobs = rows.map(row => ({ id: String(row.id), number: Number(row.number), kind: row.kind, userId: String(row.user_id), userName: String(row.user_name), areaId: String(row.area_id), areaNameEn: String(row.area_name_en), areaNameAr: String(row.area_name_ar), floor: row.floor === null ? null : Number(row.floor), runnerId: row.runner_id, runnerName: row.runner_name, status: row.status, items: JSON.parse(String(row.items)), customText: String(row.custom_text), note: String(row.note), cleaningType: row.cleaning_type, preferredAt: row.preferred_at, createdAt: String(row.created_at), updatedAt: String(row.updated_at), reason: String(row.reason), handoverTo: row.handover_to, handoverNote: String(row.handover_note) })) as Job[];
      const logQuery = 'SELECT l.*,u.name AS runner_name FROM cleaning_logs l JOIN users u ON u.id=l.runner_id';
      const latestFirst = 'ORDER BY l.cleaned_at DESC,l.rowid DESC';
      const logFromRow = (row: Row): CleaningLog => ({
        id: String(row.id),
        areaId: String(row.area_id),
        type: String(row.type),
        cleanedAt: String(row.cleaned_at),
        runnerName: String(row.runner_name),
      });
      const cleaningLogs = !user || user.role === 'BUFFET' ? [] : all(
        `${logQuery} ${user.role === 'EMPLOYEE' ? 'WHERE l.area_id=?' : ''} ${latestFirst} LIMIT 100`,
        ...(user.role === 'EMPLOYEE' ? [user.areaId] : []),
      ).map(logFromRow);
      const latestFull = user?.areaId && user.role !== 'BUFFET'
        ? get(`${logQuery} WHERE l.area_id=? AND l.type='FULL' ${latestFirst} LIMIT 1`, user.areaId)
        : undefined;
      return { user, users, areas, menu, jobs, cleaningLogs, lastFullClean: latestFull ? logFromRow(latestFull) : null, settings: config, serviceOpen };
    },
    act(userId: string, input: Record<string, unknown>, sessionToken?: string): Record<string, unknown> & { phoneAlert?: PhoneAlert } {
      return transaction(() => {
        const user = sessionToken === undefined ? userById(userId) : userForToken(sessionToken);
        if (!user || user.id !== userId) fail('UNAUTHENTICATED', 'Please sign in again.', 401);
        const action = text(input.action, 40, true);
        if (user.mustChangePin && action !== 'changePin') fail('CHANGE_PIN', 'Please change your temporary PIN first.', 403);
        const now = new Date().toISOString();
        const config = settings();
        if (action === 'setAdminMode') {
          if (!config.officeRoster || !sessionToken || !user.canAdmin) fail('FORBIDDEN', 'Administrator access is required.', 403);
          if (typeof input.enabled !== 'boolean') fail('INVALID_INPUT', 'Choose a work mode.');
          run('UPDATE sessions SET admin_mode=? WHERE token_hash=?', Number(input.enabled), tokenHash(sessionToken));
          return { user: userForToken(sessionToken) };
        }
        if (action === 'placeOrder' || action === 'requestCleaning') {
          if (config.officeRoster && user.role !== 'EMPLOYEE') fail('FORBIDDEN', 'Employee access is required to make a request.', 403);
          const reference = clientId(input.clientId);
          const previous = get('SELECT id,user_id FROM requests WHERE client_id=?', reference);
          if (previous) return previous.user_id === user.id ? { id: previous.id } : fail('INVALID_INPUT', 'Invalid request reference.');
          if ((action === 'placeOrder' || config.officeRoster) && !isServiceOpen(config, new Date(now))) fail('SERVICE_CLOSED', 'Requests are closed. Please try during service hours.');
          const areaId = areaFor(user);
          const id = randomUUID();
          if (action === 'placeOrder') {
            const rawItems = input.items ?? [];
            if (!Array.isArray(rawItems) || rawItems.length > 12) fail('INVALID_INPUT', 'Please check your order.');
            const items: Item[] = rawItems.map((entry: unknown) => {
              if (!entry || typeof entry !== 'object') fail('INVALID_INPUT', 'Please check your order.');
              const item = entry as Record<string, unknown>;
              const menu = get('SELECT * FROM menu WHERE id=? AND available=1', text(item.menuId, 80, true));
              if (!menu) fail('UNAVAILABLE', 'An item is unavailable. Please review your order.');
              const quantity = Number(item.quantity);
              if (!Number.isInteger(quantity) || quantity < 1 || quantity > 20) fail('INVALID_INPUT', 'Quantity must be between 1 and 20.');
              const allowed = JSON.parse(String(menu.options)) as Record<string, string[]>;
              const chosen = item.options as Record<string, unknown> | undefined;
              const options: Record<string, string> = {};
              for (const [key, values] of Object.entries(allowed)) {
                const option = chosen?.[key];
                if (typeof option !== 'string' || !values.includes(option)) fail('INVALID_INPUT', 'Please check the drink options.');
                options[key] = option;
              }
              return { menuId: String(menu.id), nameEn: String(menu.name_en), nameAr: String(menu.name_ar), quantity, options };
            });
            const custom = text(input.customText, 200);
            if (!items.length && !custom) fail('EMPTY_ORDER', 'Choose a drink or tell us what you need under Other.');
            run('INSERT INTO requests(id,client_id,kind,user_id,area_id,items,custom_text,note,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?)', id, reference, 'MENU', user.id, areaId, JSON.stringify(items), custom, text(input.note, 300), now, now);
          } else {
            const type = text(input.cleaningType, 30, true);
            if (!(CLEANING_TYPES as readonly string[]).includes(type)) fail('INVALID_INPUT', 'Please choose a cleaning type.');
            if (get("SELECT id FROM requests WHERE area_id=? AND kind='CLEANING' AND status IN ('REQUESTED','ACCEPTED','IN_PROGRESS')", areaId)) fail('CLEANING_ACTIVE', 'Your area already has an active cleaning request.', 409);
            const preferred = text(input.preferredAt, 40);
            if (preferred && !Number.isFinite(Date.parse(preferred))) fail('INVALID_INPUT', 'Please check the preferred time.');
            if (preferred && config.officeRoster && !isServiceOpen(config, new Date(preferred))) fail('PREFERRED_TIME_CLOSED', 'Choose a preferred time during service hours.');
            run('INSERT INTO requests(id,client_id,kind,user_id,area_id,note,cleaning_type,preferred_at,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?)', id, reference, 'CLEANING', user.id, areaId, text(input.note, 300), type, preferred ? new Date(preferred).toISOString() : null, now, now);
          }
          return { id, ...(config.officeRoster && { phoneAlert: { type: 'request' as const, jobId: id } }) };
        }
        if (['claim', 'advance', 'cancel', 'partial', 'unable', 'offerHandover', 'acceptHandover'].includes(action)) {
          const job = jobById(text(input.id, 80, true));
          const state = job.status as Status;
          const kind = job.kind as Job['kind'];
          const requireJobRole = (person: User) => {
            if (!handlesRequests(person.role, kind, config.officeRoster)) fail('FORBIDDEN', 'This request belongs to a different service team.', 403);
          };
          if (action === 'claim' || action === 'acceptHandover') {
            requireJobRole(user);
            if (currentJob(user.id)) fail('FINISH_CURRENT', 'Finish your current job before accepting another.', 409);
            if (action === 'acceptHandover') {
              if (job.handover_to !== user.id || !ACTIVE.includes(state) || state === 'REQUESTED') fail('ALREADY_TAKEN', 'This handover is no longer available.', 409);
              run('UPDATE requests SET runner_id=?,handover_to=NULL,updated_at=? WHERE id=?', user.id, now, String(job.id));
            } else {
              if (state !== 'REQUESTED') fail('ALREADY_TAKEN', 'Someone has already accepted this request.', 409);
              if (config.officeRoster && !isServiceOpen(config, new Date(now))) fail('SERVICE_CLOSED', 'Requests are closed. Please try during service hours.');
              if (!config.officeRoster && job.kind === 'CLEANING' && get("SELECT id FROM requests WHERE kind='MENU' AND status='REQUESTED'")) fail('DRINKS_FIRST', 'Please handle waiting menu requests before starting cleaning.', 409);
              run("UPDATE requests SET runner_id=?,status='ACCEPTED',updated_at=? WHERE id=? AND status='REQUESTED'", user.id, now, String(job.id));
            }
          } else if (action === 'cancel' && state === 'REQUESTED' && job.user_id === user.id) {
            run("UPDATE requests SET status='CANCELLED',reason=?,updated_at=? WHERE id=?", 'Cancelled by requester', now, String(job.id));
          } else {
            requireJobRole(user);
            if (job.runner_id !== user.id && user.role !== 'ADMIN') fail('FORBIDDEN', 'This request belongs to another staff member.', 403);
            if (action === 'advance') {
              const next = nextJobStatus(kind, input.expectedStatus);
              if (!next) fail('INVALID_STATE', 'This request cannot move to that step.', 409);
              if (state === next) return { id: job.id };
              if (state !== input.expectedStatus) fail('STALE_JOB', 'This request has already changed. Check its current status.', 409);
              if (ACTIVE.includes(next)) {
                run('UPDATE requests SET status=?,updated_at=? WHERE id=?', next, now, String(job.id));
              } else {
                run("UPDATE requests SET status=?,handover_note=CASE WHEN handover_to IS NULL THEN handover_note ELSE '' END,handover_to=NULL,updated_at=? WHERE id=?", next, now, String(job.id));
              }
              if (next === 'DONE') run('INSERT INTO cleaning_logs VALUES(?,?,?,?,?,?)', randomUUID(), String(job.id), String(job.area_id), String(job.runner_id), String(job.cleaning_type), now);
              return { id: job.id };
            }
            if (!ACTIVE.includes(state) || state === 'REQUESTED') fail('INVALID_STATE', 'This request is no longer active.', 409);
            if (action === 'offerHandover') {
              const recipient = userById(text(input.runnerId, 80, true));
              requireJobRole(recipient);
              if (recipient.mustChangePin) fail('CHANGE_PIN', 'This staff member must change their temporary PIN first.', 409);
              if (recipient.id === user.id) fail('INVALID_INPUT', 'Choose another staff member.');
              const note = text(input.reason, 300, true);
              if (job.handover_to === recipient.id && job.handover_note === note) return { id: job.id };
              run('UPDATE requests SET handover_to=?,handover_note=?,updated_at=? WHERE id=?', recipient.id, note, now, String(job.id));
              return { id: job.id, ...(config.officeRoster && { phoneAlert: { type: 'handover' as const, jobId: String(job.id), workerId: recipient.id } }) };
            } else {
              const next = action === 'partial' ? 'PARTIAL' : action === 'unable' ? 'UNABLE' : 'CANCELLED';
              run("UPDATE requests SET status=?,reason=?,handover_note=CASE WHEN handover_to IS NULL THEN handover_note ELSE '' END,handover_to=NULL,updated_at=? WHERE id=?", next, text(input.reason, 300, true), now, String(job.id));
            }
          }
          return { id: job.id };
        }
        if (action === 'changePin') {
          const current = text(input.currentPin, 6, true); const next = text(input.newPin, 6, true);
          const account = get('SELECT role,can_admin FROM users WHERE id=?', user.id);
          const privileged = user.id === SUPER_ADMIN_CODE || Boolean(account?.can_admin) || account?.role === 'ADMIN';
          if (!pinValidFor(next, privileged)) fail('PIN_RULES', privileged ? 'Administrators must use a 6-digit PIN, avoiding repeated or sequential numbers.' : 'Use 4–6 digits, avoiding repeated or sequential numbers.');
          if (current === next) fail('PIN_UNCHANGED', 'Choose a different PIN.');
          if (!checkPin(current, String(get('SELECT pin_hash FROM users WHERE id=?', user.id)?.pin_hash))) fail('BAD_PIN', 'Current PIN is incorrect.');
          run('UPDATE users SET pin_hash=?,must_change_pin=0 WHERE id=?', hashPin(next), user.id);
          if (sessionToken) run('DELETE FROM sessions WHERE user_id=? AND token_hash<>?', user.id, tokenHash(sessionToken));
          return {};
        }
        const menuLeadAction = config.officeRoster && user.isTeamLead && user.role === 'BUFFET' && ['toggleMenu', 'createMenu', 'updateMenu', 'deleteMenu'].includes(action);
        const cleaningLeadAction = config.officeRoster && user.isTeamLead && user.role === 'CLEANER' && action === 'recoverJob';
        if (!menuLeadAction && !cleaningLeadAction) requireAdmin(user);
        if (action === 'toggleMenu') {
          const id = text(input.id, 80, true);
          if (!get('SELECT id FROM menu WHERE id=?', id)) fail('NOT_FOUND', 'Item not found.', 404);
          run('UPDATE menu SET available=? WHERE id=?', input.available === true ? 1 : 0, id);
        } else if (action === 'deleteMenu') {
          run('DELETE FROM menu WHERE id=?', text(input.id, 80, true));
        } else if (action === 'createMenu' || action === 'updateMenu') {
          const id = action === 'createMenu' ? randomUUID() : text(input.id, 80, true);
          const item = action === 'updateMenu' ? get('SELECT * FROM menu WHERE id=?', id) ?? fail('NOT_FOUND', 'Item not found.', 404) : undefined;
          const category = input.category ?? item?.category ?? 'HOT';
          if (category !== 'HOT' && category !== 'COLD') fail('INVALID_INPUT', 'Choose a valid menu category.');
          const nameEn = text(input.nameEn ?? item?.name_en, 80, true);
          const nameAr = text(input.nameAr ?? item?.name_ar, 80, true);
          const icon = item?.category === category ? String(item.icon) : category === 'HOT' ? 'coffee' : 'juice';
          const options = item?.category === category ? String(item.options) : JSON.stringify(category === 'HOT'
            ? { sugar: ['sada', 'reeha', 'mazboot', 'zeyada'], milk: ['none', 'normal', 'extra'], temperature: ['hot'] }
            : { temperature: ['chilled', 'room'] });
          if (item) run('UPDATE menu SET name_en=?,name_ar=?,category=?,icon=?,options=? WHERE id=?', nameEn, nameAr, category, icon, options, id);
          else run('INSERT INTO menu(id,name_en,name_ar,category,icon,options) VALUES(?,?,?,?,?,?)', id, nameEn, nameAr, category, icon, options);
        } else if (action === 'createArea') {
          const floor = Number(input.floor);
          if (!Number.isInteger(floor) || floor < -5 || floor > 99) fail('INVALID_INPUT', 'Please check the floor number.');
          run('INSERT INTO areas VALUES(?,?,?,?)', randomUUID(), text(input.nameEn, 80, true), text(input.nameAr, 80, true), floor);
        } else if (action === 'createUser' || action === 'resetPin') {
          const generated = config.officeRoster && action === 'resetPin';
          const birthYearSetup = config.officeRoster && action === 'createUser';
          let pin: string;
          if (birthYearSetup) {
            if (!isBirthYear(input.birthYear)) fail('BIRTH_YEAR', 'Enter a valid four-digit birth year.');
            pin = input.birthYear;
          } else {
            pin = generated ? generateTemporaryPin() : text(input.pin, 6, true);
            if (!pinValid(pin)) fail('PIN_RULES', 'Use 4–6 digits, avoiding repeated or sequential numbers.');
          }
          if (action === 'resetPin') {
            const id = text(input.id, 80, true); userById(id);
            const targetRow = get('SELECT role,can_admin FROM users WHERE id=?', id);
            if (!generated && (id === SUPER_ADMIN_CODE || Boolean(targetRow?.can_admin) || targetRow?.role === 'ADMIN') && pin.length !== 6) fail('PIN_RULES', 'Administrators must use a 6-digit PIN, avoiding repeated or sequential numbers.');
            if (generated && id === user.id) fail('INVALID_INPUT', 'Change your own PIN from your profile.');
            if (generated) {
              const previous = String(get('SELECT pin_hash FROM users WHERE id=?', id)?.pin_hash);
              while (checkPin(pin, previous)) pin = generateTemporaryPin();
            }
            run('UPDATE users SET pin_hash=?,must_change_pin=1,failed=0,locked_until=NULL WHERE id=?', hashPin(pin), id);
            run('DELETE FROM sessions WHERE user_id=?', id);
            if (generated) return { temporaryPin: pin };
          } else {
            const role = text(input.role, 20) as Role;
            const roles: readonly Role[] = config.officeRoster ? OFFICE_ROLES : ['EMPLOYEE', 'RUNNER', 'ADMIN'];
            if (!roles.includes(role)) fail('INVALID_INPUT', 'Please choose a valid role.');
            const id = config.officeRoster ? text(input.code, 20, true) : randomUUID();
            if (config.officeRoster && !/^\d+$/.test(id)) fail('INVALID_INPUT', 'Enter a valid employee code.');
            if (get('SELECT id FROM users WHERE id=?', id)) fail('INVALID_INPUT', 'That employee code already has an account.', 409);
            const areaId = text(input.areaId, 80, true);
            if (!get('SELECT id FROM areas WHERE id=?', areaId)) fail('NO_AREA', 'Please choose an area.');
            if (config.officeRoster && (input.canAdmin === true || id === SUPER_ADMIN_CODE)) fail('PROTECTED_ADMIN', 'Employee code 50 is reserved for the sole super admin.', 403);
            if (!birthYearSetup && role === 'ADMIN' && pin.length !== 6) fail('PIN_RULES', 'Administrators must use a 6-digit PIN, avoiding repeated or sequential numbers.');
            run('INSERT INTO users(id,name,role,area_id,pin_hash,must_change_pin) VALUES(?,?,?,?,?,?)', id, text(input.name, 80, true), role, areaId, hashPin(pin), Number(!birthYearSetup));
          }
        } else if (action === 'setTeamLead' && config.officeRoster) {
          const role = input.role;
          if (role !== 'BUFFET' && role !== 'CLEANER') fail('INVALID_INPUT', 'Choose a service team.');
          if (typeof input.id !== 'string') fail('INVALID_INPUT', 'Choose a team lead or clear the assignment.');
          const id = text(input.id, 80);
          if (id) {
            if (!get('SELECT id FROM users WHERE id=? AND role=? AND active=1', id, role)) fail('INVALID_TEAM_LEAD', 'Choose an active member of the selected team.');
            run('INSERT INTO team_leads(role,user_id) VALUES(?,?) ON CONFLICT(role) DO UPDATE SET user_id=excluded.user_id', role, id);
          } else {
            run('DELETE FROM team_leads WHERE role=?', role);
          }
        } else if (action === 'updateUserAccess' && config.officeRoster) {
          const id = text(input.id, 80, true);
          const roles: readonly Role[] = OFFICE_ROLES;
          const role = text(input.role, 20, true) as Role;
          if (!roles.includes(role)) fail('INVALID_INPUT', 'Choose a valid work role.');
          if (id === SUPER_ADMIN_CODE || input.canAdmin === true) fail('PROTECTED_ADMIN', 'Employee code 50 is reserved for the sole super admin.', 403);
          const target = get('SELECT * FROM users WHERE id=?', id) ?? fail('NOT_FOUND', 'User not found.', 404);
          if (target.role !== role) {
            if (currentJob(id)) fail('ACTIVE_ROLE_CHANGE', 'Finish or hand over the active job before changing this role.', 409);
            run("UPDATE requests SET handover_to=NULL,handover_note='',updated_at=? WHERE handover_to=?", now, id);
            run('DELETE FROM team_leads WHERE user_id=?', id);
            run('UPDATE users SET role=? WHERE id=?', role, id);
          }
        } else if (action === 'recoverJob' && config.officeRoster) {
          const id = text(input.id, 80, true);
          const job = jobById(id);
          if (cleaningLeadAction && job.kind !== 'CLEANING') fail('FORBIDDEN', 'Cleaning leads manage cleaning work only.', 403);
          const owner = text(input.expectedOwnerId, 80, true);
          if (job.runner_id !== owner || !ACTIVE.includes(job.status as Status) || job.status === 'REQUESTED') {
            fail('STALE_JOB', 'This request has already changed. Check its current status.', 409);
          }
          const recipient = userById(text(input.runnerId, 80, true));
          if (recipient.id === owner || recipient.mustChangePin || !handlesRequests(recipient.role, job.kind as Job['kind'], true)) {
            fail('INVALID_INPUT', 'Choose a staff member from the same team who is ready to work.');
          }
          if (currentJob(recipient.id)) fail('RECIPIENT_BUSY', 'This staff member already has an active job.', 409);
          const reason = text(input.reason, 300, true);
          const recoveryNote = `${user.name} — ${reason}`;
          run('UPDATE requests SET runner_id=?,handover_to=NULL,handover_note=?,updated_at=? WHERE id=?', recipient.id, recoveryNote, now, id);
          return { id, phoneAlert: { type: 'reassigned', jobId: id, workerId: recipient.id } };
        } else if (action === 'toggleUser') {
          const id = text(input.id, 80, true); const row = get('SELECT * FROM users WHERE id=?', id) ?? fail('NOT_FOUND', 'User not found.', 404);
          if (input.active !== true && row.active) {
            if (row.role === 'ADMIN' || row.can_admin) keepAnotherAdmin(id);
            if (config.officeRoster && currentJob(id)) fail('ACTIVE_DEACTIVATION', 'Reassign or finish the active job before deactivating this person.', 409);
            run("UPDATE requests SET handover_to=NULL,handover_note='',updated_at=? WHERE handover_to=?", now, id);
          }
          run('UPDATE users SET active=? WHERE id=?', input.active === true ? 1 : 0, id);
          if (input.active !== true) {
            run('DELETE FROM sessions WHERE user_id=?', id);
            run('DELETE FROM team_leads WHERE user_id=?', id);
          }
        } else if (action === 'revokeSessions') {
          run('DELETE FROM sessions WHERE user_id=?', text(input.id, 80, true));
        } else if (action === 'updateSettings') {
          const timezone = text(input.timezone, 80, true);
          try { new Intl.DateTimeFormat('en', { timeZone: timezone }).format(); } catch { fail('INVALID_INPUT', 'Please use a valid timezone.'); }
          const start = text(input.start, 5, true); const end = text(input.end, 5, true);
          if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(start) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(end)) fail('INVALID_INPUT', 'Please check service hours.');
          if (!Array.isArray(input.days) || input.days.some(day => !Number.isInteger(day) || day < 0 || day > 6)) fail('INVALID_INPUT', 'Please choose valid service days.');
          if (!['OPEN', 'SCHEDULE', 'CLOSED'].includes(String(input.serviceMode))) fail('INVALID_INPUT', 'Please choose a service mode.');
          run('UPDATE settings SET value=? WHERE id=1', JSON.stringify({ ...config, officeName: text(input.officeName, 60, true), serviceMode: input.serviceMode, timezone, start, end, days: [...new Set(input.days)] }));
        } else fail('INVALID_ACTION', 'Unknown action.');
        return {};
      });
    },
  };
}
