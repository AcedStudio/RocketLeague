import WebSocket from "ws";
import { formatMapName } from "./replay-parser";
import type { ClientMatch, LiveTelemetry } from "./types";

type SosPlayer = {
  name?: string;
  team?: number;
  score?: number;
  goals?: number;
  assists?: number;
  saves?: number;
  shots?: number;
  boost?: number;
};

type SosPacket = {
  event?: string;
  data?: {
    game?: {
      arena?: string;
      isOT?: boolean;
      time_seconds?: number;
      teams?: { score?: number; name?: string }[];
      hasWinner?: boolean;
      winner?: string;
    };
    players?: Record<string, SosPlayer>;
    scorer?: { name?: string; teamnum?: number };
  };
};

function fmtClock(sec?: number): string | undefined {
  if (typeof sec !== "number" || !Number.isFinite(sec)) return undefined;
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${String(m).padStart(2, "0")}:${String(r).padStart(2, "0")}`;
}

export class SosBridge {
  private ws: WebSocket | null = null;
  private reconnectTimer: NodeJS.Timeout | null = null;
  private stopped = false;
  private lastSentAt = 0;
  private lastPlayers: LiveTelemetry["players"] = [];

  constructor(
    private url: string,
    private getActiveMatch: () => ClientMatch | null,
    private onStatus: (connected: boolean) => void,
    private onTelemetry: (telemetry: LiveTelemetry, pushNow: boolean) => void,
    private onLog: (level: "info" | "ok" | "warn" | "err", text: string) => void,
  ) {}

  setUrl(url: string) {
    if (this.url === url) return;
    this.url = url;
    if (!this.stopped) {
      this.disconnect();
      this.connect();
    }
  }

  start() {
    this.stopped = false;
    this.connect();
  }

  stop() {
    this.stopped = true;
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    this.disconnect();
  }

  private disconnect() {
    if (this.ws) {
      this.ws.removeAllListeners();
      try {
        this.ws.close();
      } catch {
        // ignore
      }
      this.ws = null;
    }
    this.onStatus(false);
  }

  private connect() {
    if (this.stopped) return;
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    try {
      const ws = new WebSocket(this.url);
      this.ws = ws;
      ws.on("open", () => {
        this.onStatus(true);
        this.onLog("ok", `BakkesMod SOS подключён (${this.url})`);
      });
      ws.on("message", (raw) => {
        this.handleMessage(raw.toString("utf8"));
      });
      ws.on("close", () => {
        this.onStatus(false);
        this.scheduleReconnect();
      });
      ws.on("error", () => {
        this.onStatus(false);
        this.scheduleReconnect();
      });
    } catch {
      this.onStatus(false);
      this.scheduleReconnect();
    }
  }

  private scheduleReconnect() {
    if (this.stopped || this.reconnectTimer) return;
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      this.connect();
    }, 5000);
  }

  private handleMessage(text: string) {
    let pkt: SosPacket;
    try {
      pkt = JSON.parse(text) as SosPacket;
    } catch {
      return;
    }
    const ev = pkt.event;
    if (!ev || !pkt.data) return;

    const g = pkt.data.game;
    const rawPlayers = pkt.data.players ? Object.values(pkt.data.players) : [];
    const match = this.getActiveMatch();

    // Map Team 0 (Blue) / Team 1 (Orange) to Home / Away when player names match the active match.
    let swap = false;
    if (match && rawPlayers.length > 0) {
      const homeNames = new Set(
        match.home_players.flatMap((p) => [p.rl_nickname, p.epic_username, p.rl_id].filter(Boolean).map((x) => x!.toLowerCase())),
      );
      const awayNames = new Set(
        match.away_players.flatMap((p) => [p.rl_nickname, p.epic_username, p.rl_id].filter(Boolean).map((x) => x!.toLowerCase())),
      );
      const team0IsAway = rawPlayers.some((p) => p.team === 0 && p.name && awayNames.has(p.name.toLowerCase()));
      const team1IsHome = rawPlayers.some((p) => p.team === 1 && p.name && homeNames.has(p.name.toLowerCase()));
      if (team0IsAway || team1IsHome) swap = true;
    }

    const mappedPlayers =
      rawPlayers.length > 0
        ? rawPlayers.slice(0, 8).map((p) => ({
            name: String(p.name ?? ""),
            team: swap ? (Number(p.team ?? 0) === 0 ? 1 : 0) : Number(p.team ?? 0),
            score: p.score,
            goals: p.goals,
            assists: p.assists,
            saves: p.saves,
            shots: p.shots,
            boost: p.boost,
          }))
        : this.lastPlayers;

    if (rawPlayers.length > 0) this.lastPlayers = mappedPlayers;

    const blue = Number(g?.teams?.[0]?.score ?? 0);
    const orange = Number(g?.teams?.[1]?.score ?? 0);
    const homeGoals = swap ? orange : blue;
    const awayGoals = swap ? blue : orange;
    const arenaLabel = g?.arena ? formatMapName(g.arena) : undefined;
    const gameNumber = match ? (match.replays_count ?? 0) + 1 : undefined;
    const homeSeries = match ? match.home_wins ?? 0 : undefined;
    const awaySeries = match ? match.away_wins ?? 0 : undefined;

    if (ev === "game:update_state" && g) {
      const now = Date.now();
      const tel: LiveTelemetry = {
        gameNumber,
        clock: fmtClock(g.time_seconds),
        isOT: Boolean(g.isOT),
        homeGoals,
        awayGoals,
        homeSeries,
        awaySeries,
        arena: arenaLabel,
        state: "playing",
        players: mappedPlayers,
      };
      const pushNow = now - this.lastSentAt >= 2000;
      if (pushNow) this.lastSentAt = now;
      this.onTelemetry(tel, pushNow);
    } else if (ev === "game:goal_scored") {
      const scorer = pkt.data.scorer?.name ? `Гол: ${pkt.data.scorer.name}` : "Гол!";
      this.lastSentAt = Date.now();
      this.onTelemetry(
        {
          gameNumber,
          clock: fmtClock(g?.time_seconds),
          isOT: Boolean(g?.isOT),
          homeGoals,
          awayGoals,
          homeSeries,
          awaySeries,
          arena: arenaLabel,
          state: "goal",
          lastEvent: scorer,
          players: mappedPlayers,
        },
        true,
      );
    } else if (ev === "game:match_ended" || ev === "game:podium_start") {
      this.lastSentAt = Date.now();
      this.onTelemetry(
        {
          gameNumber,
          clock: "00:00",
          isOT: Boolean(g?.isOT),
          homeGoals,
          awayGoals,
          homeSeries,
          awaySeries,
          arena: arenaLabel,
          state: "ended",
          lastEvent: "Матч завершён",
          players: mappedPlayers,
        },
        true,
      );
    }
  }
}
