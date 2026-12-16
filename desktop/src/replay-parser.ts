import type { ClientMatch, ClientPlayerInfo, ParsedReplay, ReplayPlayerStat } from "./types";

const ARENA_NAMES: Record<string, string> = {
  stadium: "DFH Stadium",
  park: "Beckwith Park",
  eurostadium: "Mannfield",
  utopiastadium: "Utopia Coliseum",
  wasteland: "Wasteland",
  neotokyo: "Neo Tokyo",
  underwater: "Aquadome",
  arc: "Starbase ARC",
  farm: "Farmstead",
  beach: "Salty Shores",
  chinatown: "Forbidden Temple",
  music: "Neon Fields",
  outlaw: "Deadeye Canyon",
  sovereign: "Sovereign Heights",
  street: "Estadio Vida",
  fencing: "Drift Woods",
  trainstation: "Urban Central",
  cs: "Champions Field",
  throwbackstadium: "Throwback Stadium",
};

/** Maps internal Rocket League arena codes (e.g. `Stadium_P` or `EuroStadium_Night_P`) to display names. */
export function formatMapName(raw: string | null | undefined): string {
  const s = (raw ?? "").trim();
  if (!s) return "Неизвестная арена";
  const base = s.split("_")[0].toLowerCase();
  if (ARENA_NAMES[base]) return ARENA_NAMES[base];
  return s.replace(/_[pP]$/, "").replace(/_/g, " ");
}

/** Returns true when a replay came from a Private / LAN lobby (safe candidate for automatic tournament upload). */
export function isPrivateTournamentReplay(parsed: Pick<ParsedReplay, "matchType">): boolean {
  const mt = (parsed.matchType ?? "").trim().toLowerCase();
  if (!mt) return true;
  return mt === "private" || mt === "lan";
}

class Reader {
  pos = 0;
  constructor(private readonly buf: Buffer, readonly limit: number) {}

  remaining() {
    return this.limit - this.pos;
  }

  u8() {
    if (this.pos + 1 > this.limit) throw new Error("Unexpected EOF (u8)");
    return this.buf.readUInt8(this.pos++);
  }

  i32() {
    if (this.pos + 4 > this.limit) throw new Error("Unexpected EOF (i32)");
    const v = this.buf.readInt32LE(this.pos);
    this.pos += 4;
    return v;
  }

  u32() {
    if (this.pos + 4 > this.limit) throw new Error("Unexpected EOF (u32)");
    const v = this.buf.readUInt32LE(this.pos);
    this.pos += 4;
    return v;
  }

  f32() {
    if (this.pos + 4 > this.limit) throw new Error("Unexpected EOF (f32)");
    const v = this.buf.readFloatLE(this.pos);
    this.pos += 4;
    return v;
  }

  u64() {
    if (this.pos + 8 > this.limit) throw new Error("Unexpected EOF (u64)");
    const v = this.buf.readBigUInt64LE(this.pos);
    this.pos += 8;
    return v;
  }

  fstr(): string {
    const len = this.i32();
    if (len === 0) return "";
    if (len > 0) {
      if (len > 65536 || this.pos + len > this.limit) throw new Error(`Invalid FString len ${len}`);
      const s = this.buf.toString("utf8", this.pos, this.pos + len).replace(/\0+$/, "");
      this.pos += len;
      return s;
    }
    const byteLen = -len * 2;
    if (byteLen > 131072 || this.pos + byteLen > this.limit) throw new Error(`Invalid UTF16 FString len ${len}`);
    const s = this.buf.toString("utf16le", this.pos, this.pos + byteLen).replace(/\0+$/, "");
    this.pos += byteLen;
    return s;
  }

  skip(n: number) {
    if (n < 0 || this.pos + n > this.limit) throw new Error(`Invalid skip ${n}`);
    this.pos += n;
  }
}

function readDict(r: Reader): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  while (r.remaining() > 0) {
    const name = r.fstr();
    if (!name || name === "None") break;
    const type = r.fstr();
    const dataSizeBig = r.u64();
    const dataSize = Number(dataSizeBig & 0xffffffffn);

    if (type === "IntProperty") {
      out[name] = r.i32();
    } else if (type === "FloatProperty") {
      out[name] = r.f32();
    } else if (type === "BoolProperty") {
      out[name] = r.u8() !== 0;
    } else if (type === "QWordProperty" || type === "Int64Property") {
      out[name] = r.u64().toString();
    } else if (type === "StrProperty" || type === "NameProperty") {
      out[name] = r.fstr();
    } else if (type === "ByteProperty") {
      const enumType = r.fstr();
      if (enumType === "None" || !enumType) {
        if (dataSize === 1) out[name] = r.u8();
        else {
          out[name] = null;
          r.skip(dataSize);
        }
      } else {
        out[name] = r.fstr();
      }
    } else if (type === "ArrayProperty") {
      const startPos = r.pos;
      const count = r.i32();
      if (count < 0 || count > 10_000) throw new Error(`Invalid ArrayProperty count ${count}`);
      const arr: Record<string, unknown>[] = [];
      for (let i = 0; i < count; i++) arr.push(readDict(r));
      out[name] = arr;
      if (dataSize >= 4 && startPos + dataSize <= r.limit && r.pos < startPos + dataSize) {
        r.pos = startPos + dataSize;
      }
    } else if (type === "StructProperty") {
      r.fstr(); // struct name
      const startPos = r.pos;
      out[name] = readDict(r);
      if (dataSize > 0 && startPos + dataSize <= r.limit && r.pos < startPos + dataSize) {
        r.pos = startPos + dataSize;
      }
    } else {
      r.skip(dataSize);
    }
  }
  return out;
}

/** Parses the uncompressed Unreal header dictionary of a Rocket League .replay file. */
export function parseReplayHeader(buf: Buffer): ParsedReplay {
  if (buf.length < 24) throw new Error("Файл реплея слишком мал или повреждён");
  const headerSize = buf.readInt32LE(0);
  if (headerSize <= 16 || headerSize + 8 > buf.length) {
    throw new Error(`Некорректный заголовок реплея (${headerSize} байт)`);
  }
  const r = new Reader(buf, 8 + headerSize);
  r.pos = 8; // skip headerSize + headerCrc

  const major = r.i32();
  const minor = r.i32();
  if (major > 868 || (major === 868 && minor >= 18)) {
    r.i32(); // netVersion
  }
  const gameType = r.fstr();
  if (!gameType.includes("Replay")) {
    throw new Error(`Неизвестный тип реплея: ${gameType}`);
  }
  const props = readDict(r);

  const rawPlayers = Array.isArray(props.PlayerStats) ? (props.PlayerStats as Record<string, unknown>[]) : [];
  const players: ReplayPlayerStat[] = rawPlayers.map((p) => ({
    name: String(p.Name ?? "Unknown"),
    platform: String(p.Platform ?? ""),
    onlineId: String(p.OnlineID ?? ""),
    team: Number(p.Team ?? 0),
    score: Number(p.Score ?? 0),
    goals: Number(p.Goals ?? 0),
    assists: Number(p.Assists ?? 0),
    saves: Number(p.Saves ?? 0),
    shots: Number(p.Shots ?? 0),
    bBot: Boolean(p.bBot),
  }));

  const numFrames = Number(props.NumFrames ?? 0);
  const recordFps = Number(props.RecordFPS ?? 30);
  const durationSec = recordFps > 0 && numFrames > 0 ? Math.round(numFrames / recordFps) : 0;

  return {
    replayGuid: String(props.Id ?? ""),
    mapName: String(props.MapName ?? ""),
    matchType: String(props.MatchType ?? ""),
    date: String(props.Date ?? ""),
    team0Score: Number(props.Team0Score ?? 0),
    team1Score: Number(props.Team1Score ?? 0),
    durationSec,
    teamSize: Number(props.TeamSize ?? 1),
    players,
    rawProps: props,
  };
}

function norm(s: string | null | undefined): string {
  return (s ?? "").trim().toLowerCase();
}

function playerMatches(rp: ReplayPlayerStat, cp: ClientPlayerInfo): boolean {
  const oid = norm(rp.onlineId);
  if (oid && oid !== "0") {
    if (cp.epic_id && norm(cp.epic_id) === oid) return true;
    if (cp.rl_id && norm(cp.rl_id) === oid) return true;
  }
  const rName = norm(rp.name);
  if (!rName) return false;
  return (
    rName === norm(cp.epic_username) ||
    rName === norm(cp.rl_nickname) ||
    rName === norm(cp.rl_id)
  );
}

export type TeamMappingResult =
  | {
      matched: true;
      team0Side: "home" | "away";
      homeGoals: number;
      awayGoals: number;
      confidence: "high" | "medium";
      playerStats: {
        name: string;
        side: "home" | "away";
        team: number;
        score: number;
        goals: number;
        assists: number;
        saves: number;
        shots: number;
      }[];
    }
  | {
      matched: false;
      reason: string;
    };

/** Determines whether Team 0 (Blue) in the replay corresponds to Home or Away in the tournament match. */
export function mapReplayTeamsToMatch(replay: ParsedReplay, match: ClientMatch): TeamMappingResult {
  const humans = replay.players.filter((p) => !p.bBot);
  let t0Home = 0, t0Away = 0, t1Home = 0, t1Away = 0;

  for (const rp of humans) {
    const isHome = match.home_players.some((hp) => playerMatches(rp, hp));
    const isAway = match.away_players.some((ap) => playerMatches(rp, ap));
    if (isHome && !isAway) {
      if (rp.team === 0) t0Home++;
      else if (rp.team === 1) t1Home++;
    } else if (isAway && !isHome) {
      if (rp.team === 0) t0Away++;
      else if (rp.team === 1) t1Away++;
    }
  }

  let team0Side: "home" | "away" | null = null;
  let confidence: "high" | "medium" = "medium";

  if ((t0Home > 0 || t1Away > 0) && t0Away === 0 && t1Home === 0) {
    team0Side = "home";
    confidence = (t0Home > 0 && t1Away > 0) ? "high" : "medium";
  } else if ((t0Away > 0 || t1Home > 0) && t0Home === 0 && t1Away === 0) {
    team0Side = "away";
    confidence = (t0Away > 0 && t1Home > 0) ? "high" : "medium";
  }

  if (!team0Side) {
    return { matched: false, reason: "Не удалось автоматически определить, кто играл за синих, а кто за оранжевых" };
  }

  const homeGoals = team0Side === "home" ? replay.team0Score : replay.team1Score;
  const awayGoals = team0Side === "home" ? replay.team1Score : replay.team0Score;

  return {
    matched: true,
    team0Side,
    homeGoals,
    awayGoals,
    confidence,
    playerStats: humans.map((p) => ({
      name: p.name,
      side: (p.team === 0 ? team0Side : team0Side === "home" ? "away" : "home") as "home" | "away",
      team: p.team,
      score: p.score,
      goals: p.goals,
      assists: p.assists,
      saves: p.saves,
      shots: p.shots,
    })),
  };
}
