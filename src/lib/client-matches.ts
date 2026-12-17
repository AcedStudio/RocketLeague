import "server-only";
import { randomInt } from "node:crypto";
import { q, one } from "./db";
import { isAdmin, isReferee, type User } from "./auth";
import { FormError } from "./errors";
import { canReferee } from "./referees";
import { validateSeries, type GameScore } from "./engine/results";
import { submitReport, refereeResult, userSide } from "./tournament";
import { notifyEntries, matchEvent } from "./notify";
import { checkinWindow } from "./scheduling";
import { interpolate } from "./i18n/core";
import type { Match } from "./data";

export type ClientPlayerInfo = {
  user_id: string;
  entry_id: string;
  rl_nickname: string;
  rl_id: string;
  epic_id: string | null;
  epic_username: string | null;
  platform: string;
};

export type LiveTelemetry = {
  gameNumber?: number;
  clock?: string;
  isOT?: boolean;
  homeGoals: number;
  awayGoals: number;
  homeSeries?: number;
  awaySeries?: number;
  arena?: string;
  state?: "playing" | "goal" | "ended";
  lastEvent?: string;
  players?: {
    name: string;
    team: number;
    score?: number;
    goals?: number;
    assists?: number;
    saves?: number;
    shots?: number;
    boost?: number;
  }[];
  updatedAt?: string;
};

export type ClientMatchReplay = {
  replay_guid: string;
  game_number: number | null;
  map_name: string;
  duration_sec: number | null;
  home_goals: number;
  away_goals: number;
  created_at: string;
};

export type ClientMatchEvent = {
  id: string;
  actor: string | null;
  text: string;
  created_at: string;
};

export type ClientMatch = {
  id: string;
  competition_id: string;
  competition_name: string;
  competition_slug: string;
  competition_region: string;
  mode: "1v1" | "2v2";
  number: number;
  round: number;
  stage: string;
  best_of: number;
  status: string;
  scheduled_at: string | null;
  play_by: string | null;
  home_checkin_at: string | null;
  away_checkin_at: string | null;
  checkin_opens_at: string | null;
  checkin_closes_at: string | null;
  noshow_minutes: number;
  referee_only: boolean;
  home_entry_id: string | null;
  away_entry_id: string | null;
  home_name: string | null;
  away_name: string | null;
  home_wins: number | null;
  away_wins: number | null;
  lobby_name: string | null;
  lobby_password: string | null;
  lobby_region: string | null;
  live_state: LiveTelemetry | null;
  replays_count: number;
  replays: ClientMatchReplay[];
  events: ClientMatchEvent[];
  my_side: "home" | "away" | null;
  can_referee: boolean;
  home_players: ClientPlayerInfo[];
  away_players: ClientPlayerInfo[];
};

const CODE_CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
function randCode(len: number) {
  return Array.from({ length: len }, () => CODE_CHARS[randomInt(CODE_CHARS.length)]).join("");
}

export async function getClientMatches(user: User): Promise<ClientMatch[]> {
  const staff = isAdmin(user.role);
  const rows = await q<{
    id: string;
    competition_id: string;
    competition_name: string;
    competition_slug: string;
    competition_region: string;
    mode: "1v1" | "2v2";
    number: number;
    round: number;
    stage: string;
    best_of: number;
    status: string;
    scheduled_at: Date | null;
    play_by: Date | null;
    home_checkin_at: Date | null;
    away_checkin_at: Date | null;
    noshow_minutes: number;
    referee_only: boolean;
    home_entry_id: string | null;
    away_entry_id: string | null;
    home_name: string | null;
    away_name: string | null;
    home_wins: number | null;
    away_wins: number | null;
    referee_user_id: string | null;
    lobby_name: string | null;
    lobby_password: string | null;
    lobby_region: string | null;
    live_state: LiveTelemetry | null;
    replays_count: number;
  }>(
    `select m.id, m.competition_id, c.name as competition_name, c.slug as competition_slug, c.region as competition_region,
            c.mode, m.number, m.round, m.stage, m.best_of, m.status, m.scheduled_at, m.play_by,
            m.home_checkin_at, m.away_checkin_at, c.noshow_minutes, c.referee_only,
            m.home_entry_id, m.away_entry_id, he.name as home_name, ae.name as away_name,
            m.home_wins, m.away_wins, m.referee_user_id, m.lobby_name, m.lobby_password, m.lobby_region, m.live_state,
            (select count(*)::int from match_replays mr where mr.match_id = m.id) as replays_count
       from matches m
       join competitions c on c.id = m.competition_id
       left join entries he on he.id = m.home_entry_id
       left join entries ae on ae.id = m.away_entry_id
      where c.draw_state = 'published'
        and c.status in ('in_progress', 'playoffs')
        and not m.is_bye
        and m.home_entry_id is not null and m.away_entry_id is not null
        and m.status in ('upcoming', 'ready', 'live', 'under_review')
        and ($1 or m.referee_user_id = $2
             or m.home_entry_id in (select entry_id from entry_members where user_id = $2 and active)
             or m.away_entry_id in (select entry_id from entry_members where user_id = $2 and active))
      order by case m.status when 'live' then 0 when 'ready' then 1 when 'under_review' then 2 else 3 end,
               m.scheduled_at nulls last, m.round, m.number
      limit 40`,
    [staff || isReferee(user.role), user.id],
  );

  if (!rows.length) return [];
  const entryIds = [...new Set(rows.flatMap((r) => [r.home_entry_id, r.away_entry_id]).filter(Boolean) as string[])];
  const players = entryIds.length
    ? await q<ClientPlayerInfo>(
        `select em.entry_id, u.id as user_id, u.rl_nickname, u.rl_id, u.epic_id, u.epic_username, u.platform
           from entry_members em join users u on u.id = em.user_id
          where em.entry_id = any($1::uuid[]) and em.active`,
        [entryIds],
      )
    : [];

  const byEntry = new Map<string, ClientPlayerInfo[]>();
  for (const p of players) byEntry.set(p.entry_id, [...(byEntry.get(p.entry_id) ?? []), p]);

  const matchIds = rows.map((r) => r.id);
  const replayRows = await q<ClientMatchReplay & { match_id: string; created_at: Date }>(
    `select match_id, replay_guid, game_number, map_name, duration_sec, home_goals, away_goals, created_at
       from match_replays
      where match_id = any($1::uuid[])
      order by coalesce(game_number, 999), created_at`,
    [matchIds],
  );
  const replaysByMatch = new Map<string, ClientMatchReplay[]>();
  for (const rp of replayRows) {
    const list = replaysByMatch.get(rp.match_id) ?? [];
    list.push({
      replay_guid: rp.replay_guid,
      game_number: rp.game_number,
      map_name: rp.map_name,
      duration_sec: rp.duration_sec,
      home_goals: rp.home_goals,
      away_goals: rp.away_goals,
      created_at: new Date(rp.created_at).toISOString(),
    });
    replaysByMatch.set(rp.match_id, list);
  }

  const eventRows = await q<{
    id: string;
    match_id: string;
    actor: string | null;
    text: string;
    params: Record<string, string | number> | null;
    created_at: Date;
  }>(
    `select e.id::text, e.match_id, u.rl_nickname as actor, e.text, e.params, e.created_at
       from match_events e
       left join users u on u.id = e.actor_id
      where e.match_id = any($1::uuid[])
      order by e.created_at desc
      limit 250`,
    [matchIds],
  );
  const eventsByMatch = new Map<string, ClientMatchEvent[]>();
  for (const ev of eventRows) {
    const arr = eventsByMatch.get(ev.match_id) ?? [];
    if (arr.length >= 14) continue;
    arr.push({
      id: ev.id,
      actor: ev.actor,
      text: interpolate(ev.text, ev.params ?? undefined),
      created_at: new Date(ev.created_at).toISOString(),
    });
    eventsByMatch.set(ev.match_id, arr);
  }
  for (const arr of eventsByMatch.values()) arr.reverse();

  return rows.map((r) => {
    const homePlayers = r.home_entry_id ? byEntry.get(r.home_entry_id) ?? [] : [];
    const awayPlayers = r.away_entry_id ? byEntry.get(r.away_entry_id) ?? [] : [];
    const mySide = homePlayers.some((p) => p.user_id === user.id)
      ? "home"
      : awayPlayers.some((p) => p.user_id === user.id)
        ? "away"
        : null;
    const win = checkinWindow({ scheduled_at: r.scheduled_at, noshow_minutes: r.noshow_minutes });
    return {
      id: r.id,
      competition_id: r.competition_id,
      competition_name: r.competition_name,
      competition_slug: r.competition_slug,
      competition_region: r.competition_region,
      mode: r.mode,
      number: r.number,
      round: r.round,
      stage: r.stage,
      best_of: r.best_of,
      status: r.status,
      scheduled_at: r.scheduled_at ? r.scheduled_at.toISOString() : null,
      play_by: r.play_by ? r.play_by.toISOString() : null,
      home_checkin_at: r.home_checkin_at ? r.home_checkin_at.toISOString() : null,
      away_checkin_at: r.away_checkin_at ? r.away_checkin_at.toISOString() : null,
      checkin_opens_at: win ? win.opens.toISOString() : null,
      checkin_closes_at: win ? win.closes.toISOString() : null,
      noshow_minutes: r.noshow_minutes,
      referee_only: r.referee_only,
      home_entry_id: r.home_entry_id,
      away_entry_id: r.away_entry_id,
      home_name: r.home_name,
      away_name: r.away_name,
      home_wins: r.home_wins,
      away_wins: r.away_wins,
      lobby_name: r.lobby_name,
      lobby_password: r.lobby_password,
      lobby_region: r.lobby_region,
      live_state: r.live_state,
      replays_count: r.replays_count,
      replays: replaysByMatch.get(r.id) ?? [],
      events: eventsByMatch.get(r.id) ?? [],
      my_side: mySide,
      can_referee: canReferee(user, { referee_user_id: r.referee_user_id }),
      home_players: homePlayers,
      away_players: awayPlayers,
    };
  });
}

async function authorizeMatchActor(matchId: string, user: User) {
  const m = await one<Match & { region: string; referee_only: boolean }>(
    `select m.*, c.region, c.referee_only
       from matches m join competitions c on c.id = m.competition_id
      where m.id = $1`,
    [matchId],
  );
  if (!m) throw new FormError("Матч не найден");
  const side = await userSide(m, user.id);
  const referee = canReferee(user, m);
  if (!side && !referee) throw new FormError("Нет доступа к этому матчу");
  return { m, side, referee };
}

export async function ensureMatchLobby(
  matchId: string,
  user: User,
  custom?: { name?: string; password?: string; region?: string },
) {
  const { m } = await authorizeMatchActor(matchId, user);
  if (m.status === "completed") throw new FormError("Матч уже завершён");

  const name = (custom?.name?.trim() || (m as { lobby_name?: string | null }).lobby_name || `RLC${m.number}${randCode(3)}`).slice(0, 24);
  const password = (custom?.password?.trim() || (m as { lobby_password?: string | null }).lobby_password || randCode(4)).slice(0, 24);
  const region = (custom?.region?.trim() || (m as { lobby_region?: string | null }).lobby_region || m.region || "Europe").slice(0, 32);

  await q(
    "update matches set lobby_name = $2, lobby_password = $3, lobby_region = $4, updated_at = now() where id = $1",
    [matchId, name, password, region],
  );
  await matchEvent(undefined, matchId, user.id, "Лобби матча: {name} / {pass}", { name, pass: password });
  await notifyEntries(
    undefined,
    [m.home_entry_id, m.away_entry_id],
    "Матч #{n}: данные приватного лобби",
    "Комната: {name} · Пароль: {pass}",
    `/match/${matchId}`,
    { n: m.number, name, pass: password },
  );
  return { lobby_name: name, lobby_password: password, lobby_region: region };
}

export async function postMatchChat(matchId: string, user: User, message: string) {
  const { m, side } = await authorizeMatchActor(matchId, user);
  const clean = message.trim();
  if (!clean || clean.length > 240) {
    throw new FormError("Введите сообщение (от 1 до 240 символов)");
  }
  await matchEvent(undefined, matchId, user.id, "Сообщение: {msg}", { msg: clean });
  const targetEntry = side === "home" ? m.away_entry_id : side === "away" ? m.home_entry_id : null;
  if (targetEntry) {
    await notifyEntries(
      undefined,
      [targetEntry],
      "Матч #{n}: сообщение от {nick}",
      "{msg}",
      `/match/${matchId}`,
      { n: m.number, nick: user.rl_nickname, msg: clean },
    );
  }
  return { ok: true };
}

export async function pushLiveTelemetry(matchId: string, user: User, telemetry: LiveTelemetry) {
  const { m } = await authorizeMatchActor(matchId, user);
  if (m.status === "completed") return { ok: true, ignored: true };
  const clean: LiveTelemetry = {
    gameNumber: typeof telemetry.gameNumber === "number" ? telemetry.gameNumber : undefined,
    clock: typeof telemetry.clock === "string" ? telemetry.clock.slice(0, 16) : undefined,
    isOT: Boolean(telemetry.isOT),
    homeGoals: Math.max(0, Math.min(99, Math.trunc(Number(telemetry.homeGoals) || 0))),
    awayGoals: Math.max(0, Math.min(99, Math.trunc(Number(telemetry.awayGoals) || 0))),
    homeSeries: typeof telemetry.homeSeries === "number" ? Math.max(0, Math.trunc(telemetry.homeSeries)) : undefined,
    awaySeries: typeof telemetry.awaySeries === "number" ? Math.max(0, Math.trunc(telemetry.awaySeries)) : undefined,
    arena: typeof telemetry.arena === "string" ? telemetry.arena.slice(0, 48) : undefined,
    state: telemetry.state === "goal" || telemetry.state === "ended" ? telemetry.state : "playing",
    lastEvent: typeof telemetry.lastEvent === "string" ? telemetry.lastEvent.slice(0, 120) : undefined,
    players: Array.isArray(telemetry.players) ? telemetry.players.slice(0, 8) : undefined,
    updatedAt: new Date().toISOString(),
  };
  await q(
    `update matches
        set live_state = $2,
            live_updated_at = now(),
            status = case when status in ('upcoming', 'ready') then 'live' else status end,
            updated_at = now()
      where id = $1`,
    [matchId, JSON.stringify(clean)],
  );
  return { ok: true, ignored: false };
}

export type ReplaySubmission = {
  replayGuid: string;
  gameNumber?: number;
  mapName?: string;
  durationSec?: number;
  homeGoals: number;
  awayGoals: number;
  playerStats?: unknown[];
  rawMeta?: Record<string, unknown>;
};

export async function submitReplayResult(matchId: string, user: User, payload: ReplaySubmission) {
  const { m, side, referee } = await authorizeMatchActor(matchId, user);
  if (m.status === "completed") throw new FormError("Матч уже завершён");

  const guid = payload.replayGuid.trim().slice(0, 120);
  if (guid.length < 4) throw new FormError("Неверный идентификатор реплея");
  const hg = Math.trunc(Number(payload.homeGoals));
  const ag = Math.trunc(Number(payload.awayGoals));
  if (!Number.isFinite(hg) || !Number.isFinite(ag) || hg < 0 || ag < 0 || hg === ag) {
    throw new FormError("Счёт игры из реплея некорректен (в Rocket League не может быть ничьей)");
  }

  const existing = await q<{ replay_guid: string; home_goals: number; away_goals: number }>(
    "select replay_guid, home_goals, away_goals from match_replays where match_id = $1 order by coalesce(game_number, 999), created_at",
    [matchId],
  );
  const alreadyExists = existing.some((r) => r.replay_guid === guid);
  if (!alreadyExists) {
    const existingGames: GameScore[] = existing.map((g) => ({ home: g.home_goals, away: g.away_goals }));
    if (existingGames.length > 0 && validateSeries(existingGames, m.best_of).ok) {
      throw new FormError("В серии Bo{bo} уже загружены все нужные игры", { bo: m.best_of });
    }
    await q(
      `insert into match_replays (match_id, uploader_id, replay_guid, game_number, map_name, duration_sec, home_goals, away_goals, player_stats, raw_meta)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
       on conflict (match_id, replay_guid) do nothing`,
      [
        matchId,
        user.id,
        guid,
        payload.gameNumber ?? null,
        (payload.mapName ?? "").slice(0, 64),
        payload.durationSec ? Math.max(0, Math.trunc(payload.durationSec)) : null,
        hg,
        ag,
        JSON.stringify(Array.isArray(payload.playerStats) ? payload.playerStats.slice(0, 12) : []),
        JSON.stringify(payload.rawMeta ?? {}),
      ],
    );
  }

  const saved = alreadyExists
    ? existing
    : await q<{ home_goals: number; away_goals: number }>(
        "select home_goals, away_goals from match_replays where match_id = $1 order by coalesce(game_number, 999), created_at",
        [matchId],
      );
  const games: GameScore[] = saved.map((g) => ({ home: g.home_goals, away: g.away_goals }));
  const check = validateSeries(games, m.best_of);

  let message = `Игра ${games.length} записана из .replay (${hg}:${ag})`;
  let official = false;
  if (check.ok) {
    if (referee) {
      await refereeResult(matchId, user, { games }, "Автоматический результат из .replay ({player})", { player: user.rl_nickname });
      official = true;
      message = "Серия завершена и официально утверждена по .replay";
    } else if (side && !m.referee_only) {
      message = await submitReport(matchId, user, games, "", "Автоотчёт из .replay (RL Champ Client)");
      official = message === "Результаты совпали — матч утверждён";
    }
  } else {
    await matchEvent(undefined, matchId, user.id, "Загружен .replay игры #{n}: {h}:{a}", { n: games.length, h: hg, a: ag });
  }

  return {
    ok: true,
    gamesCount: games.length,
    games,
    seriesComplete: check.ok,
    official,
    message,
  };
}
