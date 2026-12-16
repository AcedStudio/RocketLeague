import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { DiagnosticsInfo, ReplayDirProbe } from "./types";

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
