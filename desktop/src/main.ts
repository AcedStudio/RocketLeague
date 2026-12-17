import { app, BrowserWindow, Tray, Menu, ipcMain, dialog, shell, nativeImage, Notification, WebContentsView } from "electron";
import path from "node:path";
import fs from "node:fs";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { ApiClient } from "./api-client";
import { SosBridge } from "./sos-client";
import { RconClient } from "./rcon-client";
import { ReplayWatcher, defaultReplayDir } from "./replay-watcher";
import { formatMapName, isPrivateTournamentReplay, mapReplayTeamsToMatch } from "./replay-parser";
import { collectDiagnostics, discoverReplayDirs, scanLocalReplayHistory } from "./diagnostics";
import type {
  ClientConfig,
  ClientMatch,
  ClientUser,
  DashboardData,
  DetectedReplaySummary,
  ParsedReplay,
  RuntimeStatus,
} from "./types";

const execFileAsync = promisify(execFile);

let win: BrowserWindow | null = null;
let webView: WebContentsView | null = null;
let tray: Tray | null = null;
let isQuitting = false;
let emitTimer: NodeJS.Timeout | null = null;
let lastEmitAt = 0;
let syncedWebToken: string | null = null;
let pendingDeepLink: string | null = extractDeepLink(process.argv);
let savedNormalBounds: { x: number; y: number; width: number; height: number; maximized: boolean } | null = null;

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
  festiveTheme: true,
  selectedMatchId: null,
  uploadedGuids: [],
};

let config: ClientConfig = { ...DEFAULT_CONFIG };
let user: ClientUser | null = null;
let matches: ClientMatch[] = [];
let dashboard: DashboardData | null = null;

const status: RuntimeStatus = {
  rocketLeagueRunning: false,
  bakkesModRunning: false,
  sosConnected: false,
  rconConnected: false,
  watcherActive: false,
  authPending: false,
  miniMode: false,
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
  replayHistory: null,
  logs: [],
};

function extractDeepLink(argv: string[]): string | null {
  return argv.find((a) => typeof a === "string" && /^rlchamp:\/\//i.test(a.trim()))?.trim() ?? null;
}

function isAllowedServerOrigin(candidate: string): boolean {
  try {
    const u = new URL(candidate);
    if (u.protocol === "https:" && (u.hostname === "rlchamp.uz" || u.hostname === "www.rlchamp.uz")) return true;
    if (u.protocol === "http:" && (u.hostname === "localhost" || u.hostname === "127.0.0.1")) return true;
    return false;
  } catch {
    return false;
  }
}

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
    win.webContents.send("state:update", { config, user, matches, dashboard, status });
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
      // ignore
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
  status.recentReplays = [entry, ...status.recentReplays.filter((x) => x.filePath !== entry.filePath)].slice(0, 10);
  emitState();
}

function refreshReplayHistory() {
  const dirs = discoverReplayDirs(getDocRoots(), config.replayDir)
    .filter((d) => d.exists)
    .map((d) => d.path);
  const hints = user
    ? [user.epic_id ?? "", user.epic_username ?? "", user.rl_nickname, user.rl_id].filter(Boolean)
    : [];
  status.replayHistory = scanLocalReplayHistory(dirs, hints, 20);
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
  refreshReplayHistory();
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
    refreshReplayHistory();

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
        notifyUser("ok", `Соперник на месте (${oppName || `#${m.number}`})`, "Соперник прошёл чек-ин и готов играть!", true);
      }
    }

    const oldIds = new Set((old.events ?? []).map((e) => e.id));
    for (const ev of m.events ?? []) {
      if (oldIds.has(ev.id)) continue;
      if (ev.actor && user && ev.actor !== user.rl_nickname && ev.text.startsWith("Сообщение:")) {
        notifyUser("info", `Сообщение в матче #${m.number} (${ev.actor})`, ev.text.replace(/^Сообщение:\s*/, ""), true);
      }
    }
  }
}

async function refreshAccountAndMatches() {
  if (!config.token) {
    user = null;
    matches = [];
    dashboard = null;
    status.syncError = null;
    emitState();
    return;
  }
  try {
    const prevMatches = matches;
    const [me, matchList, dash] = await Promise.all([
      api.me(),
      api.matches(),
      api.dashboard().catch(() => dashboard),
    ]);
    user = me.user;
    matches = matchList;
    dashboard = dash ?? null;
    status.lastSyncedAt = new Date().toLocaleTimeString("ru-RU", { hour: "2-digit", minute: "2-digit", second: "2-digit" });
    status.syncError = null;
    if (!config.selectedMatchId || !matches.some((m) => m.id === config.selectedMatchId)) {
      config.selectedMatchId = (matches.find((m) => m.status === "live") ?? matches[0])?.id ?? null;
      saveConfig();
    }
    if (!status.replayHistory) refreshReplayHistory();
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

function emitWebNav() {
  if (!win || win.isDestroyed() || !webView) return;
  const wc = webView.webContents;
  const url = wc.getURL();
  let routePath = "/";
  try {
    const u = new URL(url);
    routePath = u.pathname + u.search;
  } catch {
    // ignore
  }
  win.webContents.send("view:nav", {
    url,
    path: routePath,
    canGoBack: wc.canGoBack(),
    canGoForward: wc.canGoForward(),
    loading: wc.isLoading(),
    title: wc.getTitle(),
  });
}

function ensureWebView(): WebContentsView {
  if (webView) return webView;
  webView = new WebContentsView({
    webPreferences: {
      partition: "persist:rlchamp",
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  const baseUa = win?.webContents.getUserAgent() || "Mozilla/5.0";
  webView.webContents.setUserAgent(`${baseUa} RLChampClient/2.1`);
  webView.setVisible(false);

  const wc = webView.webContents;
  wc.on("did-start-loading", emitWebNav);
  wc.on("did-stop-loading", emitWebNav);
  wc.on("did-navigate", emitWebNav);
  wc.on("did-navigate-in-page", emitWebNav);
  wc.on("page-title-updated", emitWebNav);
  wc.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) void shell.openExternal(url);
    return { action: "deny" };
  });

  win?.contentView.addChildView(webView);
  return webView;
}

async function navigateEmbeddedSite(routePath: string, bounds?: { x: number; y: number; width: number; height: number }) {
  if (!win) return;
  const cleanPath = routePath.startsWith("/") ? routePath : `/${routePath}`;
  const v = ensureWebView();
  if (bounds && bounds.width > 10 && bounds.height > 10) {
    v.setBounds({
      x: Math.round(bounds.x),
      y: Math.round(bounds.y),
      width: Math.round(bounds.width),
      height: Math.round(bounds.height),
    });
  }
  v.setVisible(true);

  if (config.token && syncedWebToken !== config.token) {
    try {
      const ticket = await api.mintWebTicket(cleanPath);
      syncedWebToken = config.token;
      await v.webContents.loadURL(`${config.serverUrl}${ticket.url}`);
      return;
    } catch (err) {
      addLog("warn", `Web SSO: ${(err as Error).message}`);
    }
  }
  await v.webContents.loadURL(`${config.serverUrl}${cleanPath}`);
}

function showWindow() {
  if (!win) return;
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
}

function toggleMiniWindow() {
  if (!win) return;
  if (!status.miniMode) {
    const maximized = win.isMaximized();
    if (maximized) win.unmaximize();
    const b = win.getBounds();
    savedNormalBounds = { ...b, maximized };
    webView?.setVisible(false);
    win.setMinimumSize(360, 260);
    win.setBounds({ x: b.x, y: b.y, width: 420, height: 325 });
    win.setAlwaysOnTop(true, "floating");
    status.miniMode = true;
  } else {
    win.setAlwaysOnTop(false);
    win.setMinimumSize(980, 660);
    if (savedNormalBounds) {
      win.setBounds({
        x: savedNormalBounds.x,
        y: savedNormalBounds.y,
        width: savedNormalBounds.width,
        height: savedNormalBounds.height,
      });
      if (savedNormalBounds.maximized) win.maximize();
    } else {
      win.setSize(1320, 860);
    }
    status.miniMode = false;
  }
  emitState();
}

async function handleDeepLink(rawUrl: string) {
  showWindow();
  let u: URL;
  try {
    u = new URL(rawUrl);
  } catch {
    return;
  }
  if (u.protocol.toLowerCase() !== "rlchamp:") return;

  const action = (u.hostname || u.pathname.replace(/^\/+/, "")).toLowerCase();
  const serverParam = u.searchParams.get("server");
  if (serverParam && isAllowedServerOrigin(serverParam)) {
    config.serverUrl = serverParam.replace(/\/+$/, "");
    api.setServerUrl(config.serverUrl);
    saveConfig();
  }

  if (action === "auth") {
    const code = u.searchParams.get("code");
    if (!code) return;
    try {
      addLog("info", "Подключаем аккаунт по ссылке с сайта…");
      const exchanged = await api.exchangeCode(code);
      config.token = exchanged.token;
      api.setToken(exchanged.token);
      syncedWebToken = null;
      saveConfig();
      await refreshAccountAndMatches();
      addLog("ok", `Вход с сайта выполнен: ${exchanged.user.rl_nickname}`);
      notifyUser("ok", "RL Champ Client подключён!", `Добро пожаловать, ${exchanged.user.rl_nickname}`, true);
      win?.webContents.send("app:deeplink", { tab: "hub" });
    } catch (err) {
      addLog("err", `Ошибка deep-link входа: ${(err as Error).message}`);
      notifyUser("err", "Ошибка входа с сайта", (err as Error).message);
    }
  } else if (action === "open") {
    const p = u.searchParams.get("path") || "/";
    if (p.startsWith("/")) {
      win?.webContents.send("app:deeplink", { tab: "platform", path: p });
    }
  } else if (action === "match") {
    const matchId = u.pathname.replace(/^\/+/, "") || u.searchParams.get("id") || "";
    if (matchId) {
      config.selectedMatchId = matchId;
      saveConfig();
      emitState();
    }
    win?.webContents.send("app:deeplink", { tab: "matches", matchId });
  }
}

function createWindow() {
  win = new BrowserWindow({
    width: 1320,
    height: 860,
    minWidth: 980,
    minHeight: 660,
    backgroundColor: "#040d1b",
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
  tray.setToolTip("RL Champ Client — Зимний лаунчер");
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: "Открыть RL Champ Client", click: showWindow },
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
  tray.on("double-click", showWindow);
}

function setupIpc() {
  ipcMain.handle("state:get", () => {
    refreshDiagnostics();
    if (!status.replayHistory) refreshReplayHistory();
    return { config, user, matches, dashboard, status };
  });
  ipcMain.handle("state:refresh", async () => {
    refreshDiagnostics();
    refreshReplayHistory();
    await Promise.all([refreshAccountAndMatches(), pollProcesses()]);
    return { config, user, matches, dashboard, status };
  });
  ipcMain.handle("app:rescan", async () => {
    refreshDiagnostics();
    refreshReplayHistory();
    await pollProcesses();
    addLog("info", "Диагностика системы и .replay обновлены");
    emitState();
    return status.diagnostics;
  });
  ipcMain.handle("app:scanReplays", async () => {
    refreshReplayHistory();
    emitState();
    return status.replayHistory;
  });

  ipcMain.handle("app:claimDaily", async () => {
    const res = await api.claimDailyBonus();
    addLog("ok", `Бонус дня получен: +${res.amount} монет (серия ${res.streak} дн.)`);
    await refreshAccountAndMatches();
    return res;
  });

  ipcMain.handle("app:claimQuest", async (_e, ref: string) => {
    const res = await api.claimQuest(ref);
    addLog("ok", `Квест выполнен: +${res.xp} XP и +${res.coins} монет`);
    await refreshAccountAndMatches();
    return res;
  });

  ipcMain.handle("app:toggleMini", () => {
    toggleMiniWindow();
    return { miniMode: status.miniMode };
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
      syncedWebToken = null;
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
    syncedWebToken = null;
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
    syncedWebToken = null;
    user = null;
    matches = [];
    dashboard = null;
    status.authPending = false;
    status.syncError = null;
    if (webView) {
      webView.setVisible(false);
      await webView.webContents.session.clearStorageData({ storages: ["cookies"] }).catch(() => {});
    }
    saveConfig();
    emitState();
    addLog("info", "Выход выполнен");
  });

  ipcMain.handle("config:update", async (_e, patch: Partial<ClientConfig>) => {
    const serverChanged = patch.serverUrl && patch.serverUrl !== config.serverUrl;
    config = { ...config, ...patch };
    api.setServerUrl(config.serverUrl);
    if (serverChanged) syncedWebToken = null;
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
    refreshReplayHistory();
    saveConfig();
    emitState();
    addLog("ok", `Выбрана папка .replay: ${config.replayDir}`);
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
    addLog("ok", `Лобби готово: ${res.lobby.lobby_name} / ${res.lobby.lobby_password}`);
    await refreshAccountAndMatches();
    return res;
  });

  ipcMain.handle("match:chat", async (_e, matchId: string, message: string) => {
    const res = await api.sendMatchChat(matchId, message);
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

  ipcMain.handle("view:navigate", async (_e, routePath: string, bounds?: { x: number; y: number; width: number; height: number }) => {
    await navigateEmbeddedSite(routePath, bounds);
  });

  ipcMain.handle("view:bounds", (_e, bounds: { x: number; y: number; width: number; height: number }) => {
    if (!webView || !bounds || bounds.width <= 10 || bounds.height <= 10) return;
    webView.setBounds({
      x: Math.round(bounds.x),
      y: Math.round(bounds.y),
      width: Math.round(bounds.width),
      height: Math.round(bounds.height),
    });
  });

  ipcMain.handle("view:hide", () => {
    webView?.setVisible(false);
  });

  ipcMain.handle("view:back", () => {
    if (webView?.webContents.canGoBack()) webView.webContents.goBack();
  });

  ipcMain.handle("view:forward", () => {
    if (webView?.webContents.canGoForward()) webView.webContents.goForward();
  });

  ipcMain.handle("view:reload", () => {
    webView?.webContents.reload();
  });
}

const gotSingleLock = app.requestSingleInstanceLock();
if (!gotSingleLock) {
  app.quit();
} else {
  app.on("second-instance", (_e, argv) => {
    showWindow();
    const link = extractDeepLink(argv);
    if (link) void handleDeepLink(link);
  });

  if (process.defaultApp && process.argv.length >= 2) {
    app.setAsDefaultProtocolClient("rlchamp", process.execPath, [path.resolve(process.argv[1])]);
  } else {
    app.setAsDefaultProtocolClient("rlchamp");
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
    await refreshAccountAndMatches();
    refreshReplayHistory();

    if (pendingDeepLink) {
      const link = pendingDeepLink;
      pendingDeepLink = null;
      await handleDeepLink(link);
    }

    setInterval(() => {
      refreshDiagnostics();
      void pollProcesses();
    }, 5000);
    setInterval(() => void refreshAccountAndMatches(), 20_000);
  });
}

app.on("before-quit", () => {
  isQuitting = true;
  api.abortBrowserAuth();
  sos.stop();
  rcon.disconnect();
  watcher.stop();
});
