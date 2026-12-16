import test from "node:test";
import assert from "node:assert/strict";
import { parseReplayHeader, mapReplayTeamsToMatch, formatMapName, isPrivateTournamentReplay } from "../src/replay-parser";
import type { ClientMatch } from "../src/types";

function fstr(s: string): Buffer {
  const data = Buffer.from(s + "\0", "utf8");
  const len = Buffer.alloc(4);
  len.writeInt32LE(data.length, 0);
  return Buffer.concat([len, data]);
}

function propInt(name: string, val: number): Buffer {
  const size = Buffer.alloc(8);
  size.writeUInt32LE(4, 0);
  const v = Buffer.alloc(4);
  v.writeInt32LE(val, 0);
  return Buffer.concat([fstr(name), fstr("IntProperty"), size, v]);
}

function propStr(name: string, val: string): Buffer {
  const s = fstr(val);
  const size = Buffer.alloc(8);
  size.writeUInt32LE(s.length, 0);
  return Buffer.concat([fstr(name), fstr("StrProperty"), size, s]);
}

function propBool(name: string, val: boolean): Buffer {
  const size = Buffer.alloc(8);
  const b = Buffer.from([val ? 1 : 0]);
  return Buffer.concat([fstr(name), fstr("BoolProperty"), size, b]);
}

function propQWord(name: string, val: bigint): Buffer {
  const size = Buffer.alloc(8);
  size.writeUInt32LE(8, 0);
  const v = Buffer.alloc(8);
  v.writeBigUInt64LE(val, 0);
  return Buffer.concat([fstr(name), fstr("QWordProperty"), size, v]);
}

function propByteEnum(name: string, enumType: string, enumVal: string): Buffer {
  const ev = fstr(enumVal);
  const size = Buffer.alloc(8);
  size.writeUInt32LE(ev.length, 0);
  return Buffer.concat([fstr(name), fstr("ByteProperty"), size, fstr(enumType), ev]);
}

function propArray(name: string, dicts: Buffer[]): Buffer {
  const count = Buffer.alloc(4);
  count.writeInt32LE(dicts.length, 0);
  const body = Buffer.concat([count, ...dicts]);
  const size = Buffer.alloc(8);
  size.writeUInt32LE(body.length, 0);
  return Buffer.concat([fstr(name), fstr("ArrayProperty"), size, body]);
}

function buildSyntheticReplay(): Buffer {
  const p1 = Buffer.concat([
    propStr("Name", "Silence_M"),
    propByteEnum("Platform", "OnlinePlatform", "OnlinePlatform_Epic"),
    propQWord("OnlineID", 123456789n),
    propInt("Team", 1), // Joined Orange!
    propInt("Score", 620),
    propInt("Goals", 4),
    propInt("Assists", 0),
    propInt("Saves", 3),
    propInt("Shots", 7),
    propBool("bBot", false),
    fstr("None"),
  ]);
  const p2 = Buffer.concat([
    propStr("Name", "Medisonku"),
    propByteEnum("Platform", "OnlinePlatform", "OnlinePlatform_Steam"),
    propQWord("OnlineID", 987654321n),
    propInt("Team", 0), // Joined Blue!
    propInt("Score", 410),
    propInt("Goals", 2),
    propInt("Assists", 0),
    propInt("Saves", 2),
    propInt("Shots", 5),
    propBool("bBot", false),
    fstr("None"),
  ]);

  const major = Buffer.alloc(4); major.writeInt32LE(868, 0);
  const minor = Buffer.alloc(4); minor.writeInt32LE(32, 0);
  const netVer = Buffer.alloc(4); netVer.writeInt32LE(27, 0);

  const body = Buffer.concat([
    major,
    minor,
    netVer,
    fstr("TAGame.Replay_Soccar_TA"),
    propStr("Id", "ABCD1234EFGH5678"),
    propStr("MapName", "Stadium_P"),
    propStr("MatchType", "Private"),
    propInt("TeamSize", 1),
    propInt("Team0Score", 2),
    propInt("Team1Score", 4),
    propInt("NumFrames", 9000),
    propInt("RecordFPS", 30),
    propArray("PlayerStats", [p1, p2]),
    fstr("None"),
  ]);

  const headerSize = Buffer.alloc(4); headerSize.writeInt32LE(body.length, 0);
  const headerCrc = Buffer.alloc(4); headerCrc.writeUInt32LE(0xdeadbeef, 0);
  const trailing = Buffer.alloc(16);
  return Buffer.concat([headerSize, headerCrc, body, trailing]);
}

test("parseReplayHeader extracts GUID, scores, duration, and player stats", () => {
  const buf = buildSyntheticReplay();
  const parsed = parseReplayHeader(buf);
  assert.equal(parsed.replayGuid, "ABCD1234EFGH5678");
  assert.equal(parsed.mapName, "Stadium_P");
  assert.equal(parsed.matchType, "Private");
  assert.equal(parsed.team0Score, 2);
  assert.equal(parsed.team1Score, 4);
  assert.equal(parsed.durationSec, 300);
  assert.equal(parsed.players.length, 2);
  assert.equal(parsed.players[0].name, "Silence_M");
  assert.equal(parsed.players[0].goals, 4);
  assert.equal(parsed.players[1].name, "Medisonku");
});

test("mapReplayTeamsToMatch automatically swaps Blue/Orange when Home joined Orange", () => {
  const parsed = parseReplayHeader(buildSyntheticReplay());
  const match: ClientMatch = {
    id: "m1",
    competition_id: "c1",
    competition_name: "LEAGUE1",
    competition_slug: "rleague1",
    competition_region: "Europe",
    mode: "1v1",
    number: 5,
    round: 4,
    stage: "league",
    best_of: 3,
    status: "live",
    scheduled_at: null,
    play_by: null,
    home_checkin_at: null,
    away_checkin_at: null,
    checkin_opens_at: null,
    checkin_closes_at: null,
    noshow_minutes: 15,
    referee_only: false,
    home_entry_id: "e1",
    away_entry_id: "e2",
    home_name: "Silence_M",
    away_name: "Medisonku",
    home_wins: 0,
    away_wins: 0,
    lobby_name: "RLC5ABC",
    lobby_password: "1234",
    lobby_region: "Europe",
    replays_count: 0,
    my_side: "home",
    can_referee: false,
    home_players: [{ user_id: "u1", entry_id: "e1", rl_nickname: "Silence_M", rl_id: "Silence_M", epic_id: null, epic_username: "Silence_M", platform: "pc" }],
    away_players: [{ user_id: "u2", entry_id: "e2", rl_nickname: "Medisonku", rl_id: "Medisonku", epic_id: null, epic_username: "Medisonku", platform: "pc" }],
  };
  const res = mapReplayTeamsToMatch(parsed, match);
  assert.equal(res.matched, true);
  if (res.matched) {
    assert.equal(res.confidence, "high");
    assert.equal(res.team0Side, "away");
    assert.equal(res.homeGoals, 4); // Silence_M was Orange (team1Score=4)
    assert.equal(res.awayGoals, 2); // Medisonku was Blue (team0Score=2)
  }
});

test("mapReplayTeamsToMatch yields medium confidence when only one side matches (prevents Ranked auto-upload)", () => {
  const parsed = parseReplayHeader(buildSyntheticReplay());
  const match: ClientMatch = {
    id: "m2",
    competition_id: "c1",
    competition_name: "LEAGUE1",
    competition_slug: "rleague1",
    competition_region: "Europe",
    mode: "1v1",
    number: 6,
    round: 4,
    stage: "league",
    best_of: 3,
    status: "live",
    scheduled_at: null,
    play_by: null,
    home_checkin_at: null,
    away_checkin_at: null,
    checkin_opens_at: null,
    checkin_closes_at: null,
    noshow_minutes: 15,
    referee_only: false,
    home_entry_id: "e1",
    away_entry_id: "e2",
    home_name: "Silence_M",
    away_name: "UnknownOpponent",
    home_wins: 0,
    away_wins: 0,
    lobby_name: null,
    lobby_password: null,
    lobby_region: null,
    replays_count: 0,
    my_side: "home",
    can_referee: false,
    home_players: [{ user_id: "u1", entry_id: "e1", rl_nickname: "Silence_M", rl_id: "Silence_M", epic_id: null, epic_username: "Silence_M", platform: "pc" }],
    away_players: [{ user_id: "u3", entry_id: "e2", rl_nickname: "SomeoneElse", rl_id: "SomeoneElse", epic_id: null, epic_username: null, platform: "pc" }],
  };
  const res = mapReplayTeamsToMatch(parsed, match);
  assert.equal(res.matched, true);
  if (res.matched) {
    assert.equal(res.confidence, "medium");
  }
});

test("formatMapName and isPrivateTournamentReplay handle standard Rocket League metadata", () => {
  assert.equal(formatMapName("Stadium_P"), "DFH Stadium");
  assert.equal(formatMapName("EuroStadium_Night_P"), "Mannfield");
  assert.equal(formatMapName("NeoTokyo_Standard_P"), "Neo Tokyo");
  assert.equal(formatMapName("Custom_Arena_P"), "Custom Arena");

  assert.equal(isPrivateTournamentReplay({ matchType: "Private" }), true);
  assert.equal(isPrivateTournamentReplay({ matchType: "Lan" }), true);
  assert.equal(isPrivateTournamentReplay({ matchType: "Online" }), false);
  assert.equal(isPrivateTournamentReplay({ matchType: "Season" }), false);
});
