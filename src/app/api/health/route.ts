import { NextResponse } from 'next/server';
import { store } from '@/lib/server';
export const dynamic = 'force-dynamic';
export async function GET() { return NextResponse.json({ status: (await (await store()).health()) ? 'ok' : 'error', version: '0.1.0', time: new Date().toISOString() }); }
