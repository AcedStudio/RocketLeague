import { app, BrowserWindow, Tray, Menu, ipcMain, dialog, shell, nativeImage } from "electron";
import path from "node:path";
import fs from "node:fs";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { ApiClient } from "./api-client";
import { SosBridge } from "./sos-client";
import { RconClient } from "./rcon-client";
import { ReplayWatcher, defaultReplayDir } from "./replay-watcher";
import { mapReplayTeamsToMatch } from "./replay-parser";
import type { ClientConfig, ClientMatch, ClientUser, LiveTelemetry, ParsedReplay, RuntimeStatus } from "./types";

const execFileAsync = promisify(execFile);

let win: BrowserWindow | null = null;
let tray: Tray | null = null;
let isQuitting = false;

const DEFAULT_CONFIG: ClientConfig = {
  serverUrl: "https://rlchamp.uz",
  token: null,
  replayDir: defaultReplayDir(),
  sosUrl: "ws://127.0.0.1:49122",
  rconUrl: "ws://127.0.0.1:9002",
  rconPassword: "",
  autoUploadReplays: true,
  autoStreamSos: true,
  selectedMatchId: null,
  uploadedGuids: [],
};

let config: ClientConfig = { ...DEFAULT_CONFIG };
let user: ClientUser | null = null;
let matches: ClientMatch[] = [];

const status: RuntimeStatus = {
  rocketLeagueRunning: false,
  bakkesModRunning: false,
  sosConnected: false,
  rconConnected: false,
  watcherActive: false,
  lastTelemetry: null,
  logs: [],
};

function configPath() {
  return path.join(app.getPath("userData"), "config.json");
}

function loadConfig() {
  try {
    const raw = fs.readFileSync(configPath(), "utf8");
    config = { ...DEFAULT_CONFIG, ...(JSON.parse(raw) as Partial<ClientConfig>) };
  } catch {
    config = { ...DEFAULT_CONFIG };
  }
}

function saveConfig() {
  try {
    fs.mkdirSync(path.dirname(configPath()), { recursive: true });
    fs.writeFileSync(configPath(), JSON.stringify(config, null, 2), "utf8");
  } catch {
    // ignore
  }
}

function emitState() {
  if (win && !win.isDestroyed()) {
    win.webContents.send("state:update", { config, user, matches, status });
  }
}

function addLog(level: "info" | "ok" | "warn" | "err", text: string) {
  const at = new Date().toLocaleTimeString("ru-RU", { hour: "2-digit", minute: "2-digit", second: "2-digit" });
  status.logs = [{ at, level, text }, ...status.logs].slice(0, 60);
  emitState();
}

const api = new ApiClient(config.serverUrl, config.token);

function getActiveMatch(): ClientMatch | null {
  if (!matches.length) return null;
  if (config.selectedMatchId) {
    const picked = matches.find((m) => m.id === config.selectedMatchId);
    if (picked) return picked;
  }
  return matches.find((m) => m.status === "live") ?? matches[0] ?? null;
}

const sos = new SosBridge(
  config.sosUrl,
  getActiveMatch,
  (connected) => {
    status.sosConnected = connected;
    emitState();
  },
  (telemetry, pushNow) => {
    status.lastTelemetry = telemetry;
    emitState();
    const active = getActiveMatch();
    if (pushNow && config.autoStreamSos && config.token && active) {
      api.pushLive(active.id, telemetry).catch((err) => {
        addLog("warn", `Live push: ${(err as Error).message}`);
      });
    }
  },
  addLog,
);

const rcon = new RconClient(
  config.rconUrl,
  config.rconPassword,
  (connected) => {
    status.rconConnected = connected;
    emitState();
  },
  addLog,
);

async function uploadReplayForMatch(match: ClientMatch, parsed: ParsedReplay, swapTeams?: boolean) {
  if (!config.token) throw new Error("Не выполнен вход в аккаунт RL Championship");
  const guid = parsed.replayGuid || `file-${Date.now()}`;
  if (config.uploadedGuids.includes(guid)) {
    addLog("info", `Реплей ${guid.slice(0, 8)} уже был загружен ранее`);
    return null;
  }

  let homeGoals: number;
  let awayGoals: number;
  let playerStats: unknown[] = [];

  if (typeof swapTeams === "boolean") {
    homeGoals = swapTeams ? parsed.team1Score : parsed.team0Score;
    awayGoals = swapTeams ? parsed.team0Score : parsed.team1Score;
    playerStats = parsed.players.filter((p) => !p.bBot);
  } else {
    const mapped = mapReplayTeamsToMatch(parsed, match);
    if (!mapped.matched) {
      throw new Error(`${mapped.reason} (синие ${parsed.team0Score} : ${parsed.team1Score} оранжевые). Используйте ручную загрузку для выбора сторон.`);
    }
    homeGoals = mapped.homeGoals;
    awayGoals = mapped.awayGoals;
    playerStats = mapped.playerStats;
  }

  const res = await api.submitReplay(match.id, {
    replayGuid: guid,
    gameNumber: (match.replays_count ?? 0) + 1,
    mapName: parsed.mapName,
    durationSec: parsed.durationSec,
    homeGoals,
    awayGoals,
    playerStats,
    rawMeta: { matchType: parsed.matchType, date: parsed.date },
  });
  config.uploadedGuids = [guid, ...config.uploadedGuids].slice(0, 200);
  saveConfig();
  addLog("ok", res.message);
  await refreshAccountAndMatches();
  return res;
}

const watcher = new ReplayWatcher(
  config.replayDir,
  async (filePath, parsed) => {
    addLog("info", `Обнаружен .replay: ${path.basename(filePath)} (${parsed.team0Score}:${parsed.team1Score})`);
    if (!config.autoUploadReplays || !config.token) return;
    // Try matching against any active match first, or fall back to selected match.
    for (const m of matches) {
      const mapped = mapReplayTeamsToMatch(parsed, m);
      if (mapped.matched) {
        await uploadReplayForMatch(m, parsed);
        return;
      }
    }
    const active = getActiveMatch();
    if (active) {
      try {
        await uploadReplayForMatch(active, parsed);
      } catch (err) {
        addLog("warn", `Автозагрузка реплея пропущена: ${(err as Error).message}`);
      }
    }
  },
  addLog,
  (active) => {
    status.watcherActive = active;
    emitState();
  },
);

async function refreshAccountAndMatches() {
  if (!config.token) {
    user = null;
    matches = [];
    emitState();
    return;
  }
  try {
    const me = await api.me();
    user = me.user;
    matches = await api.matches();
    if (!config.selectedMatchId || !matches.some((m) => m.id === config.selectedMatchId)) {
      config.selectedMatchId = matches[0]?.id ?? null;
      saveConfig();
    }
  } catch (err) {
    addLog("err", `Ошибка синхронизации с сайтом: ${(err as Error).message}`);
  }
  emitState();
}

async function pollProcesses() {
  if (process.platform !== "win32") return;
  try {
    const { stdout } = await execFileAsync("tasklist", ["/FO", "CSV", "/NH"], { windowsHide: true });
    const lower = stdout.toLowerCase();
    status.rocketLeagueRunning = lower.includes('"rocketleague.exe"');
    status.bakkesModRunning = lower.includes('"bakkesmod.exe"');
    emitState();
  } catch {
    // ignore
  }
}

function createTrayIcon() {
  // Simple 16x16 cyan/navy PNG data URL so the tray icon works with zero external files.
  const size = 16;
  const raw = Buffer.alloc(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = (y * size + x) * 4;
      const dx = x - 7.5;
      const dy = y - 7.5;
      const dist = Math.sqrt(dx * dx + dy * dy);
      if (dist <= 7.2) {
        const ring = dist >= 5.2;
        raw[i] = ring ? 55 : 12;
        raw[i + 1] = ring ? 190 : 35;
        raw[i + 2] = ring ? 254 : 68;
        raw[i + 3] = 255;
      }
    }
  }
  return nativeImage.createFromBitmap(raw, { width: size, height: size });
}

function createWindow() {
  win = new BrowserWindow({
    width: 1080,
    height: 760,
    minWidth: 880,
    minHeight: 620,
    backgroundColor: "#081a32",
    title: "RL Champ Client",
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  win.setMenuBarVisibility(false);
  win.loadFile(path.join(__dirname, "..", "src", "renderer", "index.html"));
  win.on("close", (e) => {
    if (!isQuitting) {
      e.preventDefault();
      win?.hide();
    }
  });
}

function createTray() {
  tray = new Tray(createTrayIcon());
  tray.setToolTip("RL Champ Client");
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: "Открыть RL Champ Client", click: () => win?.show() },
      { label: "Обновить матчи", click: () => void refreshAccountAndMatches() },
      { type: "separator" },
      {
        label: "Выйти",
        click: () => {
          isQuitting = true;
          app.quit();
        },
      },
    ]),
  );
  tray.on("double-click", () => win?.show());
}

function setupIpc() {
  ipcMain.handle("state:get", () => ({ config, user, matches, status }));
  ipcMain.handle("state:refresh", async () => {
    await refreshAccountAndMatches();
    return { config, user, matches, status };
  });

  ipcMain.handle("auth:browser", async () => {
    addLog("info", "Ожидаем подтверждение входа в браузере…");
    const res = await api.startBrowserAuth(async (url) => {
      await shell.openExternal(url);
    });
    config.token = res.token;
    api.setToken(res.token);
    saveConfig();
    addLog("ok", `Вход выполнен: ${res.user.rl_nickname}`);
    await refreshAccountAndMatches();
    return { ok: true };
  });

  ipcMain.handle("auth:token", async (_e, token: string) => {
    const clean = token.trim();
    api.setToken(clean || null);
    config.token = clean || null;
    saveConfig();
    await refreshAccountAndMatches();
    if (user) addLog("ok", `Подключён профиль: ${user.rl_nickname}`);
    return { ok: !!user };
  });

  ipcMain.handle("auth:logout", async () => {
    config.token = null;
    api.setToken(null);
    user = null;
    matches = [];
    saveConfig();
    emitState();
    addLog("info", "Выход выполнен");
  });

  ipcMain.handle("config:update", async (_e, patch: Partial<ClientConfig>) => {
    config = { ...config, ...patch };
    api.setServerUrl(config.serverUrl);
    sos.setUrl(config.sosUrl);
    rcon.configure(config.rconUrl, config.rconPassword);
    watcher.setDir(config.replayDir);
    saveConfig();
    emitState();
    return config;
  });

  ipcMain.handle("config:pickReplayDir", async () => {
    const res = await dialog.showOpenDialog({ properties: ["openDirectory"], defaultPath: config.replayDir });
    if (res.canceled || !res.filePaths[0]) return null;
    config.replayDir = res.filePaths[0];
    watcher.setDir(config.replayDir);
    saveConfig();
    emitState();
    return config.replayDir;
  });

  ipcMain.handle("match:checkin", async (_e, matchId: string) => {
    const res = await api.checkIn(matchId);
    addLog("ok", res.message);
    await refreshAccountAndMatches();
    return res;
  });

  ipcMain.handle("match:lobby", async (_e, matchId: string, custom?: { name?: string; password?: string; region?: string }) => {
    const res = await api.ensureLobby(matchId, custom);
    addLog("ok", `Лобби создано: ${res.lobby.lobby_name} / ${res.lobby.lobby_password}`);
    await refreshAccountAndMatches();
    return res;
  });

  ipcMain.handle("match:uploadReplay", async (_e, matchId: string, swapTeams?: boolean) => {
    const m = matches.find((x) => x.id === matchId);
    if (!m) throw new Error("Матч не найден");
    const picked = await dialog.showOpenDialog({
      title: "Выберите .replay файл матча",
      defaultPath: config.replayDir,
      filters: [{ name: "Rocket League Replay", extensions: ["replay"] }],
      properties: ["openFile"],
    });
    if (picked.canceled || !picked.filePaths[0]) return null;
    const parsed = await watcher.parseSingleFile(picked.filePaths[0]);
    return uploadReplayForMatch(m, parsed, swapTeams);
  });

  ipcMain.handle("rcon:connect", async () => {
    await rcon.connect();
    return { ok: true };
  });

  ipcMain.handle("rcon:send", async (_e, cmd: string) => {
    await rcon.sendCommand(cmd);
    return { ok: true };
  });

  ipcMain.handle("shell:open", async (_e, url: string) => {
    if (/^https?:\/\//i.test(url)) await shell.openExternal(url);
  });
}

app.whenReady().then(async () => {
  loadConfig();
  api.setServerUrl(config.serverUrl);
  api.setToken(config.token);
  sos.setUrl(config.sosUrl);
  rcon.configure(config.rconUrl, config.rconPassword);

  setupIpc();
  createWindow();
  createTray();

  watcher.start();
  sos.start();
  void pollProcesses();
  void refreshAccountAndMatches();

  setInterval(() => void pollProcesses(), 5000);
  setInterval(() => void refreshAccountAndMatches(), 30_000);
});

app.on("before-quit", () => {
  isQuitting = true;
  sos.stop();
  rcon.disconnect();
  watcher.stop();
});
