// Only used by the static manager preview. This is a sample-data simulation,
// not server authentication or a shared office database.
import seed from './review-seed.json';
import { ACTIVE, CLEANING_TYPES, nextJobStatus } from './types.ts';
import { isServiceOpen } from './service-hours.ts';
import type { Snapshot, User, Job, Item, Role, Settings } from './types.ts';

export const REVIEW_EVENT = 'office-review-change';
const DATA_KEY = 'skymax-review-v1';
const SESSION_KEY = 'skymax-review-session-v1';
type Account = { pin: string; revision: number };
type State = { version: 1; epoch: string; snapshot: Snapshot; accounts: Record<string, Account>; references: Record<string, { id: string; userId: string }>; nextNumber: number };
class ReviewError extends Error { constructor(public code: string, message: string, public status = 400) { super(message); } }
function fail(code: string, message: string, status = 400): never { throw new ReviewError(code, message, status); }
const text = (value: unknown, max: number, required = false) => {
  if (value != null && typeof value !== 'string') fail('INVALID_INPUT', 'Please check the form.');
  const result = String(value ?? '').trim();
  if (result.length > max || (required && !result)) fail('INVALID_INPUT', `Please enter between 1 and ${max} characters.`);
  return result;
};
const pinValid = (pin: string) => /^\d{4,6}$/.test(pin) && !/^(\d)\1+$/.test(pin) && !'0123456789'.includes(pin) && !'9876543210'.includes(pin);
function fresh(): State {
  const snapshot = { ...structuredClone(seed), lastFullClean: null } as Snapshot;
  // Keep the example history and waiting time relative to the visit.
  const newest = Math.max(...snapshot.jobs.map(job => Date.parse(job.createdAt)));
  const shift = Date.now() - newest - 5 * 60_000;
  const shiftDate = (value: string) => new Date(Date.parse(value) + shift).toISOString();
  for (const job of snapshot.jobs) { job.createdAt = shiftDate(job.createdAt); job.updatedAt = shiftDate(job.updatedAt); }
  for (const log of snapshot.cleaningLogs) log.cleanedAt = shiftDate(log.cleanedAt);
  snapshot.user = null;
  return { version: 1, epoch: crypto.randomUUID(), snapshot, accounts: Object.fromEntries(snapshot.users.map(user => [user.id, { pin: '246810', revision: 0 }])), references: {}, nextNumber: Math.max(0, ...snapshot.jobs.map(job => job.number)) + 1 };
}
function read(): State {
  const raw = localStorage.getItem(DATA_KEY);
  if (!raw) return fresh();
  const state = JSON.parse(raw) as State;
  if (state.version !== 1 || !state.snapshot || !state.accounts) fail('INVALID_INPUT', 'Reset the demo to restore its sample data.');
  return state;
}
function current(state: State): User | null {
  const raw = sessionStorage.getItem(SESSION_KEY);
  if (!raw) return null;
  const session = JSON.parse(raw) as { id: string; epoch: string; revision: number };
  return state.epoch === session.epoch && state.accounts[session.id]?.revision === session.revision ? state.snapshot.users.find(user => user.id === session.id && user.active) ?? null : null;
}
function write(state: State) { localStorage.setItem(DATA_KEY, JSON.stringify(state)); window.dispatchEvent(new Event(REVIEW_EVENT)); }
async function locked<T>(work: () => T): Promise<T> {
  if (!navigator.locks) fail('INVALID_INPUT', 'Open the review in a current browser over HTTPS.');
  return navigator.locks.request(DATA_KEY, work);
}
export async function reviewSnapshot(): Promise<Snapshot> {
  return locked(() => {
    const state = read();
    if (!localStorage.getItem(DATA_KEY)) write(state);
    const user = current(state); const data = structuredClone(state.snapshot);
    data.user = user; data.serviceOpen = isServiceOpen(data.settings);
    if (user?.role !== 'ADMIN') data.users = data.users.filter(person => person.active);
    if (!user) { data.jobs = []; data.cleaningLogs = []; }
    else if (user.role === 'EMPLOYEE') {
      data.jobs = data.jobs.filter(job => job.userId === user.id || (job.kind === 'CLEANING' && job.areaId === user.areaId));
      data.cleaningLogs = data.cleaningLogs.filter(log => log.areaId === user.areaId);
    }
    data.jobs.sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
    data.cleaningLogs.sort((a, b) => Date.parse(b.cleanedAt) - Date.parse(a.cleanedAt));
    data.lastFullClean = data.cleaningLogs.find(log => log.areaId === user?.areaId && log.type === 'FULL') ?? null;
    return data;
  });
}
export async function resetReview() { return locked(() => { const state = fresh(); sessionStorage.removeItem(SESSION_KEY); write(state); }); }

function act(state: State, user: User, input: Record<string, unknown>): Record<string, unknown> {
  const data = state.snapshot; const action = text(input.action, 40, true); const now = new Date().toISOString();
  const staff = (person = user) => { if (person.role === 'EMPLOYEE') fail('FORBIDDEN', 'Staff access is required.', 403); };
  const person = (id: string) => data.users.find(value => value.id === id && value.active) ?? fail('UNAUTHENTICATED', 'Please sign in again.', 401);
  const currentJob = (id: string) => data.jobs.find(job => job.runnerId === id && ACTIVE.includes(job.status) && job.status !== 'REQUESTED');
  if (user.mustChangePin && action !== 'changePin') fail('CHANGE_PIN', 'Please change your temporary PIN first.', 403);
  if (action === 'placeOrder' || action === 'requestCleaning') {
    const reference = text(input.clientId, 80, true);
    if (!/^[a-zA-Z0-9-]{8,80}$/.test(reference)) fail('INVALID_INPUT', 'Invalid request reference.');
    const previous = state.references[reference];
    if (previous) return previous.userId === user.id ? { id: previous.id } : fail('INVALID_INPUT', 'Invalid request reference.');
    const area = data.areas.find(value => value.id === user.areaId) ?? fail('NO_AREA', 'Ask your administrator to assign your office.');
    const job: Job = { id: crypto.randomUUID(), number: state.nextNumber, kind: action === 'placeOrder' ? 'MENU' : 'CLEANING', userId: user.id, userName: user.name, areaId: area.id, areaNameEn: area.nameEn, areaNameAr: area.nameAr, floor: area.floor, runnerId: null, runnerName: null, status: 'REQUESTED', items: [], customText: '', note: text(input.note, 300), cleaningType: null, preferredAt: null, createdAt: now, updatedAt: now, reason: '', handoverTo: null, handoverNote: '' };
    if (action === 'placeOrder') {
      if (!isServiceOpen(data.settings)) fail('SERVICE_CLOSED', 'Menu requests are closed.');
      const rawItems = input.items ?? [];
      if (!Array.isArray(rawItems) || rawItems.length > 12) fail('INVALID_INPUT', 'Please check your order.');
      job.items = rawItems.map((entry: unknown): Item => {
        if (!entry || typeof entry !== 'object') fail('INVALID_INPUT', 'Please check your order.');
        const item = entry as Record<string, unknown>;
        const menu = data.menu.find(value => value.id === text(item.menuId, 80, true) && value.available) ?? fail('UNAVAILABLE', 'An item is unavailable. Please review your order.');
        const quantity = Number(item.quantity);
        if (!Number.isInteger(quantity) || quantity < 1 || quantity > 20) fail('INVALID_INPUT', 'Quantity must be between 1 and 20.');
        const chosen = item.options as Record<string, unknown> | undefined; const options: Record<string, string> = {};
        for (const [key, values] of Object.entries(menu.options)) {
          const value = chosen?.[key];
          if (typeof value !== 'string' || !values.includes(value)) fail('INVALID_INPUT', 'Please check the drink options.');
          options[key] = value;
        }
        return { menuId: menu.id, nameEn: menu.nameEn, nameAr: menu.nameAr, quantity, options };
      });
      job.customText = text(input.customText, 200);
      if (!job.items.length && !job.customText) fail('EMPTY_ORDER', 'Choose a drink or tell us what you need under Other.');
    } else {
      const type = text(input.cleaningType, 30, true);
      if (!(CLEANING_TYPES as readonly string[]).includes(type)) fail('INVALID_INPUT', 'Please choose a cleaning type.');
      if (data.jobs.some(value => value.kind === 'CLEANING' && value.areaId === area.id && ACTIVE.includes(value.status))) fail('CLEANING_ACTIVE', 'Your area already has an active cleaning request.', 409);
      const preferred = text(input.preferredAt, 40);
      if (preferred && !Number.isFinite(Date.parse(preferred))) fail('INVALID_INPUT', 'Please check the preferred time.');
      job.cleaningType = type; job.preferredAt = preferred ? new Date(preferred).toISOString() : null;
    }
    state.nextNumber++; data.jobs.push(job); state.references[reference] = { id: job.id, userId: user.id }; return { id: job.id };
  }
  if (['claim', 'advance', 'cancel', 'partial', 'unable', 'offerHandover', 'acceptHandover'].includes(action)) {
    const job = data.jobs.find(value => value.id === text(input.id, 80, true)) ?? fail('NOT_FOUND', 'Request not found.', 404);
    if (action === 'claim' || action === 'acceptHandover') {
      staff(); if (currentJob(user.id)) fail('FINISH_CURRENT', 'Finish your current job before accepting another.', 409);
      if (action === 'acceptHandover') {
        if (job.handoverTo !== user.id || !ACTIVE.includes(job.status) || job.status === 'REQUESTED') fail('ALREADY_TAKEN', 'This handover is no longer available.', 409);
        job.handoverTo = null;
      } else {
        if (job.status !== 'REQUESTED') fail('ALREADY_TAKEN', 'Someone has already accepted this request.', 409);
        if (job.kind === 'CLEANING' && data.jobs.some(value => value.kind === 'MENU' && value.status === 'REQUESTED')) fail('DRINKS_FIRST', 'Please handle waiting menu requests first.', 409);
        job.status = 'ACCEPTED';
      }
      job.runnerId = user.id; job.runnerName = user.name;
    } else if (action === 'cancel' && job.status === 'REQUESTED' && job.userId === user.id) job.status = 'CANCELLED';
    else {
      staff(); if (job.runnerId !== user.id && user.role !== 'ADMIN') fail('FORBIDDEN', 'This request belongs to another staff member.', 403);
      const next = action === 'advance' ? nextJobStatus(job.kind, input.expectedStatus) : undefined;
      if (next && job.status === next) return { id: job.id };
      if (!ACTIVE.includes(job.status) || job.status === 'REQUESTED') fail('INVALID_STATE', 'This request is not active.', 409);
      if (action === 'offerHandover') {
        const recipient = person(text(input.runnerId, 80, true)); staff(recipient);
        if (recipient.id === user.id) fail('INVALID_INPUT', 'Choose another staff member.');
        job.handoverNote = text(input.reason, 300, true); job.handoverTo = recipient.id;
      } else if (action === 'advance') {
        if (!next) fail('INVALID_STATE', 'This request cannot move to that step.', 409);
        if (job.status !== input.expectedStatus) fail('STALE_JOB', 'This request has already changed. Check its current status.', 409);
        job.status = next;
        if (!ACTIVE.includes(next) && job.handoverTo) { job.handoverTo = null; job.handoverNote = ''; }
        if (next === 'DONE') data.cleaningLogs.push({ id: crypto.randomUUID(), areaId: job.areaId, type: job.cleaningType!, cleanedAt: now, runnerName: job.runnerName! });
      } else {
        job.reason = text(input.reason, 300, true); job.status = action === 'partial' ? 'PARTIAL' : action === 'unable' ? 'UNABLE' : 'CANCELLED'; job.handoverTo = null;
      }
    }
    job.updatedAt = now; return { id: job.id };
  }
  if (action === 'changePin') {
    const account = state.accounts[user.id];
    if (text(input.currentPin, 6, true) !== account.pin) fail('BAD_PIN', 'Current PIN is incorrect.');
    const next = text(input.newPin, 6, true); if (!pinValid(next)) fail('PIN_RULES', 'Use 4–6 digits, avoiding repeated or sequential numbers.');
    account.pin = next; user.mustChangePin = false; return {};
  }
  if (user.role !== 'ADMIN') fail('FORBIDDEN', 'Administrator access is required.', 403);
  if (action === 'toggleMenu') {
    const menu = data.menu.find(value => value.id === text(input.id, 80, true)) ?? fail('NOT_FOUND', 'Item not found.', 404); menu.available = input.available === true;
  } else if (action === 'deleteMenu') {
    const id = text(input.id, 80, true);
    data.menu = data.menu.filter(item => item.id !== id);
  } else if (action === 'createMenu') {
    const category = input.category === 'COLD' ? 'COLD' : 'HOT';
    data.menu.push({ id: crypto.randomUUID(), nameEn: text(input.nameEn, 80, true), nameAr: text(input.nameAr, 80, true), category, icon: category === 'HOT' ? 'coffee' : 'juice', available: true, options: category === 'HOT' ? { sugar: ['sada', 'reeha', 'mazboot', 'zeyada'], milk: ['none', 'normal', 'extra'], temperature: ['hot'] } : { temperature: ['chilled', 'room'] } });
  } else if (action === 'createArea') {
    const floor = Number(input.floor); if (!Number.isInteger(floor) || floor < -5 || floor > 99) fail('INVALID_INPUT', 'Please check the floor number.');
    data.areas.push({ id: crypto.randomUUID(), nameEn: text(input.nameEn, 80, true), nameAr: text(input.nameAr, 80, true), floor });
  } else if (action === 'createUser' || action === 'resetPin') {
    const pin = text(input.pin, 6, true); if (!pinValid(pin)) fail('PIN_RULES', 'Use 4–6 digits, avoiding repeated or sequential numbers.');
    if (action === 'resetPin') {
      const target = person(text(input.id, 80, true)); target.mustChangePin = true;
      state.accounts[target.id] = { pin, revision: state.accounts[target.id].revision + 1 };
    } else {
      const role = text(input.role, 20) as Role;
      if (!['EMPLOYEE', 'RUNNER', 'ADMIN'].includes(role)) fail('INVALID_INPUT', 'Please choose a valid role.');
      const areaId = text(input.areaId, 80, true);
      if (!data.areas.some(area => area.id === areaId)) fail('NO_AREA', 'Please choose an area.');
      const id = crypto.randomUUID(); data.users.push({ id, name: text(input.name, 80, true), role, areaId, active: true, mustChangePin: true }); state.accounts[id] = { pin, revision: 0 };
    }
  } else if (action === 'toggleUser' || action === 'revokeSessions') {
    const target = data.users.find(value => value.id === text(input.id, 80, true)) ?? fail('NOT_FOUND', 'User not found.', 404);
    if (action === 'toggleUser') {
      if (input.active !== true && target.role === 'ADMIN' && data.users.filter(value => value.active && value.role === 'ADMIN').length <= 1) fail('LAST_ADMIN', 'Keep at least one active administrator.');
      target.active = input.active === true;
    }
    if (action === 'revokeSessions' || !target.active) state.accounts[target.id].revision++;
  } else if (action === 'updateSettings') {
    const timezone = text(input.timezone, 80, true);
    try { new Intl.DateTimeFormat('en', { timeZone: timezone }).format(); } catch { fail('INVALID_INPUT', 'Please use a valid timezone.'); }
    const start = text(input.start, 5, true); const end = text(input.end, 5, true);
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(start) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(end)) fail('INVALID_INPUT', 'Please check service hours.');
    if (!Array.isArray(input.days) || input.days.some(day => !Number.isInteger(day) || day < 0 || day > 6)) fail('INVALID_INPUT', 'Please choose valid service days.');
    if (!['OPEN', 'SCHEDULE', 'CLOSED'].includes(String(input.serviceMode))) fail('INVALID_INPUT', 'Please choose a service mode.');
    data.settings = { officeName: text(input.officeName, 60, true), serviceMode: input.serviceMode as Settings['serviceMode'], timezone, start, end, days: [...new Set(input.days as number[])] };
  } else fail('INVALID_ACTION', 'Unknown action.');
  return {};
}

export async function reviewAction(input: Record<string, unknown>): Promise<Response> {
  try {
    return await locked(() => {
      const state = read(); let result: Record<string, unknown>;
      if (input.action === 'login') {
        const user = state.snapshot.users.find(value => value.id === text(input.userId, 80) && value.active);
        if (!user || !/^\d{4,6}$/.test(String(input.pin)) || state.accounts[user.id].pin !== input.pin) fail('BAD_PIN', 'Name or PIN is incorrect.', 401);
        sessionStorage.setItem(SESSION_KEY, JSON.stringify({ id: user.id, epoch: state.epoch, revision: state.accounts[user.id].revision })); result = { user };
      } else if (input.action === 'logout') { sessionStorage.removeItem(SESSION_KEY); result = { ok: true }; }
      else result = act(state, current(state) ?? fail('UNAUTHENTICATED', 'Please sign in again.', 401), input);
      write(state); return Response.json(result);
    });
  } catch (error) {
    return Response.json({ code: error instanceof ReviewError ? error.code : 'INTERNAL', error: error instanceof Error ? error.message : 'The browser could not save the demo.' }, { status: error instanceof ReviewError ? error.status : 500 });
  }
}
