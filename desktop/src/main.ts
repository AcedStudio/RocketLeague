import { app, BrowserWindow, Tray, Menu, ipcMain, dialog, shell, nativeImage, Notification } from "electron";
import path from "node:path";
import fs from "node:fs";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { ApiClient } from "./api-client";
import { SosBridge } from "./sos-client";
import { RconClient } from "./rcon-client";
import { ReplayWatcher, defaultReplayDir } from "./replay-watcher";
import { formatMapName, isPrivateTournamentReplay, mapReplayTeamsToMatch } from "./replay-parser";
import { collectDiagnostics, discoverReplayDirs } from "./diagnostics";
import type {
  ClientConfig,
  ClientMatch,
  ClientUser,
  DetectedReplaySummary,
  ParsedReplay,
  RuntimeStatus,
} from "./types";

const execFileAsync = promisify(execFile);

let win: BrowserWindow | null = null;
let tray: Tray | null = null;
let isQuitting = false;
let emitTimer: NodeJS.Timeout | null = null;
let lastEmitAt = 0;

const DEFAULT_CONFIG: ClientConfig = {
  serverUrl: "https://rlchamp.uz",
  token: null,
  replayDir: defaultReplayDir(),
  sosUrl: "ws://127.0.0.1:49122",
  rconUrl: "ws://127.0.0.1:9002",
  rconPassword: "",
  autoUploadReplays: true,
  autoStreamSos: true,
  soundEnabled: true,
  notificationsEnabled: true,
  minimizeToTray: true,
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
  authPending: false,
  lastSyncedAt: null,
  syncError: null,
  lastTelemetry: null,
  diagnostics: {
    replayDirs: [],
    watchedDirs: [],
    rlInstallMethod: null,
    rlLaunchTarget: null,
    bakkesModDir: null,
    sosPluginInstalled: false,
    sosCfgPresent: false,
    rconEnabledGuess: null,
  },
  recentReplays: [],
  logs: [],
};

function getDocRoots(): string[] {
  try {
    return [app.getPath("documents")];
  } catch {
    return [];
  }
}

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

function emitStateNow() {
  lastEmitAt = Date.now();
  if (emitTimer) {
    clearTimeout(emitTimer);
    emitTimer = null;
  }
  if (win && !win.isDestroyed()) {
    win.webContents.send("state:update", { config, user, matches, status });
  }
}

function emitState(throttled = false) {
  if (!throttled) {
    emitStateNow();
    return;
  }
  const elapsed = Date.now() - lastEmitAt;
  if (elapsed >= 250) {
    emitStateNow();
    return;
  }
  if (!emitTimer) {
    emitTimer = setTimeout(() => emitStateNow(), 250 - elapsed);
  }
}

function addLog(level: "info" | "ok" | "warn" | "err", text: string) {
  const at = new Date().toLocaleTimeString("ru-RU", { hour: "2-digit", minute: "2-digit", second: "2-digit" });
  status.logs = [{ at, level, text }, ...status.logs].slice(0, 80);
  emitState();
}

function notifyUser(kind: "info" | "ok" | "warn" | "err", title: string, body: string, desktopToast = false) {
  if (win && !win.isDestroyed()) {
    win.webContents.send("ui:notify", { kind, title, body });
  }
  if (desktopToast && config.notificationsEnabled && Notification.isSupported()) {
    try {
      new Notification({ title, body, icon: loadBrandIcon() }).show();
    } catch {
      // ignore desktop toast failures
    }
  }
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
    emitState(telemetry.state === "playing");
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

function recordRecentReplay(entry: DetectedReplaySummary) {
  status.recentReplays = [
    entry,
    ...status.recentReplays.filter((x) => x.filePath !== entry.filePath),
  ].slice(0, 10);
  emitState();
}

async function uploadReplayForMatch(match: ClientMatch, parsed: ParsedReplay, swapTeams?: boolean) {
  if (!config.token) throw new Error("Сначала войдите в аккаунт RL Championship");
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
    playerStats = parsed.players
      .filter((p) => !p.bBot)
      .map((p) => ({
        name: p.name,
        side: swapTeams ? (p.team === 0 ? "away" : "home") : p.team === 0 ? "home" : "away",
        team: p.team,
        score: p.score,
        goals: p.goals,
        assists: p.assists,
        saves: p.saves,
        shots: p.shots,
      }));
  } else {
    const mapped = mapReplayTeamsToMatch(parsed, match);
    if (!mapped.matched) {
      throw new Error(
        `${mapped.reason} (Синие ${parsed.team0Score} : ${parsed.team1Score} Оранжевые). Выберите команды вручную ниже.`,
      );
    }
    homeGoals = mapped.homeGoals;
    awayGoals = mapped.awayGoals;
    playerStats = mapped.playerStats;
  }

  const res = await api.submitReplay(match.id, {
    replayGuid: guid,
    gameNumber: (match.replays_count ?? 0) + 1,
    mapName: formatMapName(parsed.mapName),
    durationSec: parsed.durationSec,
    homeGoals,
    awayGoals,
    playerStats,
    rawMeta: { matchType: parsed.matchType, date: parsed.date },
  });
  config.uploadedGuids = [guid, ...config.uploadedGuids].slice(0, 200);
  saveConfig();
  addLog("ok", res.message);
  notifyUser("ok", "Результат отправлен из .replay", res.message, true);
  await refreshAccountAndMatches();
  return res;
}

const watcher = new ReplayWatcher(
  [config.replayDir],
  async (filePath, parsed) => {
    const fileName = path.basename(filePath);
    const mapLabel = formatMapName(parsed.mapName);
    const players = parsed.players
      .filter((p) => !p.bBot)
      .map((p) => ({
        name: p.name,
        team: p.team,
        goals: p.goals,
        assists: p.assists,
        saves: p.saves,
        shots: p.shots,
        score: p.score,
      }));

    const baseSummary = {
      filePath,
      fileName,
      replayGuid: parsed.replayGuid || `file-${Date.now()}`,
      mapName: parsed.mapName,
      mapLabel,
      matchType: parsed.matchType || "Private",
      date: parsed.date,
      durationSec: parsed.durationSec,
      team0Score: parsed.team0Score,
      team1Score: parsed.team1Score,
      detectedAt: Date.now(),
      players,
    };

    addLog("info", `Обнаружен .replay: ${fileName} (${parsed.team0Score}:${parsed.team1Score} · ${mapLabel})`);

    if (parsed.team0Score === parsed.team1Score) {
      addLog("info", `Реплей ${fileName} (${parsed.team0Score}:${parsed.team1Score}) пропущен — ничья или отменённая игра.`);
      recordRecentReplay({
        ...baseSummary,
        status: "skipped_draw",
        statusNote: "Ничья / прерванная игра (не загружается в турнир)",
      });
      return;
    }

    if (!isPrivateTournamentReplay(parsed)) {
      addLog("info", `Реплей ${fileName} (${parsed.matchType}) сохранён только в локальную историю.`);
      recordRecentReplay({
        ...baseSummary,
        status: "skipped_non_private",
        statusNote: `Режим «${parsed.matchType}» — не турнирный приватный матч`,
      });
      return;
    }

    if (!config.autoUploadReplays || !config.token || matches.length === 0) {
      recordRecentReplay({
        ...baseSummary,
        status: "needs_side",
        statusNote: matches.length
          ? "Автозагрузка выключена — прикрепите вручную при необходимости"
          : "Нет активных турнирных матчей",
      });
      return;
    }

    // Strict auto-upload: require BOTH sides confidently matched so Ranked/1-sided private games never mis-submit.
    for (const m of matches) {
      const mapped = mapReplayTeamsToMatch(parsed, m);
      if (mapped.matched && mapped.confidence === "high") {
        try {
          const uploaded = await uploadReplayForMatch(m, parsed);
          recordRecentReplay({
            ...baseSummary,
            matchedMatchId: m.id,
            status: "uploaded",
            statusNote: uploaded ? uploaded.message : "Уже загружен в этот матч ранее",
          });
          return;
        } catch (err) {
          addLog("warn", `Не удалось автозагрузить ${fileName}: ${(err as Error).message}`);
          recordRecentReplay({
            ...baseSummary,
            matchedMatchId: m.id,
            status: "error",
            statusNote: (err as Error).message,
          });
          return;
        }
      }
    }

    addLog("warn", `Реплей ${fileName}: не удалось уверенно определить обе стороны. Прикрепите вручную во вкладке матча.`);
    notifyUser(
      "warn",
      "Реплей ждёт подтверждения",
      `Найден реплей ${parsed.team0Score}:${parsed.team1Score} (${mapLabel}). Проверьте стороны и загрузите в 1 клик.`,
      true,
    );
    recordRecentReplay({
      ...baseSummary,
      status: "needs_side",
      statusNote: "Совпадение игроков неполное — выберите команду вручную в матче",
    });
  },
  addLog,
  (active, watchedDirs) => {
    status.watcherActive = active;
    status.diagnostics.watchedDirs = watchedDirs;
    emitState();
  },
);

function refreshDiagnostics() {
  const dirs = discoverReplayDirs(getDocRoots(), config.replayDir);
  watcher.setCandidateDirs(dirs.map((d) => d.path));
  status.diagnostics = collectDiagnostics(getDocRoots(), watcher.getWatchedDirs(), config.replayDir);
}

function detectMatchNotifications(prev: ClientMatch[], next: ClientMatch[]) {
  if (!prev.length) return;
  const prevMap = new Map(prev.map((m) => [m.id, m]));
  for (const m of next) {
    const old = prevMap.get(m.id);
    if (!old) continue;

    if (!old.lobby_name && m.lobby_name) {
      notifyUser(
        "info",
        `Лобби для матча #${m.number}`,
        `Комната: ${m.lobby_name} · Пароль: ${m.lobby_password || "—"}`,
        true,
      );
    }

    if (m.my_side) {
      const oppPrev = m.my_side === "home" ? old.away_checkin_at : old.home_checkin_at;
      const oppNow = m.my_side === "home" ? m.away_checkin_at : m.home_checkin_at;
      if (!oppPrev && oppNow) {
        const oppName = m.my_side === "home" ? m.away_name : m.home_name;
        notifyUser(
          "ok",
          `Соперник на месте (${oppName || `#${m.number}`})`,
          "Соперник прошёл чек-ин и готов играть!",
          true,
        );
      }
    }
  }
}

async function refreshAccountAndMatches() {
  if (!config.token) {
    user = null;
    matches = [];
    status.syncError = null;
    emitState();
    return;
  }
  try {
    const prevMatches = matches;
    const me = await api.me();
    user = me.user;
    matches = await api.matches();
    status.lastSyncedAt = new Date().toLocaleTimeString("ru-RU", { hour: "2-digit", minute: "2-digit", second: "2-digit" });
    status.syncError = null;
    if (!config.selectedMatchId || !matches.some((m) => m.id === config.selectedMatchId)) {
      config.selectedMatchId = (matches.find((m) => m.status === "live") ?? matches[0])?.id ?? null;
      saveConfig();
    }
    detectMatchNotifications(prevMatches, matches);
  } catch (err) {
    status.syncError = (err as Error).message;
    addLog("err", `Ошибка синхронизации с сайтом: ${status.syncError}`);
  }
  emitState();
}

async function pollProcesses() {
  if (process.platform !== "win32") return;
  try {
    const { stdout } = await execFileAsync("tasklist", ["/FO", "CSV", "/NH"], { windowsHide: true });
    const lower = stdout.toLowerCase();
    const rlNow = lower.includes('"rocketleague.exe"');
    const bmNow = lower.includes('"bakkesmod.exe"');
    const changed = rlNow !== status.rocketLeagueRunning || bmNow !== status.bakkesModRunning;
    status.rocketLeagueRunning = rlNow;
    status.bakkesModRunning = bmNow;
    if (changed) emitState();
  } catch {
    // ignore
  }
}

function loadBrandIcon() {
  const pngPath = path.join(__dirname, "..", "assets", "icon.png");
  if (fs.existsSync(pngPath)) {
    const img = nativeImage.createFromPath(pngPath);
    if (!img.isEmpty()) return img;
  }
  const size = 16;
  const raw = Buffer.alloc(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = (y * size + x) * 4;
      const dist = Math.sqrt((x - 7.5) ** 2 + (y - 7.5) ** 2);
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
    width: 1180,
    height: 820,
    minWidth: 920,
    minHeight: 640,
    backgroundColor: "#081a32",
    icon: loadBrandIcon(),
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
    if (!isQuitting && config.minimizeToTray) {
      e.preventDefault();
      win?.hide();
    }
  });
}

function createTray() {
  const icon = loadBrandIcon().resize({ width: 16, height: 16 });
  tray = new Tray(icon);
  tray.setToolTip("RL Champ Client — Rocket League Tournament Bridge");
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: "Открыть RL Champ Client", click: () => win?.show() },
      { label: "Обновить матчи", click: () => void refreshAccountAndMatches() },
      { type: "separator" },
      {
        label: "Выйти полностью",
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
  ipcMain.handle("state:get", () => {
    refreshDiagnostics();
    return { config, user, matches, status };
  });
  ipcMain.handle("state:refresh", async () => {
    refreshDiagnostics();
    await Promise.all([refreshAccountAndMatches(), pollProcesses()]);
    return { config, user, matches, status };
  });
  ipcMain.handle("app:rescan", async () => {
    refreshDiagnostics();
    await pollProcesses();
    addLog("info", "Диагностика системы и папок .replay обновлена");
    emitState();
    return status.diagnostics;
  });

  ipcMain.handle("app:launchRL", async () => {
    refreshDiagnostics();
    const { rlLaunchTarget } = status.diagnostics;
    if (!rlLaunchTarget) {
      throw new Error("Не удалось найти установленную Rocket League (Epic Games / Steam). Запустите игру вручную.");
    }
    if (/^(com\.epicgames\.launcher|steam):\/\//i.test(rlLaunchTarget)) {
      await shell.openExternal(rlLaunchTarget);
    } else {
      await shell.openPath(rlLaunchTarget);
    }
    addLog("ok", "Запускаем Rocket League…");
    notifyUser("info", "Запуск Rocket League", "Игра запускается. Перейдите в Играть → Закрытый матч.");
    return { ok: true };
  });

  ipcMain.handle("app:openDir", async (_e, dirPath: string) => {
    const clean = (dirPath ?? "").trim();
    if (!clean || !fs.existsSync(clean) || !fs.statSync(clean).isDirectory()) {
      throw new Error("Эта папка ещё не создана на компьютере");
    }
    await shell.openPath(clean);
    return { ok: true };
  });

  ipcMain.handle("auth:browser", async () => {
    status.authPending = true;
    emitState();
    addLog("info", "Ожидаем подтверждение входа в браузере…");
    try {
      const res = await api.startBrowserAuth(async (url) => {
        await shell.openExternal(url);
      });
      config.token = res.token;
      api.setToken(res.token);
      saveConfig();
      status.authPending = false;
      addLog("ok", `Вход выполнен: ${res.user.rl_nickname}`);
      notifyUser("ok", "RL Champ Client подключён", `Профиль ${res.user.rl_nickname} синхронизирован.`);
      await refreshAccountAndMatches();
      return { ok: true };
    } catch (err) {
      status.authPending = false;
      emitState();
      throw err;
    }
  });

  ipcMain.handle("auth:cancel", async () => {
    api.abortBrowserAuth();
    status.authPending = false;
    emitState();
    addLog("info", "Ожидание авторизации в браузере отменено");
    return { ok: true };
  });

  ipcMain.handle("auth:token", async (_e, token: string) => {
    const clean = token.trim();
    api.setToken(clean || null);
    config.token = clean || null;
    saveConfig();
    await refreshAccountAndMatches();
    if (user) {
      addLog("ok", `Подключён профиль: ${user.rl_nickname}`);
      notifyUser("ok", "Вход выполнен", `Профиль ${user.rl_nickname} подключён.`);
    }
    return { ok: !!user, error: status.syncError };
  });

  ipcMain.handle("auth:logout", async () => {
    api.abortBrowserAuth();
    config.token = null;
    api.setToken(null);
    user = null;
    matches = [];
    status.authPending = false;
    status.syncError = null;
    saveConfig();
    emitState();
    addLog("info", "Выход выполнен");
  });

  ipcMain.handle("config:update", async (_e, patch: Partial<ClientConfig>) => {
    config = { ...config, ...patch };
    api.setServerUrl(config.serverUrl);
    sos.setUrl(config.sosUrl);
    rcon.configure(config.rconUrl, config.rconPassword);
    refreshDiagnostics();
    saveConfig();
    emitState();
    return config;
  });

  ipcMain.handle("config:pickReplayDir", async () => {
    const res = await dialog.showOpenDialog({ properties: ["openDirectory"], defaultPath: config.replayDir });
    if (res.canceled || !res.filePaths[0]) return null;
    config.replayDir = res.filePaths[0];
    refreshDiagnostics();
    saveConfig();
    emitState();
    addLog("ok", `Выбрана папка .replay: ${config.replayDir}`);
    return config.replayDir;
  });

  ipcMain.handle("match:checkin", async (_e, matchId: string) => {
    const res = await api.checkIn(matchId);
    addLog("ok", res.message);
    notifyUser("ok", "Чек-ин подтверждён", res.message);
    await refreshAccountAndMatches();
    return res;
  });

  ipcMain.handle("match:lobby", async (_e, matchId: string, custom?: { name?: string; password?: string; region?: string }) => {
    const res = await api.ensureLobby(matchId, custom);
    addLog("ok", `Лобби готово: ${res.lobby.lobby_name} / ${res.lobby.lobby_password}`);
    notifyUser("ok", "Лобби создано", `Комната: ${res.lobby.lobby_name} · Пароль: ${res.lobby.lobby_password}`);
    await refreshAccountAndMatches();
    return res;
  });

  ipcMain.handle("match:uploadReplay", async (_e, matchId: string, swapTeams?: boolean) => {
    const m = matches.find((x) => x.id === matchId);
    if (!m) throw new Error("Матч не найден");
    const existingDir = status.diagnostics.replayDirs.find((d) => d.exists)?.path || config.replayDir;
    const picked = await dialog.showOpenDialog({
      title: "Выберите .replay файл матча Rocket League",
      defaultPath: existingDir,
      filters: [{ name: "Rocket League Replay", extensions: ["replay"] }],
      properties: ["openFile"],
    });
    if (picked.canceled || !picked.filePaths[0]) return null;
    const parsed = await watcher.parseSingleFile(picked.filePaths[0]);
    return uploadReplayForMatch(m, parsed, swapTeams);
  });

  ipcMain.handle("match:uploadReplayFile", async (_e, matchId: string, filePath: string, swapTeams?: boolean) => {
    const m = matches.find((x) => x.id === matchId);
    if (!m) throw new Error("Матч не найден");
    if (!filePath || !fs.existsSync(filePath)) throw new Error("Файл реплея не найден на диске");
    const parsed = await watcher.parseSingleFile(filePath);
    const res = await uploadReplayForMatch(m, parsed, swapTeams);
    if (res) {
      status.recentReplays = status.recentReplays.map((r) =>
        r.filePath === filePath ? { ...r, matchedMatchId: m.id, status: "uploaded", statusNote: res.message } : r,
      );
      emitState();
    }
    return res;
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
  app.setAppUserModelId("uz.rlchamp.client");
  loadConfig();
  api.setServerUrl(config.serverUrl);
  api.setToken(config.token);
  sos.setUrl(config.sosUrl);
  rcon.configure(config.rconUrl, config.rconPassword);

  setupIpc();
  createWindow();
  createTray();

  refreshDiagnostics();
  watcher.start();
  sos.start();
  void pollProcesses();
  void refreshAccountAndMatches();

  setInterval(() => {
    refreshDiagnostics();
    void pollProcesses();
  }, 5000);
  setInterval(() => void refreshAccountAndMatches(), 20_000);
});

app.on("before-quit", () => {
  isQuitting = true;
  api.abortBrowserAuth();
  sos.stop();
  rcon.disconnect();
  watcher.stop();
});
