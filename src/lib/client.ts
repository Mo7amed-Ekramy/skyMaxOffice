export const REVIEW_MODE = process.env.NEXT_PUBLIC_REVIEW_MODE === '1';
export function createRequestId() {
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), byte => byte.toString(16).padStart(2, '0')).join('');
}

export function asciiDigits(value: string) {
  return value.replace(/[٠-٩۰-۹]/g, digit => String(digit.charCodeAt(0) - (digit >= '۰' ? 0x06f0 : 0x0660))).replace(/\D/g, '');
}

export async function snapshotResponse() {
  if (REVIEW_MODE) return Response.json(await (await import('./review-store')).reviewSnapshot());
  return fetch('/api/snapshot', { cache: 'no-store' });
}
export async function actionResponse(input: Record<string, unknown>) {
  if (REVIEW_MODE) return (await import('./review-store')).reviewAction(input);
  return fetch('/api/action', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(input) });
}
