import { NextRequest, NextResponse } from 'next/server';
import { requireUser, store } from '@/lib/server';
import { AppError } from '@/lib/store';
import { getPhoneAlertKeys, phoneSubscription } from '@/lib/phone-alerts';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const response = (data: object, status = 200) => NextResponse.json(data, { status, headers: { 'Cache-Control': 'no-store' } });

async function session(request: NextRequest) {
  const user = await requireUser(request);
  if (!(await (await store()).settings()).officeRoster || user.mustChangePin || (user.role !== 'BUFFET' && user.role !== 'CLEANER')) {
    throw new AppError('FORBIDDEN', 'Phone alerts are available in Staff mode.', 403);
  }
  return request.cookies.get('ods_session')!.value;
}

function failed(error: unknown) {
  if (error instanceof AppError) return response({ error: error.message, code: error.code }, error.status);
  return response({ error: 'Could not update phone alerts.' }, 500);
}

export async function GET(request: NextRequest) {
  try {
    const token = await session(request);
    return response({ publicKey: (await getPhoneAlertKeys()).publicKey, enabled: await (await store()).phoneAlertsEnabled(token) });
  } catch (error) { return failed(error); }
}

export async function POST(request: NextRequest) {
  try {
    const origin = request.headers.get('origin');
    if (origin && new URL(origin).host !== request.headers.get('host')) return response({ error: 'Invalid request origin.' }, 403);
    const raw = await request.text();
    if (Buffer.byteLength(raw) > 4096) return response({ error: 'Invalid phone subscription.' }, 413);
    let input: { enabled?: unknown; subscription?: unknown; locale?: unknown } | null;
    try { input = JSON.parse(raw); } catch { return response({ error: 'Invalid phone subscription.' }, 400); }
    const token = await session(request);
    if (input?.enabled === false) {
      await (await store()).disablePhoneAlerts(token);
      return response({ enabled: false });
    }
    const subscription = input?.enabled === true && phoneSubscription(input.subscription);
    if (!subscription) return response({ error: 'Invalid phone subscription.' }, 400);
    await getPhoneAlertKeys();
    await (await store()).savePhoneSubscription(token, subscription, input?.locale === 'ar' ? 'ar' : 'en');
    return response({ enabled: true });
  } catch (error) { return failed(error); }
}
