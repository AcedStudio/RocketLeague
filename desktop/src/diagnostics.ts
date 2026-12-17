import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { formatMapName, parseReplayHeader } from "./replay-parser";
import type { DiagnosticsInfo, LocalReplayAnalytics, LocalReplayHistoryItem, ReplayDirProbe } from "./types";

function countReplays(dir: string): number {
  try {
    return fs.readdirSync(dir).filter((f) => f.toLowerCase().endsWith(".replay")).length;
  } catch {
    return 0;
  }
}

/** Finds all realistic Rocket League replay folders (Epic `DemosEpic`, Steam `Demos`, OneDrive, and custom). */
export function discoverReplayDirs(docRoots: string[], customDir?: string | null): ReplayDirProbe[] {
  const candidates: { path: string; source: ReplayDirProbe["source"] }[] = [];
  if (customDir && customDir.trim()) {
    candidates.push({ path: path.normalize(customDir.trim()), source: "custom" });
  }

  const roots = [...docRoots, path.join(os.homedir(), "Documents"), path.join(os.homedir(), "OneDrive", "Documents")];
  for (const root of roots) {
    if (!root) continue;
    const isOneDrive = root.toLowerCase().includes("onedrive");
    const base = path.join(root, "My Games", "Rocket League", "TAGame");
    candidates.push({ path: path.join(base, "DemosEpic"), source: isOneDrive ? "onedrive" : "epic" });
    candidates.push({ path: path.join(base, "Demos"), source: isOneDrive ? "onedrive" : "steam" });
  }

  const seen = new Set<string>();
  const out: ReplayDirProbe[] = [];
  for (const c of candidates) {
    const key = path.normalize(c.path).toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    const exists = fs.existsSync(c.path);
    out.push({
      path: c.path,
      exists,
      fileCount: exists ? countReplays(c.path) : 0,
      source: c.source,
    });
  }
  return out;
}

/** Detects installed Rocket League executable or Epic/Steam launch URI on Windows. */
export function detectRocketLeagueInstall(): { method: "epic" | "steam" | "exe" | null; target: string | null } {
  const epicManifestDir = "C:\\ProgramData\\Epic\\EpicGamesLauncher\\Data\\Manifests";
  if (fs.existsSync(epicManifestDir)) {
    try {
      for (const name of fs.readdirSync(epicManifestDir)) {
        if (!name.toLowerCase().endsWith(".item")) continue;
        try {
          const item = JSON.parse(fs.readFileSync(path.join(epicManifestDir, name), "utf8")) as {
            AppName?: string;
            DisplayName?: string;
            CatalogNamespace?: string;
            CatalogItemId?: string;
            InstallLocation?: string;
            LaunchExecutable?: string;
          };
          const isRl = item.AppName === "Sugar" || /rocket league/i.test(item.DisplayName ?? "");
          if (!isRl) continue;
          if (item.CatalogNamespace && item.CatalogItemId && item.AppName) {
            const appId = encodeURIComponent(`${item.CatalogNamespace}:${item.CatalogItemId}:${item.AppName}`);
            return { method: "epic", target: `com.epicgames.launcher://apps/${appId}?action=launch&silent=true` };
          }
          if (item.InstallLocation && item.LaunchExecutable) {
            const exePath = path.join(item.InstallLocation, item.LaunchExecutable);
            if (fs.existsSync(exePath)) return { method: "exe", target: exePath };
          }
        } catch {
          // skip invalid manifest
        }
      }
    } catch {
      // ignore
    }
  }

  const steamCandidates = [
    "C:\\Program Files (x86)\\Steam\\steamapps\\common\\rocketleague\\Binaries\\Win64\\RocketLeague.exe",
    "C:\\Program Files\\Steam\\steamapps\\common\\rocketleague\\Binaries\\Win64\\RocketLeague.exe",
  ];
  for (const p of steamCandidates) {
    if (fs.existsSync(p)) return { method: "steam", target: "steam://rungameid/252950" };
  }

  return { method: null, target: null };
}

/** Checks BakkesMod directory, SOS plugin DLL/config, and RCON toggle hint on Windows. */
export function detectBakkesMod(appDataDir = process.env.APPDATA || path.join(os.homedir(), "AppData", "Roaming")): {
  bakkesModDir: string | null;
  sosPluginInstalled: boolean;
  sosCfgPresent: boolean;
  rconEnabledGuess: boolean | null;
} {
  const candidates = [
    path.join(appDataDir, "bakkesmod", "bakkesmod"),
    path.join(appDataDir, "bakkesmod"),
  ];
  const dir = candidates.find((d) => fs.existsSync(d) && fs.existsSync(path.join(d, "plugins"))) ?? null;
  if (!dir) {
    return { bakkesModDir: null, sosPluginInstalled: false, sosCfgPresent: false, rconEnabledGuess: null };
  }

  let sosPluginInstalled = false;
  try {
    const plugins = fs.readdirSync(path.join(dir, "plugins"));
    sosPluginInstalled = plugins.some((f) => /^sos.*\.dll$/i.test(f));
  } catch {
    // ignore
  }

  const sosCfgPresent = fs.existsSync(path.join(dir, "plugins", "settings", "sos.cfg"));

  let rconEnabledGuess: boolean | null = null;
  const cfgPath = path.join(dir, "cfg", "config.cfg");
  if (fs.existsSync(cfgPath)) {
    try {
      const cfg = fs.readFileSync(cfgPath, "utf8");
      if (/rcon_password\s+"[^"]+"/i.test(cfg) || /cl_rcon_port/i.test(cfg)) {
        rconEnabledGuess = true;
      }
    } catch {
      // ignore
    }
  }

  return { bakkesModDir: dir, sosPluginInstalled, sosCfgPresent, rconEnabledGuess };
}

export function collectDiagnostics(docRoots: string[], watchedDirs: string[], customDir?: string | null): DiagnosticsInfo {
  const replayDirs = discoverReplayDirs(docRoots, customDir);
  const rl = detectRocketLeagueInstall();
  const bm = detectBakkesMod();
  return {
    replayDirs,
    watchedDirs,
    rlInstallMethod: rl.method,
    rlLaunchTarget: rl.target,
    bakkesModDir: bm.bakkesModDir,
    sosPluginInstalled: bm.sosPluginInstalled,
    sosCfgPresent: bm.sosCfgPresent,
    rconEnabledGuess: bm.rconEnabledGuess,
  };
}

/** Scans existing `.replay` files across detected directories to show personal history and training stats. */
export function scanLocalReplayHistory(dirs: string[], userHints: string[], limit = 20): LocalReplayAnalytics {
  const hints = new Set(userHints.map((x) => x.trim().toLowerCase()).filter(Boolean));
  const files: { full: string; mtimeMs: number }[] = [];
  const seenFiles = new Set<string>();

  for (const dir of dirs) {
    if (!dir || !fs.existsSync(dir)) continue;
    try {
      for (const name of fs.readdirSync(dir)) {
        if (!name.toLowerCase().endsWith(".replay")) continue;
        const full = path.join(dir, name);
        const key = full.toLowerCase();
        if (seenFiles.has(key)) continue;
        seenFiles.add(key);
        try {
          const st = fs.statSync(full);
          if (st.size >= 64) files.push({ full, mtimeMs: st.mtimeMs });
        } catch {
          // ignore
        }
      }
    } catch {
      // ignore
    }
  }

  files.sort((a, b) => b.mtimeMs - a.mtimeMs);
  const items: LocalReplayHistoryItem[] = [];
  const mapCounts = new Map<string, number>();

  for (const f of files.slice(0, limit)) {
    try {
      const parsed = parseReplayHeader(fs.readFileSync(f.full));
      const mapLabel = formatMapName(parsed.mapName);
      mapCounts.set(mapLabel, (mapCounts.get(mapLabel) ?? 0) + 1);

      const humans = parsed.players.filter((p) => !p.bBot);
      const me = humans.find((p) => {
        const oid = p.onlineId.trim().toLowerCase();
        const nm = p.name.trim().toLowerCase();
        return (oid && oid !== "0" && hints.has(oid)) || (nm && hints.has(nm));
      });

      const myTeam = me ? me.team : null;
      let won: boolean | null = null;
      if (myTeam !== null && parsed.team0Score !== parsed.team1Score) {
        won = myTeam === 0 ? parsed.team0Score > parsed.team1Score : parsed.team1Score > parsed.team0Score;
      }

      items.push({
        filePath: f.full,
        fileName: path.basename(f.full),
        replayGuid: parsed.replayGuid || path.basename(f.full),
        mapLabel,
        matchType: parsed.matchType || "Private",
        dateLabel: new Date(f.mtimeMs).toLocaleString("ru-RU", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }),
        mtimeMs: f.mtimeMs,
        durationSec: parsed.durationSec,
        team0Score: parsed.team0Score,
        team1Score: parsed.team1Score,
        myTeam,
        won,
        myStats: me ? { goals: me.goals, assists: me.assists, saves: me.saves, shots: me.shots, score: me.score } : null,
        players: humans.map((p) => ({
          name: p.name,
          team: p.team,
          goals: p.goals,
          assists: p.assists,
          saves: p.saves,
          shots: p.shots,
          score: p.score,
        })),
      });
    } catch {
      // skip corrupt or partial replay
    }
  }

  const resolved = items.filter((i) => i.won !== null);
  const wins = resolved.filter((i) => i.won).length;
  const withStats = items.filter((i) => i.myStats !== null);
  const avg = (fn: (s: NonNullable<LocalReplayHistoryItem["myStats"]>) => number) =>
    withStats.length ? Math.round((withStats.reduce((sum, i) => sum + fn(i.myStats!), 0) / withStats.length) * 10) / 10 : 0;

  let favoriteMap: string | null = null;
  let maxMapCount = 0;
  for (const [m, count] of mapCounts) {
    if (count > maxMapCount) {
      maxMapCount = count;
      favoriteMap = m;
    }
  }

  return {
    total: items.length,
    withResult: resolved.length,
    wins,
    winRate: resolved.length ? Math.round((wins / resolved.length) * 100) : 0,
    avgGoals: avg((s) => s.goals),
    avgSaves: avg((s) => s.saves),
    avgShots: avg((s) => s.shots),
    favoriteMap,
    items,
  };
}
