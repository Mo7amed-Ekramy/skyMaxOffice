import { after, NextRequest, NextResponse } from 'next/server';
import { store, events, requireUser } from '@/lib/server';
import { AppError } from '@/lib/store';
import { sendPhoneAlert } from '@/lib/phone-alerts';
export const runtime = 'nodejs';

export async function POST(request: NextRequest) {
  try {
    const origin = request.headers.get('origin');
    if (origin && new URL(origin).host !== request.headers.get('host')) throw new AppError('FORBIDDEN', 'Invalid request origin.', 403);
    const raw = await request.text();
    if (Buffer.byteLength(raw) > 32_768) throw new AppError('INVALID_INPUT', 'Request is too large.', 413);
    let input: Record<string, unknown>;
    try { input = JSON.parse(raw); } catch { throw new AppError('INVALID_INPUT', 'Please check the form.'); }
    if (!input || typeof input !== 'object' || Array.isArray(input)) throw new AppError('INVALID_INPUT', 'Please check the form.');
    const db = await store();
    if (input.action === 'login') {
      const result = await db.login(String(input.userId ?? ''), String(input.pin ?? ''));
      const response = NextResponse.json({ user: result.user });
      response.cookies.set('ods_session', result.token, { httpOnly: true, sameSite: 'lax', secure: request.nextUrl.protocol === 'https:', path: '/', maxAge: result.maxAge });
      return response;
    }
    if (input.action === 'logout') {
      await db.logout(request.cookies.get('ods_session')?.value ?? '');
      const response = NextResponse.json({ ok: true }); response.cookies.delete('ods_session'); return response;
    }
    const { phoneAlert, ...result } = await db.act((await requireUser(request)).id, input, request.cookies.get('ods_session')?.value);
    events().emit('change');
    if (phoneAlert) after(() => sendPhoneAlert(phoneAlert));
    return NextResponse.json(result, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    if (error instanceof AppError) return NextResponse.json({ error: error.message, code: error.code }, { status: error.status });
    console.error('Office action failed:', error instanceof Error ? error.message : 'Unknown error');
    return NextResponse.json({ error: 'Something went wrong. Please try again.', code: 'INTERNAL' }, { status: 500 });
  }
}
