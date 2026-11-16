import { NextResponse } from 'next/server';
import { workerStatus } from '@/lib/gpu';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// Lobby indicator: how many friend GPUs are connected through the relay.
export async function GET() {
  return NextResponse.json(await workerStatus(), { headers: { 'Cache-Control': 'no-store' } });
}
