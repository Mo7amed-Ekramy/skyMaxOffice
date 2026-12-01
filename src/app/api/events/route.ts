import { NextRequest } from 'next/server';
import { store, events, requireUser } from '@/lib/server';
import { AppError } from '@/lib/store';
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export async function GET(request: NextRequest) {
  try {
    if ((await requireUser(request)).mustChangePin) return Response.json({ error: 'Please change your temporary PIN first.' }, { status: 403 });
  } catch (error) { return Response.json({ error: (error as AppError).message }, { status: 401 }); }
  const token = request.cookies.get('ods_session')?.value ?? '';
  const encoder = new TextEncoder();
  let clean = () => {};
  const stream = new ReadableStream({
    start(controller) {
      let closed = false;
      const send = (message: string) => { if (!closed) controller.enqueue(encoder.encode(message)); };
      const changed = () => send('data: changed\n\n');
      const heartbeat = setInterval(async () => { const db = await store(); if (!(await db.userForToken(token))) clean(); else send(': heartbeat\n\n'); }, 15_000);
      clean = () => { if (closed) return; closed = true; clearInterval(heartbeat); events().off('change', changed); request.signal.removeEventListener('abort', clean); try { controller.close(); } catch {} };
      events().on('change', changed);
      request.signal.addEventListener('abort', clean);
      send(': connected\n\n');
    },
    cancel() { clean(); },
  });
  return new Response(stream, { headers: { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache, no-transform', 'X-Accel-Buffering': 'no' } });
}
