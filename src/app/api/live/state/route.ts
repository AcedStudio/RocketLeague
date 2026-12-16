import { NextResponse } from "next/server";
import { dbConfigured, q } from "@/lib/db";
import type { LiveTelemetry } from "@/lib/client-matches";

export const dynamic = "force-dynamic";

export async function GET() {
  if (!dbConfigured()) return NextResponse.json({ matches: [] });
  const rows = await q<{
    id: string;
    status: string;
    home_wins: number | null;
    away_wins: number | null;
    live_state: LiveTelemetry | null;
    live_updated_at: Date | null;
  }>(
    `select m.id, m.status, m.home_wins, m.away_wins, m.live_state, m.live_updated_at
       from matches m
       join competitions c on c.id = m.competition_id
      where c.status in ('in_progress', 'playoffs')
        and m.status in ('live', 'ready', 'under_review', 'completed')
        and m.live_state is not null
        and m.live_updated_at > now() - interval '30 minutes'`,
  );
  return NextResponse.json({
    matches: rows.map((r) => ({
      id: r.id,
      status: r.status,
      home_wins: r.home_wins,
      away_wins: r.away_wins,
      live_state: r.live_state,
      live_updated_at: r.live_updated_at ? r.live_updated_at.toISOString() : null,
    })),
  });
}
