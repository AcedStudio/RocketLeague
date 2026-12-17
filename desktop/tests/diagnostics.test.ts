import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { detectBakkesMod, discoverReplayDirs, scanLocalReplayHistory } from "../src/diagnostics";

test("discoverReplayDirs finds DemosEpic, Demos, counts .replay files, and deduplicates", () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "rlchamp-diag-"));
  try {
    const epicDir = path.join(tmp, "My Games", "Rocket League", "TAGame", "DemosEpic");
    fs.mkdirSync(epicDir, { recursive: true });
    fs.writeFileSync(path.join(epicDir, "one.replay"), "x");
    fs.writeFileSync(path.join(epicDir, "two.REPLAY"), "x");
    fs.writeFileSync(path.join(epicDir, "note.txt"), "x");

    const probes = discoverReplayDirs([tmp], epicDir);
    const matches = probes.filter((p) => p.path.toLowerCase() === epicDir.toLowerCase());
    assert.equal(matches.length, 1);
    assert.equal(matches[0].exists, true);
    assert.equal(matches[0].fileCount, 2);

    const steamDir = path.join(tmp, "My Games", "Rocket League", "TAGame", "Demos");
    const steamProbe = probes.find((p) => p.path.toLowerCase() === steamDir.toLowerCase());
    assert.ok(steamProbe);
    assert.equal(steamProbe.exists, false);
    assert.equal(steamProbe.fileCount, 0);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("detectBakkesMod identifies SOS plugin and config", () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "rlchamp-bm-"));
  try {
    const bm = path.join(tmp, "bakkesmod", "bakkesmod");
    fs.mkdirSync(path.join(bm, "plugins", "settings"), { recursive: true });
    fs.mkdirSync(path.join(bm, "cfg"), { recursive: true });
    fs.writeFileSync(path.join(bm, "plugins", "SOS.dll"), "dll");
    fs.writeFileSync(path.join(bm, "plugins", "settings", "sos.cfg"), "sos_enabled 1\n");
    fs.writeFileSync(path.join(bm, "cfg", "config.cfg"), 'rcon_password "secret"\n');

    const info = detectBakkesMod(tmp);
    assert.equal(info.bakkesModDir, bm);
    assert.equal(info.sosPluginInstalled, true);
    assert.equal(info.sosCfgPresent, true);
    assert.equal(info.rconEnabledGuess, true);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("scanLocalReplayHistory computes winRate, averages, and favorite map", () => {
  const fstr = (s: string) => {
    const b = Buffer.from(s + "\0", "utf8");
    const l = Buffer.alloc(4);
    l.writeInt32LE(b.length, 0);
    return Buffer.concat([l, b]);
  };
  const pInt = (n: string, v: number) => {
    const sz = Buffer.alloc(8); sz.writeUInt32LE(4, 0);
    const val = Buffer.alloc(4); val.writeInt32LE(v, 0);
    return Buffer.concat([fstr(n), fstr("IntProperty"), sz, val]);
  };
  const pStr = (n: string, v: string) => {
    const s = fstr(v);
    const sz = Buffer.alloc(8); sz.writeUInt32LE(s.length, 0);
    return Buffer.concat([fstr(n), fstr("StrProperty"), sz, s]);
  };
  const pArr = (n: string, items: Buffer[]) => {
    const cnt = Buffer.alloc(4); cnt.writeInt32LE(items.length, 0);
    const body = Buffer.concat([cnt, ...items]);
    const sz = Buffer.alloc(8); sz.writeUInt32LE(body.length, 0);
    return Buffer.concat([fstr(n), fstr("ArrayProperty"), sz, body]);
  };
  const mkReplay = (guid: string, map: string, t0: number, t1: number, goals: number, saves: number) => {
    const pl = Buffer.concat([pStr("Name", "Tester"), pInt("Team", 0), pInt("Goals", goals), pInt("Saves", saves), pInt("Shots", goals + 1), fstr("None")]);
    const mj = Buffer.alloc(4); mj.writeInt32LE(868, 0);
    const mn = Buffer.alloc(4); mn.writeInt32LE(32, 0);
    const nv = Buffer.alloc(4); nv.writeInt32LE(27, 0);
    const body = Buffer.concat([mj, mn, nv, fstr("TAGame.Replay_Soccar_TA"), pStr("Id", guid), pStr("MapName", map), pStr("MatchType", "Private"), pInt("Team0Score", t0), pInt("Team1Score", t1), pArr("PlayerStats", [pl]), fstr("None")]);
    const hs = Buffer.alloc(4); hs.writeInt32LE(body.length, 0);
    return Buffer.concat([hs, Buffer.alloc(4), body, Buffer.alloc(8)]);
  };

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "rlchamp-hist-"));
  try {
    fs.writeFileSync(path.join(tmp, "g1.replay"), mkReplay("G1", "Stadium_P", 4, 1, 3, 2));
    fs.writeFileSync(path.join(tmp, "g2.replay"), mkReplay("G2", "Stadium_P", 1, 3, 1, 4));
    const analytics = scanLocalReplayHistory([tmp], ["Tester"], 10);
    assert.equal(analytics.total, 2);
    assert.equal(analytics.withResult, 2);
    assert.equal(analytics.wins, 1);
    assert.equal(analytics.winRate, 50);
    assert.equal(analytics.avgGoals, 2);
    assert.equal(analytics.avgSaves, 3);
    assert.equal(analytics.favoriteMap, "DFH Stadium");
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
