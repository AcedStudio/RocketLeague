import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { detectBakkesMod, discoverReplayDirs } from "../src/diagnostics";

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
