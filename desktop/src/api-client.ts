import http from "node:http";
import { randomBytes } from "node:crypto";
import type { ClientMatch, ClientUser, DashboardData, LiveTelemetry } from "./types";

export class ApiClient {
  private pendingAuthCancel: (() => void) | null = null;

  constructor(private serverUrl: string, private token: string | null) {}

  setServerUrl(url: string) {
    this.serverUrl = url.replace(/\/+$/, "");
  }

  setToken(token: string | null) {
    this.token = token;
  }

  abortBrowserAuth() {
    if (this.pendingAuthCancel) {
      this.pendingAuthCancel();
      this.pendingAuthCancel = null;
    }
  }

  private async request<T>(path: string, init: RequestInit = {}): Promise<T> {
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
      ...(init.headers as Record<string, string> | undefined),
    };
    if (this.token) headers.Authorization = `Bearer ${this.token}`;
    const res = await fetch(`${this.serverUrl}${path}`, {
      ...init,
      headers,
      signal: AbortSignal.timeout(12_000),
    });
    const text = await res.text();
    let json: Record<string, unknown> = {};
    try {
      json = text ? (JSON.parse(text) as Record<string, unknown>) : {};
    } catch {
      throw new Error(`Сервер вернул некорректный ответ (HTTP ${res.status})`);
    }
    if (!res.ok) {
      throw new Error(String(json.error || `HTTP ${res.status}`));
    }
    return json as T;
  }

  async me() {
    return this.request<{ user: ClientUser; permissions: { isReferee: boolean; isAdmin: boolean } }>("/api/client/me");
  }

  async exchangeCode(code: string) {
    return this.request<{ token: string; user: ClientUser }>("/api/client/auth/exchange", {
      method: "POST",
      body: JSON.stringify({ code, label: `Windows (${process.env.COMPUTERNAME || "PC"})` }),
    });
  }

  async mintWebTicket(nextPath = "/") {
    return this.request<{ ok: boolean; url: string }>("/api/client/web-ticket", {
      method: "POST",
      body: JSON.stringify({ next: nextPath }),
    });
  }

  async dashboard() {
    return this.request<DashboardData>("/api/client/dashboard");
  }

  async claimDailyBonus() {
    return this.request<{ ok: boolean; amount: number; streak: number }>("/api/client/daily-bonus", {
      method: "POST",
      body: "{}",
    });
  }

  async claimQuest(ref: string) {
    return this.request<{ ok: boolean; xp: number; coins: number; title: string }>("/api/client/quests/claim", {
      method: "POST",
      body: JSON.stringify({ ref }),
    });
  }

  async sendMatchChat(matchId: string, message: string) {
    return this.request<{ ok: boolean }>(`/api/client/matches/${matchId}/chat`, {
      method: "POST",
      body: JSON.stringify({ message }),
    });
  }

  async matches() {
    const res = await this.request<{ matches: ClientMatch[] }>("/api/client/matches");
    return res.matches;
  }

  async checkIn(matchId: string) {
    return this.request<{ ok: boolean; message: string }>(`/api/client/matches/${matchId}/checkin`, {
      method: "POST",
      body: "{}",
    });
  }

  async ensureLobby(matchId: string, custom?: { name?: string; password?: string; region?: string }) {
    return this.request<{ ok: boolean; lobby: { lobby_name: string; lobby_password: string; lobby_region: string } }>(
      `/api/client/matches/${matchId}/lobby`,
      { method: "POST", body: JSON.stringify(custom ?? {}) },
    );
  }

  async pushLive(matchId: string, telemetry: LiveTelemetry) {
    return this.request<{ ok: boolean; ignored: boolean }>(`/api/client/matches/${matchId}/live`, {
      method: "POST",
      body: JSON.stringify(telemetry),
    });
  }

  async submitReplay(
    matchId: string,
    payload: {
      replayGuid: string;
      gameNumber?: number;
      mapName?: string;
      durationSec?: number;
      homeGoals: number;
      awayGoals: number;
      playerStats: unknown[];
      rawMeta?: Record<string, unknown>;
    },
  ) {
    return this.request<{
      ok: boolean;
      gamesCount: number;
      seriesComplete: boolean;
      official: boolean;
      message: string;
    }>(`/api/client/matches/${matchId}/replay`, {
      method: "POST",
      body: JSON.stringify(payload),
    });
  }

  /** Starts a one-shot localhost callback server and opens browser link for 1-click user consent. */
  async startBrowserAuth(openExternal: (url: string) => Promise<void>): Promise<{ token: string; user: ClientUser }> {
    this.abortBrowserAuth();
    const state = randomBytes(16).toString("hex");
    return new Promise((resolve, reject) => {
      let settled = false;
      const cleanup = () => {
        clearTimeout(timer);
        if (this.pendingAuthCancel === cancelFn) this.pendingAuthCancel = null;
        try {
          server.close();
        } catch {
          // ignore
        }
      };

      const cancelFn = () => {
        if (!settled) {
          settled = true;
          cleanup();
          reject(new Error("Авторизация отменена пользователем"));
        }
      };
      this.pendingAuthCancel = cancelFn;

      const server = http.createServer(async (req, res) => {
        try {
          const u = new URL(req.url ?? "/", "http://127.0.0.1");
          if (u.pathname !== "/callback") {
            res.writeHead(404);
            res.end("Not found");
            return;
          }
          const gotState = u.searchParams.get("state");
          const code = u.searchParams.get("code");
          if (gotState !== state || !code) {
            res.writeHead(400, { "Content-Type": "text/html; charset=utf-8" });
            res.end("<h2>Ошибка авторизации. Закройте вкладку и попробуйте снова.</h2>");
            return;
          }
          const exchanged = await this.request<{ token: string; user: ClientUser }>("/api/client/auth/exchange", {
            method: "POST",
            body: JSON.stringify({ code, label: `Windows (${process.env.COMPUTERNAME || "PC"})` }),
          });
          res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
          res.end(
            "<body style='background:#081a32;color:#f2f8ff;font-family:sans-serif;text-align:center;padding:60px'><h2>RL Champ Client подключён!</h2><p>Можете закрыть эту вкладку и вернуться в программу.</p></body>",
          );
          if (!settled) {
            settled = true;
            cleanup();
            resolve(exchanged);
          }
        } catch (err) {
          res.writeHead(500, { "Content-Type": "text/html; charset=utf-8" });
          res.end("<h2>Не удалось обменять код авторизации.</h2>");
          if (!settled) {
            settled = true;
            cleanup();
            reject(err);
          }
        }
      });

      const timer = setTimeout(() => {
        if (!settled) {
          settled = true;
          cleanup();
          reject(new Error("Время ожидания входа истекло (3 мин). Нажмите кнопку ещё раз."));
        }
      }, 180_000);

      server.listen(0, "127.0.0.1", () => {
        const addr = server.address();
        if (!addr || typeof addr === "string") {
          if (!settled) {
            settled = true;
            cleanup();
            reject(new Error("Failed to bind local auth callback server"));
          }
          return;
        }
        const link = `${this.serverUrl}/client-link?port=${addr.port}&state=${state}&label=${encodeURIComponent(process.env.COMPUTERNAME || "Windows PC")}`;
        openExternal(link).catch((err) => {
          if (!settled) {
            settled = true;
            cleanup();
            reject(err);
          }
        });
      });
    });
  }
}
