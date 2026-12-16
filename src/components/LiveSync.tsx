"use client";

import { useEffect, useState } from "react";

type LiveSnapshot = {
  id: string;
  status: string;
  home_wins: number | null;
  away_wins: number | null;
  live_state: {
    gameNumber?: number;
    clock?: string;
    isOT?: boolean;
    homeGoals: number;
    awayGoals: number;
    arena?: string;
    state?: string;
  } | null;
};

/** Polls /api/live/state every 2.5s and overlays live Rocket League game scores onto /live match cards. */
export function LiveSync({ initial }: { initial: LiveSnapshot[] }) {
  const [map, setMap] = useState<Map<string, LiveSnapshot>>(() => new Map(initial.map((m) => [m.id, m])));

  useEffect(() => {
    let alive = true;
    const tick = async () => {
      try {
        const res = await fetch("/api/live/state", { cache: "no-store" });
        if (!res.ok) return;
        const data = (await res.json()) as { matches?: LiveSnapshot[] };
        if (alive && Array.isArray(data.matches)) {
          setMap(new Map(data.matches.map((m) => [m.id, m])));
        }
      } catch {
        // Ignore transient network errors during live polling.
      }
    };
    const id = setInterval(tick, 2500);
    return () => {
      alive = false;
      clearInterval(id);
    };
  }, []);

  useEffect(() => {
    for (const [matchId, snap] of map) {
      const card = document.querySelector<HTMLElement>(`[data-match-id="${matchId}"]`);
      if (!card || !snap.live_state) continue;
      const box = card.querySelector<HTMLElement>("[data-live-tel]");
      if (!box) continue;
      const ls = snap.live_state;
      const g = ls.gameNumber ? `G${ls.gameNumber}` : "LIVE";
      const clk = ls.clock ? `${ls.isOT ? "+" : ""}${ls.clock}` : "";
      box.textContent = `${g} · ${ls.homeGoals} : ${ls.awayGoals}${clk ? ` · ${clk}` : ""}`;
      box.hidden = false;
    }
  }, [map]);

  return null;
}
