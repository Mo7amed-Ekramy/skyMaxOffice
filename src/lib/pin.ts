import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';

export function isBirthYear(value: unknown): value is string {
  return typeof value === 'string' && /^[1-9]\d{3}$/.test(value) && Number(value) <= new Date().getFullYear();
}

export function pinValid(pin: string) {
  return /^\d{4,6}$/.test(pin) && !/^(\d)\1+$/.test(pin) && !'0123456789'.includes(pin) && !'9876543210'.includes(pin);
}

export function pinValidFor(pin: string, privileged: boolean) {
  return pinValid(pin) && (!privileged || pin.length === 6);
}

export function hashPin(pin: string) {
  const salt = randomBytes(16).toString('hex');
  return `${salt}:${scryptSync(pin, salt, 32).toString('hex')}`;
}

export function checkPin(pin: string, encoded: string) {
  const [salt, hash] = encoded.split(':');
  return timingSafeEqual(scryptSync(pin, salt, 32), Buffer.from(hash, 'hex'));
}
