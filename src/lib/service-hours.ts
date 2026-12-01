import type { Settings } from './types.ts';

export function isServiceOpen(settings: Settings, now = new Date()): boolean {
  if (settings.serviceMode !== 'SCHEDULE') return settings.serviceMode === 'OPEN';
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: settings.timezone, weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(now);
  const value = (key: string) => parts.find(part => part.type === key)?.value ?? '';
  const day = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(value('weekday'));
  const clock = `${value('hour')}:${value('minute')}`;
  if (settings.end <= settings.start) return (clock >= settings.start && settings.days.includes(day)) || (clock < settings.end && settings.days.includes((day + 6) % 7));
  return settings.days.includes(day) && clock >= settings.start && clock < settings.end;
}

export function officeTimeToDate(value: string, timeZone: string): Date | null {
  const local = Date.parse(value + ':00Z');
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value) || !Number.isFinite(local)) return null;
  const formatter = new Intl.DateTimeFormat('sv-SE', { timeZone, dateStyle: 'short', timeStyle: 'short' });
  const localText = (timestamp: number) => formatter.format(new Date(timestamp)).replace(' ', 'T');
  const offset = (timestamp: number) => Date.parse(localText(timestamp) + ':00Z') - timestamp;
  let utc = local - offset(local);
  if (localText(utc) !== value) utc = local - offset(utc);
  return localText(utc) === value ? new Date(utc) : null;
}

export function nextServiceOpening(settings: Settings, now = new Date()): Date | null {
  if (settings.serviceMode !== 'SCHEDULE' || !settings.days.length || isServiceOpen(settings, now)) return null;
  const { timezone, start, days } = settings;
  const localDate = new Intl.DateTimeFormat('sv-SE', { timeZone: timezone, dateStyle: 'short' }).format(now);
  const day = new Date(localDate + 'T00:00:00Z');
  for (let offset = 0; offset <= 7; offset++, day.setUTCDate(day.getUTCDate() + 1)) {
    if (!days.includes(day.getUTCDay())) continue;
    const startTime = day.toISOString().slice(0, 10) + 'T' + start;
    let opening = officeTimeToDate(startTime, timezone);
    if (!opening) {
      // If the configured start falls in a clock change, use the first valid minute on that date.
      const localStart = new Date(startTime + ':00Z');
      while (!opening && localStart.getUTCDate() === day.getUTCDate()) {
        localStart.setUTCMinutes(localStart.getUTCMinutes() + 1);
        if (localStart.getUTCDate() === day.getUTCDate()) opening = officeTimeToDate(localStart.toISOString().slice(0, 16), timezone);
      }
    }
    if (opening && opening > now && isServiceOpen(settings, opening)) return opening;
  }
  return null;
}
