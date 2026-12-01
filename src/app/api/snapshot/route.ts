import { NextRequest, NextResponse } from 'next/server';
import { store, currentUser } from '@/lib/server';
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export async function GET(request: NextRequest) { return NextResponse.json(await (await store()).snapshot(await currentUser(request)), { headers: { 'Cache-Control': 'no-store' } }); }
