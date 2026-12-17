/* RL Champ Client v2.1 — Clean 4-Tab Winter/New Year Esports Launcher */
const topBarEl = document.getElementById("topBar");
const garlandEl = document.getElementById("garlandBar");
const brandSubEl = document.getElementById("brandSub");
const appEl = document.getElementById("app");
const sidebarEl = document.getElementById("sidebar");
const webFrameEl = document.getElementById("webFrame");
const webSubbarEl = document.getElementById("webSubbar");
const webHostEl = document.getElementById("webHost");
const webControlsEl = document.getElementById("webControls");
const webUrlBadgeEl = document.getElementById("webUrlBadge");
const btnBack = document.getElementById("btnBack");
const btnFwd = document.getElementById("btnFwd");
const btnReload = document.getElementById("btnReload");
const btnOpenExt = document.getElementById("btnOpenExt");
const pillsEl = document.getElementById("statusPills");
const userBarEl = document.getElementById("userBar");
const toastHost = document.getElementById("toastHost");
const snowCanvas = document.getElementById("snowCanvas");
const fxCanvas = document.getElementById("fxCanvas");

let state = {
  config: { festiveTheme: true },
  user: null,
  matches: [],
  dashboard: null,
  status: { logs: [], recentReplays: [], diagnostics: { replayDirs: [], watchedDirs: [] } },
};

let activeSection = "hub"; // "hub" | "matches" | "platform" | "diagnostics"
let activeWebPath = "/competitions";
let currentWebUrl = "";
const drafts = Object.create(null);
const openSpoilers = new Set();

function el(tag, attrs = {}, children = []) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === undefined || v === null) continue;
    if (k === "class") node.className = v;
    else if (k === "onClick") node.addEventListener("click", v);
    else if (k === "onChange") node.addEventListener("change", v);
    else if (k === "onInput") node.addEventListener("input", v);
    else if (k === "onKeyDown") node.addEventListener("keydown", v);
    else if (k === "checked") node.checked = Boolean(v);
    else if (k === "disabled") node.disabled = Boolean(v);
    else node.setAttribute(k, String(v));
  }
  for (const ch of Array.isArray(children) ? children : [children]) {
    if (ch === null || ch === undefined || ch === false) continue;
    node.appendChild(typeof ch === "string" || typeof ch === "number" ? document.createTextNode(String(ch)) : ch);
  }
  return node;
}

function spoiler(key, title, children) {
  const details = el(
    "details",
    { class: "spoiler", ...(openSpoilers.has(key) ? { open: "open" } : {}) },
    [el("summary", {}, title), ...(Array.isArray(children) ? children : [children])],
  );
  details.addEventListener("toggle", () => {
    if (details.open) openSpoilers.add(key);
    else openSpoilers.delete(key);
  });
  return details;
}

// ---------- Festive Snowfall + Celebration Confetti ----------
(function setupFestiveFX() {
  for (let i = 0; i < 24; i++) {
    garlandEl.appendChild(el("span", { class: `bulb b${(i % 4) + 1}` }));
  }

  const sctx = snowCanvas.getContext("2d");
  const flakes = Array.from({ length: 48 }, () => ({
    x: Math.random(),
    y: Math.random(),
    r: 1.2 + Math.random() * 2.4,
    vy: 0.0005 + Math.random() * 0.0011,
    vx: (Math.random() - 0.5) * 0.00035,
    a: 0.25 + Math.random() * 0.55,
  }));

  function resize() {
    snowCanvas.width = window.innerWidth;
    snowCanvas.height = window.innerHeight;
    fxCanvas.width = window.innerWidth;
    fxCanvas.height = window.innerHeight;
  }
  window.addEventListener("resize", resize);
  resize();

  function tickSnow() {
    if (document.body.classList.contains("festive") && !document.hidden) {
      const w = snowCanvas.width;
      const h = snowCanvas.height;
      sctx.clearRect(0, 0, w, h);
      for (const f of flakes) {
        f.y += f.vy;
        f.x += f.vx + Math.sin(f.y * 12) * 0.00018;
        if (f.y > 1.02) {
          f.y = -0.02;
          f.x = Math.random();
        }
        if (f.x > 1.02) f.x = -0.02;
        if (f.x < -0.02) f.x = 1.02;
        sctx.fillStyle = `rgba(225, 245, 255, ${f.a})`;
        sctx.beginPath();
        sctx.arc(f.x * w, f.y * h, f.r, 0, Math.PI * 2);
        sctx.fill();
      }
    }
    requestAnimationFrame(tickSnow);
  }
  requestAnimationFrame(tickSnow);
})();

const confettiParticles = [];
let confettiRunning = false;
function burstConfetti(cx = window.innerWidth * 0.6, cy = window.innerHeight * 0.35) {
  const colors = ["#ffe28c", "#37befe", "#43d9a0", "#ff6b7f", "#ffffff"];
  for (let i = 0; i < 48; i++) {
    const angle = Math.random() * Math.PI * 2;
    const speed = 2.5 + Math.random() * 6.5;
    confettiParticles.push({
      x: cx,
      y: cy,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed - 2.2,
      size: 4 + Math.random() * 5,
      color: colors[i % colors.length],
      life: 1,
    });
  }
  if (!confettiRunning) {
    confettiRunning = true;
    const ctx = fxCanvas.getContext("2d");
    const step = () => {
      ctx.clearRect(0, 0, fxCanvas.width, fxCanvas.height);
      for (let i = confettiParticles.length - 1; i >= 0; i--) {
        const p = confettiParticles[i];
        p.x += p.vx;
        p.y += p.vy;
        p.vy += 0.16;
        p.life -= 0.018;
        if (p.life <= 0) confettiParticles.splice(i, 1);
        else {
          ctx.globalAlpha = p.life;
          ctx.fillStyle = p.color;
          ctx.fillRect(p.x, p.y, p.size, p.size * 0.65);
        }
      }
      ctx.globalAlpha = 1;
      if (confettiParticles.length > 0) requestAnimationFrame(step);
      else confettiRunning = false;
    };
    requestAnimationFrame(step);
  }
}

function playTone(kind) {
  if (!state.config?.soundEnabled) return;
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    const notes = kind === "ok" ? [587, 784, 988] : kind === "warn" ? [523, 440] : kind === "err" ? [260] : [587, 740];
    notes.forEach((hz, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = kind === "err" ? "triangle" : "sine";
      osc.frequency.setValueAtTime(hz, now + idx * 0.07);
      gain.gain.setValueAtTime(0.055, now + idx * 0.07);
      gain.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.07 + 0.22);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + idx * 0.07);
      osc.stop(now + idx * 0.07 + 0.24);
    });
    setTimeout(() => ctx.close().catch(() => {}), 550);
  } catch {
    // ignore
  }
}

function showToast(kind, title, body) {
  const card = el("div", { class: `toast ${kind}` }, [
    el("strong", {}, title),
    body ? el("small", {}, body) : null,
  ]);
  toastHost.appendChild(card);
  playTone(kind);
  setTimeout(() => card.remove(), 4500);
}

window.rlClient.onNotify((n) => {
  showToast(n.kind || "info", n.title || "", n.body || "");
  if (n.kind === "ok") burstConfetti();
});

window.rlClient.onWebNav((info) => {
  currentWebUrl = info.url || "";
  btnBack.disabled = !info.canGoBack;
  btnFwd.disabled = !info.canGoForward;
  webUrlBadgeEl.textContent = info.loading ? "Загрузка…" : info.path || "/";
  if (activeSection === "platform" && info.path) renderWebSubbar(info.path);
});

window.rlClient.onDeepLinkRoute((payload) => {
  if (!payload) return;
  if ((payload.tab === "web" || payload.tab === "platform") && payload.path) openPlatformPage(payload.path);
  else if (payload.tab === "matches") setSection("matches");
  else setSection("hub");
});

btnBack.addEventListener("click", () => window.rlClient.webBack());
btnFwd.addEventListener("click", () => window.rlClient.webForward());
btnReload.addEventListener("click", () => window.rlClient.webReload());
btnOpenExt.addEventListener("click", () => window.rlClient.openExternal(currentWebUrl || state.config.serverUrl || "https://rlchamp.uz"));

function getHostRect() {
  const r = webHostEl.getBoundingClientRect();
  return { x: r.left, y: r.top, width: r.width, height: r.height };
}

const webResizeObserver = new ResizeObserver(() => {
  if (activeSection === "platform" && !webFrameEl.hidden && !state.status?.miniMode) {
    window.rlClient.webSetBounds(getHostRect());
  }
});
webResizeObserver.observe(webHostEl);
window.addEventListener("resize", () => {
  if (activeSection === "platform" && !webFrameEl.hidden && !state.status?.miniMode) {
    window.rlClient.webSetBounds(getHostRect());
  }
});

function setSection(section) {
  activeSection = section;
  if (section === "platform" && (state.config?.token || state.user) && !state.status?.miniMode) {
    appEl.hidden = true;
    webFrameEl.hidden = false;
    webControlsEl.hidden = false;
    renderHeader();
    renderSidebar();
    renderWebSubbar(activeWebPath);
    requestAnimationFrame(() => window.rlClient.webNavigate(activeWebPath, getHostRect()));
  } else {
    appEl.hidden = false;
    webFrameEl.hidden = true;
    webControlsEl.hidden = true;
    window.rlClient.webHide();
    render();
  }
}

function openPlatformPage(routePath) {
  activeWebPath = routePath;
  setSection("platform");
}

async function runAction(fn, okToastTitle, celebrate = false) {
  try {
    const res = await fn();
    if (okToastTitle && res !== null && res !== undefined) {
      showToast("ok", okToastTitle, res?.message || "");
      if (celebrate) burstConfetti();
    }
    return res;
  } catch (err) {
    showToast("err", "Не получилось выполнить", err?.message || String(err));
    playTone("err");
    return null;
  }
}

function copyText(text, label) {
  if (!text) return;
  navigator.clipboard.writeText(text).then(
    () => showToast("ok", `Скопировано: ${label}`, text),
    () => showToast("err", "Ошибка копирования", "Скопируйте вручную из поля"),
  );
}

function draftInput(key, initialValue, attrs = {}) {
  const value = Object.prototype.hasOwnProperty.call(drafts, key) ? drafts[key] : initialValue ?? "";
  return el("input", {
    ...attrs,
    "data-draft": key,
    value,
    onInput: (e) => {
      drafts[key] = e.target.value;
    },
  });
}

function isUserTyping() {
  const active = document.activeElement;
  if (!active || !appEl.contains(active)) return false;
  return active.tagName === "INPUT" || active.tagName === "TEXTAREA" || active.tagName === "SELECT";
}

function fmtDateTime(iso) {
  if (!iso) return "По договорённости";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleString("ru-RU", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
}

function fmtDuration(sec) {
  if (!sec || sec <= 0) return "";
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}

function newYearCountdownText() {
  const now = new Date();
  const nextYear = now.getMonth() === 11 ? now.getFullYear() + 1 : now.getFullYear();
  const target = new Date(nextYear, 0, 1, 0, 0, 0);
  const diff = target.getTime() - now.getTime();
  if (diff <= 0) return "С Новым годом!";
  const d = Math.floor(diff / 86_400_000);
  const h = Math.floor((diff % 86_400_000) / 3_600_000);
  const m = Math.floor((diff % 3_600_000) / 60_000);
  return `До ${nextYear}: ${d}д ${h}ч ${m}м`;
}

function pill(variantClass, label, tooltip, onClick) {
  return el("button", { class: `pill ${variantClass}`, title: tooltip, onClick }, `${variantClass === "ok" ? "●" : "○"} ${label}`);
}

function renderHeader() {
  const s = state.status || {};
  const festive = state.config?.festiveTheme !== false;
  document.body.classList.toggle("festive", festive);
  brandSubEl.textContent = festive ? "❄️ Winter Edition v2.1" : "Desktop Launcher v2.1";

  if (s.miniMode) {
    topBarEl.hidden = true;
    return;
  }
  topBarEl.hidden = false;

  const openDiag = () => setSection("diagnostics");
  pillsEl.replaceChildren(
    pill(s.rocketLeagueRunning ? "ok" : "muted-pill", s.rocketLeagueRunning ? "RL в игре" : "RL не запущена", "Диагностика и запуск игры", openDiag),
    pill(s.watcherActive ? "ok" : "warn", s.watcherActive ? ".replay авто" : ".replay ждёт", "Автоматическое считывание реплеев", openDiag),
    pill(s.sosConnected ? "ok" : "muted-pill", s.sosConnected ? "SOS эфир ✓" : "SOS (опц.)", "Прямой эфир через BakkesMod SOS", openDiag),
  );

  if (state.user) {
    userBarEl.replaceChildren(
      el("button", { class: "btn btn-ghost btn-sm", onClick: () => runAction(() => window.rlClient.refresh(), "Данные обновлены") }, "↻ Обновить"),
      el("button", { class: "btn btn-ghost btn-sm", onClick: () => window.rlClient.logout() }, "Выйти"),
    );
  } else {
    userBarEl.replaceChildren(el("span", { class: "faint small" }, "Не авторизован"));
  }
}

function renderSidebar() {
  if (!state.user || state.status?.miniMode) {
    sidebarEl.hidden = true;
    return;
  }
  sidebarEl.hidden = false;

  const s = state.status || {};
  const matches = state.matches || [];
  const dash = state.dashboard;
  const urgentCount = matches.filter((m) => (m.my_side && getCheckinState(m).canClick) || !m.lobby_name).length;
  const needsDiagAttn = !s.watcherActive || (s.recentReplays || []).some((r) => r.status === "needs_side");

  const navBtn = (id, icon, label, badgeText = null, badgeClass = "") =>
    el(
      "button",
      {
        class: `nav-item${activeSection === id ? " active" : ""}`,
        onClick: () => setSection(id),
      },
      [
        el("span", {}, `${icon} ${label}`),
        badgeText !== null && badgeText !== undefined ? el("span", { class: `nav-badge ${badgeClass}` }, badgeText) : null,
      ],
    );

  sidebarEl.replaceChildren(
    el("div", { class: "nav-user" }, [
      el("strong", {}, state.user.rl_nickname),
      el("div", { class: "nav-metrics" }, [
        dash?.level ? el("span", { class: "metric-chip cyan" }, `Ур. ${dash.level.level}`) : null,
        dash?.wallet ? el("span", { class: "metric-chip gold" }, `${dash.wallet.balance} 🪙`) : null,
        state.user.epic_id
          ? el("span", { class: "metric-chip", style: "color:var(--ok)" }, "✓ Epic")
          : el("button", { class: "metric-chip", style: "cursor:pointer;color:var(--warn)", onClick: () => openPlatformPage("/me") }, "+ Epic"),
      ]),
    ]),

    el("div", { class: "nav-section" }, [
      el("div", { class: "nav-title" }, "Разделы программы"),
      navBtn("hub", "🎄", "Главный хаб", dash && !dash.wallet.dailyClaimed ? "🎁" : null),
      navBtn("matches", "⚔️", "Матчи RL", urgentCount || matches.length || null, urgentCount ? "" : "cyan"),
      navBtn("platform", "🏆", "Платформа"),
      navBtn("diagnostics", "⚙️", "Система и Реплеи", needsDiagAttn ? "!" : null),
    ]),

    el("div", { class: "nav-footer" }, [
      el(
        "button",
        {
          class: "btn btn-gold",
          disabled: !s.diagnostics?.rlLaunchTarget,
          onClick: () => runAction(() => window.rlClient.launchRocketLeague(), "Запускаем Rocket League"),
        },
        s.rocketLeagueRunning ? "● Rocket League открыта" : "▶ Запустить Rocket League",
      ),
      !s.diagnostics?.rlLaunchTarget
        ? el("span", { class: "faint small", style: "font-size:11px;text-align:center" }, "Откройте игру через Epic/Steam")
        : null,
    ]),
  );
}

const PLATFORM_TABS = [
  { route: "/competitions", label: "🏆 Турниры" },
  { route: "/players", label: "🃏 Рейтинг и карточки" },
  { route: "/pass", label: "🎖️ Боевой пропуск" },
  { route: "/shop", label: "🛒 Магазин" },
  { route: "/duels", label: "⚡ Дуэли" },
  { route: "/events", label: "🎉 События" },
  { route: "/bets", label: "🎯 Прогнозы" },
  { route: "/clubs", label: "🛡️ Клубы" },
  { route: "/live", label: "🔴 Эфир" },
  { route: "/me", label: "👤 Профиль" },
];

function renderWebSubbar(activePath) {
  const isStaff = state.user && (state.user.role === "admin" || state.user.role === "superadmin" || state.user.role === "referee");
  const tabs = [...PLATFORM_TABS];
  if (isStaff) tabs.push({ route: state.user.role === "referee" ? "/referee" : "/admin", label: "⚖️ Управление" });

  webSubbarEl.hidden = false;
  webSubbarEl.replaceChildren(
    ...tabs.map((item) =>
      el(
        "button",
        {
          class: `subpill${activePath.startsWith(item.route) ? " active" : ""}`,
          onClick: () => openPlatformPage(item.route),
        },
        item.label,
      ),
    ),
  );
}

function renderAuthView() {
  const s = state.status || {};
  const urlInput = draftInput("serverUrl", state.config.serverUrl || "https://rlchamp.uz", { class: "input" });
  const tokenInput = draftInput("tokenInput", "", { class: "input", placeholder: "rlc_... (вставьте токен из /me)" });

  const card = el("div", { class: "auth-card fade-in" }, [
    el("div", { class: "auth-hero" }, [
      el("img", { src: "../../assets/icon.png", alt: "RL Champ" }),
      el("div", {}, [
        el("h2", { style: "margin:0" }, "❄️ Зимний лаунчер RL Championship"),
        el("p", { class: "muted small", style: "margin:3px 0 0" }, "Всё для турниров, прогресса, лобби и .replay в одном окне"),
      ]),
    ]),
    el("ul", { class: "auth-list" }, [
      el("li", {}, "Главный хаб: монеты, ежедневные бонусы, задания и Боевой пропуск"),
      el("li", {}, "Матч-центр RL: чек-ин, чат, лобби, мини-окно поверх игры и авто-.replay"),
      el("li", {}, "Вся платформа rlchamp.uz внутри вкладки «Платформа» без лишних входов"),
    ]),
    s.authPending
      ? el("div", { class: "guide-banner info" }, [
          el("div", {}, [
            el("strong", {}, "Ждём подтверждения в браузере…"),
            el("span", {}, "Войдите на rlchamp.uz в открывшейся вкладке и нажмите «Разрешить подключение»."),
          ]),
          el("button", { class: "btn btn-ghost btn-sm", onClick: () => window.rlClient.authCancel() }, "Отменить"),
        ])
      : el("div", { class: "row" }, [
          el(
            "button",
            {
              class: "btn btn-gold btn-lg",
              style: "flex:1",
              onClick: async () => {
                await window.rlClient.updateConfig({ serverUrl: urlInput.value.trim() || "https://rlchamp.uz" });
                await runAction(() => window.rlClient.authBrowser());
              },
            },
            "Войти через сайт (1 клик)",
          ),
          el(
            "button",
            {
              class: "btn btn-ghost btn-lg",
              onClick: () => window.rlClient.openExternal(`${urlInput.value.trim() || "https://rlchamp.uz"}/signup?next=%2Fapp%3Fwelcome%3D1`),
            },
            "Регистрация на сайте",
          ),
        ]),
    s.syncError ? el("div", { class: "alert-card small" }, s.syncError) : null,
    spoiler("manualToken", "Войти по токену вручную (если браузер не открылся)", [
      el("div", { style: "display:grid;gap:8px" }, [
        el("span", { class: "muted small" }, "Откройте профиль на сайте (/me#client) и нажмите «Создать токен вручную»."),
        el("div", { class: "row" }, [
          el("div", { style: "flex:1" }, tokenInput),
          el(
            "button",
            {
              class: "btn btn-sm",
              onClick: async () => {
                await window.rlClient.updateConfig({ serverUrl: urlInput.value.trim() || "https://rlchamp.uz" });
                const res = await window.rlClient.authToken(tokenInput.value);
                if (!res.ok) showToast("err", "Токен не подошёл", res.error || "Проверьте правильность токена");
              },
            },
            "Подключить",
          ),
        ]),
      ]),
    ]),
    spoiler("authServerUrl", "Адрес сервера (по умолчанию rlchamp.uz)", [
      el("label", { class: "field" }, [el("span", {}, "URL платформы"), urlInput]),
    ]),
  ]);

  appEl.replaceChildren(card);
}

// ---------- SECTION 1: HUB ----------
function renderHubTab() {
  const dash = state.dashboard;
  const matches = state.matches || [];
  const nextMatch = matches.find((m) => m.status === "live") || matches[0] || null;
  const festive = state.config?.festiveTheme !== false;

  const dailyBtn = dash
    ? dash.wallet.dailyClaimed
      ? el("span", { class: "next-badge ok" }, `✓ Бонус получен · Серия ${dash.wallet.streak} дн.`)
      : el(
          "button",
          {
            class: "btn btn-gold btn-lg",
            onClick: async () => {
              const res = await runAction(() => window.rlClient.claimDailyBonus());
              if (res?.ok) {
                showToast("ok", `🎁 +${res.amount} монет!`, `Новогодняя серия входов: ${res.streak} дн.`);
                burstConfetti();
              }
            },
          },
          "🎁 Забрать ежедневный бонус",
        )
    : null;

  const hero = el("div", { class: "festive-hero fade-in" }, [
    el("div", { style: "display:grid;gap:8px;max-width:600px" }, [
      el("div", { class: "row" }, [
        festive ? el("span", { class: "ny-chip" }, `❄️ ${newYearCountdownText()}`) : null,
        state.user?.epic_id ? el("span", { class: "next-badge ok" }, "✓ Epic Games подтверждён") : null,
      ]),
      el("h1", { style: "margin:0;font-size:24px;line-height:1.15" }, `${festive ? "С наступающим, " : "Привет, "}${state.user.rl_nickname}!`),
      el("div", { class: "hero-kpis" }, [
        el("div", { class: "kpi-pill" }, [el("small", {}, "Рейтинг OVR"), el("strong", {}, dash?.card ? `${dash.card.ovr}` : "60")]),
        el("div", { class: "kpi-pill" }, [el("small", {}, "ELO"), el("strong", {}, dash?.card ? `${dash.card.rating}` : "1000")]),
        el("div", { class: "kpi-pill" }, [el("small", {}, "Баланс"), el("strong", { style: "color:var(--gold-bright)" }, dash?.wallet ? `${dash.wallet.balance} 🪙` : "—")]),
        el("div", { class: "kpi-pill" }, [el("small", {}, "Победы"), el("strong", { style: "color:var(--ok)" }, dash?.card ? `${dash.card.winRate}%` : "0%")]),
      ]),
    ]),
    el("div", { style: "display:grid;gap:10px;justify-items:end" }, [
      dailyBtn,
      el("div", { class: "row" }, [
        el("button", { class: "btn btn-sm", onClick: () => openPlatformPage("/competitions") }, "🏆 Все турниры"),
        el("button", { class: "btn btn-ghost btn-sm", onClick: () => openPlatformPage("/shop") }, "🛒 Магазин"),
      ]),
    ]),
  ]);

  const matchQuickCard = nextMatch
    ? el("div", { class: "panel", style: "border-color:rgba(235, 192, 86, 0.45)" }, [
        el("div", { class: "row between" }, [
          el("strong", {}, `⚔️ Ваш ближайший матч: ${nextMatch.home_name || "TBD"} vs ${nextMatch.away_name || "TBD"}`),
          el("button", { class: "btn btn-gold btn-sm", onClick: () => setSection("matches") }, "Открыть матч-центр →"),
        ]),
        el("span", { class: "muted small" }, `${nextMatch.competition_name} · Bo${nextMatch.best_of} · ${nextMatch.lobby_name ? `Лобби: ${nextMatch.lobby_name} / ${nextMatch.lobby_password}` : "Лобби ещё не создано"}`),
      ])
    : null;

  const passCard = dash
    ? el("div", { class: "panel" }, [
        el("div", { class: "row between" }, [
          el("strong", {}, `🎖️ ${dash.pass.seasonName} · Уровень ${dash.pass.tier}`),
          el("button", { class: "btn btn-ghost btn-sm", onClick: () => openPlatformPage("/pass") }, "Все награды →"),
        ]),
        el("div", { class: "progress-track" }, el("div", { class: "progress-fill", style: `width:${Math.max(4, Math.min(100, dash.pass.progress))}%` })),
        el("div", { class: "row between small muted" }, [
          el("span", {}, `${dash.pass.xp} XP · ${dash.pass.elite ? "Elite активен ★" : "Базовый трек"}`),
          el("span", {}, `До конца сезона: ${dash.pass.endsInDays} дн.`),
        ]),
      ])
    : null;

  const quests = dash ? [...(dash.quests.daily || []), ...(dash.quests.weekly || [])].slice(0, 5) : [];
  const questsCard = el("div", { class: "panel" }, [
    el("div", { class: "row between" }, [
      el("strong", {}, "🎯 Задания дня и недели"),
      el("span", { class: "faint small" }, `Активных дуэлей: ${dash?.activeDuels ?? 0}`),
    ]),
    quests.length
      ? el(
          "div",
          { style: "display:grid;gap:8px" },
          quests.map((q) =>
            el("div", { class: `quest-row${q.done ? " done" : ""}` }, [
              el("div", {}, [
                el("div", { style: "font-weight:700;font-size:13px" }, q.title),
                el("span", { class: "faint small" }, `Прогресс: ${q.value}/${q.target} · +${q.xp} XP · +${q.coins} 🪙`),
              ]),
              q.claimed
                ? el("span", { class: "next-badge ok" }, "Получено ✓")
                : q.done
                  ? el(
                      "button",
                      {
                        class: "btn btn-gold btn-sm",
                        onClick: async () => {
                          const res = await runAction(() => window.rlClient.claimQuest(q.ref));
                          if (res?.ok) {
                            showToast("ok", `Награда получена!`, `+${res.xp} XP и +${res.coins} 🪙`);
                            burstConfetti();
                          }
                        },
                      },
                      "Забрать!",
                    )
                  : el("span", { class: "next-badge" }, `${q.value}/${q.target}`),
            ]),
          ),
        )
      : el("span", { class: "muted small" }, "Загрузка заданий…"),
  ]);

  const compsCard = el("div", { class: "panel" }, [
    el("div", { class: "row between" }, [
      el("strong", {}, "🏆 Турниры сейчас"),
      el("button", { class: "btn btn-ghost btn-sm", onClick: () => openPlatformPage("/competitions") }, "Все →"),
    ]),
    dash?.competitions?.length
      ? el(
          "div",
          { style: "display:grid;gap:8px" },
          dash.competitions.map((c) =>
            el(
              "button",
              {
                class: "match-item",
                onClick: () => openPlatformPage(`/c/${c.slug}`),
              },
              [
                el("div", { class: "row between" }, [
                  el("strong", {}, c.name),
                  el("span", { class: `next-badge ${c.status === "registration" ? "gold" : "ok"}` }, c.status === "registration" ? "Открыта рег." : c.mode),
                ]),
                el("small", {}, `${c.mode} · Призовой: ${c.prize_pool} ${c.prize_currency}`),
              ],
            ),
          ),
        )
      : el("span", { class: "muted small" }, "Пока нет открытых турниров."),
  ]);

  const topCard = el("div", { class: "panel" }, [
    el("div", { class: "row between" }, [
      el("strong", {}, "👑 Топ-5 рейтинга 1v1"),
      el("button", { class: "btn btn-ghost btn-sm", onClick: () => openPlatformPage("/players") }, "Весь рейтинг →"),
    ]),
    dash?.leaderboard?.length
      ? el(
          "div",
          { style: "display:grid;gap:6px" },
          dash.leaderboard.map((p, idx) =>
            el("div", { class: "dir-row", style: "cursor:pointer", onClick: () => openPlatformPage(`/players/${p.id}`) }, [
              el("strong", {}, `${idx + 1}. ${p.club_tag ? `[${p.club_tag}] ` : ""}${p.rl_nickname}`),
              el("span", { class: "next-badge cyan" }, `${p.rating} ELO · ${p.wins}W`),
            ]),
          ),
        )
      : el("span", { class: "muted small" }, "Рейтинг обновится после сыгранных матчей."),
  ]);

  const leftCol = el("div", { style: "display:grid;gap:16px" }, [passCard, questsCard].filter(Boolean));
  const rightCol = el("div", { style: "display:grid;gap:16px" }, [compsCard, topCard]);
  appEl.replaceChildren(el("div", { class: "fade-in", style: "display:grid;gap:16px" }, [hero, matchQuickCard, el("div", { class: "hub-grid" }, [leftCol, rightCol])].filter(Boolean)));
}

// ---------- SECTION 2: MATCHES + MINI-HUD + MATCH CHAT ----------
function getCheckinState(match) {
  const now = Date.now();
  const opensAt = match.checkin_opens_at ? new Date(match.checkin_opens_at).getTime() : null;
  const closesAt = match.checkin_closes_at ? new Date(match.checkin_closes_at).getTime() : null;
  const myChecked = match.my_side === "home" ? !!match.home_checkin_at : match.my_side === "away" ? !!match.away_checkin_at : false;
  const oppChecked = match.my_side === "home" ? !!match.away_checkin_at : match.my_side === "away" ? !!match.home_checkin_at : false;

  if (!match.scheduled_at || !opensAt) {
    return { canClick: false, myChecked, oppChecked, label: "Время не задано", hint: "Согласуйте время матча на странице матча.", tone: "warn" };
  }
  if (myChecked) {
    return {
      canClick: false,
      myChecked: true,
      oppChecked,
      label: "Вы уже отметились ✓",
      hint: oppChecked ? "Оба игрока отметились — заходите в лобби!" : "Вы на месте ✓ Ждём отметку соперника.",
      tone: "ok",
    };
  }
  if (now < opensAt) {
    const mins = Math.max(1, Math.ceil((opensAt - now) / 60000));
    return {
      canClick: false,
      myChecked: false,
      oppChecked,
      label: `Чек-ин через ${mins} мин`,
      hint: `Откроется за 30 минут до начала (в ${new Date(opensAt).toLocaleTimeString("ru-RU", { hour: "2-digit", minute: "2-digit" })}).`,
      tone: "info",
    };
  }
  if (closesAt && now > closesAt) {
    return { canClick: false, myChecked: false, oppChecked, label: "Окно отметки закрыто", hint: "Время отметки вышло — свяжитесь с судьёй.", tone: "warn" };
  }
  const leftMin = closesAt ? Math.max(1, Math.ceil((closesAt - now) / 60000)) : null;
  return {
    canClick: true,
    myChecked: false,
    oppChecked,
    label: "✓ Я на месте (Чек-ин)",
    hint: leftMin ? `Чек-ин открыт! Нажмите сейчас (осталось ~${leftMin} мин).` : "Чек-ин открыт!",
    tone: "gold",
  };
}

function getNextGuide(match, ci, unmatchedReplay) {
  if (match.status === "under_review") {
    return { step: 3, tone: "info", title: "Ждём подтверждения результата", text: "Счёт отправлен. Когда вторая сторона или судья подтвердят, матч закроется." };
  }
  if (unmatchedReplay) {
    return { step: 3, tone: "warn", title: "Следующий шаг: подтвердите найденный .replay", text: `Найден реплей ${unmatchedReplay.team0Score}:${unmatchedReplay.team1Score} (${unmatchedReplay.mapLabel}).` };
  }
  if (match.my_side && ci.canClick) return { step: 1, tone: "gold", title: "Следующий шаг: нажмите «Я на месте» (Шаг 1)", text: ci.hint };
  if (!match.lobby_name && (match.status === "ready" || match.status === "live" || ci.myChecked || !match.scheduled_at)) {
    return { step: 2, tone: "gold", title: "Следующий шаг: создайте комнату лобби (Шаг 2)", text: "Нажмите «Создать комнату» — пароль автоматически уйдёт сопернику." };
  }
  if (match.lobby_name && (match.replays_count || 0) === 0) {
    return { step: 2, tone: "ok", title: "Лобби готово — заходите в Rocket League!", text: `Играть → Закрытый матч: ${match.lobby_name} / пароль ${match.lobby_password || "—"}.` };
  }
  if ((match.replays_count || 0) > 0) {
    return { step: 3, tone: "ok", title: `Идёт серия Bo${match.best_of} (игр загружено: ${match.replays_count})`, text: "Играйте следующую карту и сохраните реплей в конце игры." };
  }
  return { step: 1, tone: "info", title: ci.label, text: ci.hint };
}

function copyBox(label, value) {
  return el("div", { class: "code-box" }, [
    el("small", {}, label),
    el("div", { class: "row between" }, [
      el("code", {}, value || "—"),
      value ? el("button", { class: "btn btn-ghost btn-sm", onClick: () => copyText(value, label) }, "Копировать") : null,
    ]),
  ]);
}

function playerRow(p) {
  const tags = [p.platform?.toUpperCase(), p.epic_id ? "✓ Epic" : null].filter(Boolean).join(" · ");
  return el("div", { class: "player-line" }, [el("strong", {}, p.rl_nickname), el("span", { class: "faint" }, tags || "—")]);
}

function seriesPips(bestOf, homeWins, awayWins) {
  const need = Math.floor(bestOf / 2) + 1;
  const pips = [];
  for (let i = 0; i < need; i++) pips.push(el("span", { class: `pip${i < (homeWins || 0) ? " blue" : ""}` }));
  pips.push(el("span", { style: "width:6px" }));
  for (let i = 0; i < need; i++) pips.push(el("span", { class: `pip${i < (awayWins || 0) ? " orange" : ""}` }));
  return el("div", { class: "series-pips" }, pips);
}

function buildLiveTelemetryNode(tel, active) {
  if (!tel) {
    return el("div", { class: "muted small", id: "liveMount" }, [
      "Ожидание BakkesMod SOS. ",
      el("span", { class: "faint" }, "(Опционально — нужен только для трансляции счёта на /live.)"),
    ]);
  }
  const players = Array.isArray(tel.players) ? tel.players : [];
  return el("div", { class: "live-box", id: "liveMount" }, [
    el("div", { class: "row between" }, [
      el("div", {}, [
        el("strong", {}, `Live-телеметрия · Игра #${tel.gameNumber || (active?.replays_count || 0) + 1}`),
        el("div", { class: "muted small" }, `${tel.clock || "--:--"} ${tel.isOT ? "OT " : ""}· ${tel.arena || ""}${tel.lastEvent ? ` · ${tel.lastEvent}` : ""}`),
      ]),
      el("div", { class: "live-score" }, `${tel.homeGoals} : ${tel.awayGoals}`),
    ]),
    players.length
      ? el("table", { class: "stats-table" }, [
          el("thead", {}, el("tr", {}, [el("th", {}, "Игрок"), el("th", {}, "Счёт"), el("th", {}, "Г"), el("th", {}, "У"), el("th", {}, "С"), el("th", {}, "Буст")])),
          el(
            "tbody",
            {},
            players.map((p) =>
              el("tr", {}, [
                el("td", {}, p.name || "—"),
                el("td", {}, p.score ?? 0),
                el("td", {}, p.goals ?? 0),
                el("td", {}, p.shots ?? 0),
                el("td", {}, p.saves ?? 0),
                el("td", {}, p.boost !== undefined ? [el("span", { class: "boost-bar" }, el("div", { class: "boost-fill", style: `width:${Math.max(0, Math.min(100, p.boost))}%` })), `${p.boost}%`] : "—"),
              ]),
            ),
          ),
        ])
      : null,
  ]);
}

function renderMiniHud() {
  const matches = state.matches || [];
  const active = matches.find((m) => m.id === state.config.selectedMatchId) || matches[0] || null;
  const tel = state.status?.lastTelemetry;
  const ci = active ? getCheckinState(active) : null;

  appEl.replaceChildren(
    el("div", { class: "mini-hud fade-in" }, [
      el("div", { class: "row between" }, [
        el("strong", {}, active ? `${active.home_name || "TBD"} vs ${active.away_name || "TBD"} (${active.home_wins ?? 0}:${active.away_wins ?? 0})` : "RL Champ HUD"),
        el("button", { class: "btn btn-sm", onClick: () => window.rlClient.toggleMiniMode() }, "⤢ Развернуть"),
      ]),
      active
        ? el("div", { class: "grid-2" }, [
            copyBox("Имя комнаты", active.lobby_name),
            copyBox("Пароль", active.lobby_password),
          ])
        : el("span", { class: "muted small" }, "Нет активного матча."),
      active && active.my_side && ci
        ? el("div", { class: "row between" }, [
            el(
              "button",
              {
                class: ci.canClick ? "btn btn-gold btn-sm" : "btn btn-ghost btn-sm",
                disabled: !ci.canClick,
                onClick: () => runAction(() => window.rlClient.checkIn(active.id), "Чек-ин выполнен", true),
              },
              ci.label,
            ),
            active.lobby_name
              ? el("button", { class: "btn btn-ghost btn-sm", onClick: () => copyText(`${active.lobby_name} / ${active.lobby_password || ""}`, "лобби") }, "Скопировать всё")
              : el("button", { class: "btn btn-sm", onClick: () => runAction(() => window.rlClient.ensureLobby(active.id), "Лобби создано", true) }, "Создать лобби"),
          ])
        : null,
      tel
        ? el("div", { class: "live-box", id: "liveMount", style: "padding:8px 10px" }, [
            el("div", { class: "row between" }, [
              el("span", { class: "small" }, `${tel.clock || "--:--"} · ${tel.arena || ""}`),
              el("strong", { class: "live-score", style: "font-size:18px" }, `${tel.homeGoals} : ${tel.awayGoals}`),
            ]),
          ])
        : el("span", { class: "faint small", id: "liveMount" }, ".replay авто-отправка работает в фоне ✓"),
    ]),
  );
}

function renderMatchesTab() {
  const matches = state.matches || [];
  const selectedId = state.config.selectedMatchId;
  const active = matches.find((m) => m.id === selectedId) || matches[0] || null;
  const isStaff = state.user && (state.user.role === "admin" || state.user.role === "superadmin" || state.user.role === "referee" || active?.can_referee);

  const listPanel = el("div", { class: "panel" }, [
    el("div", { class: "row between" }, [
      el("strong", {}, `Мои матчи (${matches.length})`),
      state.status.lastSyncedAt ? el("span", { class: "faint small" }, `в ${state.status.lastSyncedAt}`) : null,
    ]),
    matches.length
      ? el(
          "div",
          { class: "match-list" },
          matches.map((m) => {
            const ci = getCheckinState(m);
            let badgeText = `Bo${m.best_of} · ${m.status}`;
            let badgeCls = "next-badge";
            if (m.status === "under_review") badgeText = "На рассмотрении";
            else if (m.my_side && ci.canClick) {
              badgeText = "Нужен Чек-ин!";
              badgeCls = "next-badge gold";
            } else if (!m.lobby_name) {
              badgeText = "Создать лобби";
              badgeCls = "next-badge warn";
            } else if (m.status === "live" || (m.replays_count || 0) > 0) {
              badgeText = `В игре (${m.home_wins ?? 0}:${m.away_wins ?? 0})`;
              badgeCls = "next-badge ok";
            } else {
              badgeText = "Лобби готово";
              badgeCls = "next-badge ok";
            }
            return el(
              "button",
              {
                class: `match-item${active && m.id === active.id ? " active" : ""}`,
                onClick: () => window.rlClient.updateConfig({ selectedMatchId: m.id }),
              },
              [
                el("div", { class: "row between" }, [el("strong", {}, `${m.home_name || "TBD"} vs ${m.away_name || "TBD"}`), el("span", { class: badgeCls }, badgeText)]),
                el("small", {}, `${m.competition_name} · #${m.number} · Bo${m.best_of} · ${fmtDateTime(m.scheduled_at)}`),
              ],
            );
          }),
        )
      : el("div", { style: "display:grid;gap:10px" }, [
          el("p", { class: "muted small", style: "margin:0" }, "Активных матчей пока нет. Выберите турнир в «Платформе»!"),
          el("button", { class: "btn btn-gold btn-sm", onClick: () => openPlatformPage("/competitions") }, "🏆 Открыть турниры"),
        ]),
  ]);

  let workspace;
  if (!active) {
    workspace = el("div", { class: "panel" }, [
      el("h3", { style: "margin:0" }, "Ждём вашего следующего матча"),
      el("p", { class: "muted", style: "margin:0" }, "После жеребьёвки здесь сразу появятся Чек-ин, закрытое лобби, мини-чат с соперником и автоотправка .replay."),
      el("div", { class: "row" }, [
        el("button", { class: "btn btn-gold", onClick: () => openPlatformPage("/competitions") }, "🏆 Подать заявку на турнир"),
        el("button", { class: "btn btn-ghost", onClick: () => setSection("hub") }, "🎄 Вернуться в Хаб"),
      ]),
    ]);
  } else {
    const homeName = active.home_name || "Сторона 1";
    const awayName = active.away_name || "Сторона 2";
    const ci = getCheckinState(active);
    const recentUnmatched = (state.status.recentReplays || []).find((r) => r.status === "needs_side");
    const guide = getNextGuide(active, ci, recentUnmatched);
    const uploadedGames = Array.isArray(active.replays) ? active.replays : [];
    const events = Array.isArray(active.events) ? active.events : [];

    const customLobbyName = draftInput(`lobbyName_${active.id}`, active.lobby_name || "", { class: "input", placeholder: "Напр. RLC42" });
    const customLobbyPass = draftInput(`lobbyPass_${active.id}`, active.lobby_password || "", { class: "input", placeholder: "Напр. 4821" });
    const customLobbyRegion = draftInput(`lobbyReg_${active.id}`, active.lobby_region || active.competition_region || "Europe", { class: "input", placeholder: "Europe" });

    const chatInput = draftInput(`chat_${active.id}`, "", {
      class: "input",
      placeholder: "Сообщение сопернику или судье (Enter — отправить)…",
      onKeyDown: async (e) => {
        if (e.key === "Enter" && chatInput.value.trim()) {
          const msg = chatInput.value.trim();
          const res = await runAction(() => window.rlClient.sendMatchChat(active.id, msg));
          if (res?.ok) {
            drafts[`chat_${active.id}`] = "";
            chatInput.value = "";
          }
        }
      },
    });

    const sendChatMsg = async (msgText) => {
      const msg = msgText.trim();
      if (!msg) return;
      const res = await runAction(() => window.rlClient.sendMatchChat(active.id, msg), "Сообщение отправлено");
      if (res?.ok) {
        drafts[`chat_${active.id}`] = "";
        chatInput.value = "";
      }
    };

    workspace = el("div", { class: "panel" }, [
      el("div", { class: "match-hero" }, [
        el("div", { class: "row between" }, [
          el("span", { class: "muted small" }, `${active.competition_name} · Тур ${active.round} · ${active.mode} · ${fmtDateTime(active.scheduled_at)}`),
          el("div", { class: "row" }, [
            el("button", { class: "btn btn-ghost btn-sm", title: "Компактное окно поверх Rocket League", onClick: () => window.rlClient.toggleMiniMode() }, "📌 Мини-HUD поверх игры"),
            el("button", { class: "btn btn-ghost btn-sm", onClick: () => openPlatformPage(`/match/${active.id}`) }, "Матч на сайте ↗"),
          ]),
        ]),
        el("div", { class: "scoreboard-head" }, [
          el("div", { class: "team-col left" }, [el("span", { class: "team-name" }, homeName), active.my_side === "home" ? el("span", { class: "next-badge ok" }, "Ваша команда (Синие)") : null]),
          el("div", {}, [
            el("div", { class: "series-score" }, `${active.home_wins ?? 0} : ${active.away_wins ?? 0}`),
            seriesPips(active.best_of, active.home_wins, active.away_wins),
            el("div", { class: "series-sub" }, `Серия Bo${active.best_of}`),
          ]),
          el("div", { class: "team-col right" }, [el("span", { class: "team-name" }, awayName), active.my_side === "away" ? el("span", { class: "next-badge warn" }, "Ваша команда (Оранж)") : null]),
        ]),
        el("div", { class: "roster-grid" }, [
          el("div", { class: "roster-box" }, [el("small", { class: "faint" }, homeName), ...(active.home_players || []).map(playerRow)]),
          el("div", { class: "roster-box" }, [el("small", { class: "faint" }, awayName), ...(active.away_players || []).map(playerRow)]),
        ]),
      ]),

      el("div", { class: `guide-banner ${guide.tone}`, id: "nextActionBanner" }, [
        el("div", {}, [el("strong", {}, guide.title), el("span", {}, guide.text)]),
      ]),

      active.my_side
        ? el("div", { class: `step-card${ci.myChecked ? " done-step" : guide.step === 1 ? " active-step" : ""}` }, [
            el("div", { class: "step-title" }, [
              el("strong", {}, [el("span", { class: "step-num" }, ci.myChecked ? "✓" : "1"), "Отметка перед матчем (Чек-ин)"]),
              el("div", { class: "row" }, [
                el("span", { class: `next-badge ${ci.myChecked ? "ok" : "gold"}` }, ci.myChecked ? "Вы: на месте ✓" : "Вы: не отметились"),
                el("span", { class: `next-badge ${ci.oppChecked ? "ok" : "warn"}` }, ci.oppChecked ? "Соперник: на месте ✓" : "Соперник: ждём"),
              ]),
            ]),
            el("span", { class: "muted small" }, ci.hint),
            el("div", { class: "row" }, [
              el(
                "button",
                {
                  class: ci.canClick ? "btn btn-gold btn-sm" : "btn btn-ghost btn-sm",
                  disabled: !ci.canClick,
                  onClick: () => runAction(() => window.rlClient.checkIn(active.id), "Чек-ин выполнен", true),
                },
                ci.label,
              ),
              !active.scheduled_at ? el("button", { class: "btn btn-ghost btn-sm", onClick: () => openPlatformPage(`/match/${active.id}`) }, "Согласовать время") : null,
            ]),
          ])
        : null,

      el("div", { class: `step-card${active.lobby_name ? " done-step" : guide.step === 2 ? " active-step" : ""}` }, [
        el("div", { class: "step-title" }, [
          el("strong", {}, [el("span", { class: "step-num" }, active.lobby_name ? "✓" : "2"), "Закрытый матч в Rocket League (Лобби)"]),
          active.lobby_name
            ? el("button", { class: "btn btn-sm", onClick: () => copyText(`Комната: ${active.lobby_name} | Пароль: ${active.lobby_password || ""} | Регион: ${active.lobby_region || ""}`, "данные лобби") }, "Скопировать всё")
            : null,
        ]),
        el("div", { class: "grid-3" }, [copyBox("Имя комнаты", active.lobby_name), copyBox("Пароль лобби", active.lobby_password), copyBox("Регион", active.lobby_region || active.competition_region)]),
        el("span", { class: "muted small" }, "В Rocket League: Играть → Закрытый матч → Присоединиться по имени/паролю."),
        el("div", { class: "row" }, [
          el("button", { class: active.lobby_name ? "btn btn-ghost btn-sm" : "btn btn-gold btn-sm", onClick: () => runAction(() => window.rlClient.ensureLobby(active.id), "Лобби создано и отправлено сопернику", true) }, active.lobby_name ? "Пересоздать данные лобби" : "Создать комнату и уведомить соперника"),
        ]),
        spoiler("customLobby", "Задать своё имя комнаты или пароль", [
          el("div", { class: "grid-3" }, [
            el("label", { class: "field" }, [el("span", {}, "Имя"), customLobbyName]),
            el("label", { class: "field" }, [el("span", {}, "Пароль"), customLobbyPass]),
            el("label", { class: "field" }, [el("span", {}, "Регион"), customLobbyRegion]),
          ]),
          el("div", { style: "margin-top:8px" }, [
            el("button", { class: "btn btn-sm", onClick: () => runAction(() => window.rlClient.ensureLobby(active.id, { name: customLobbyName.value, password: customLobbyPass.value, region: customLobbyRegion.value }), "Свои данные лобби сохранены", true) }, "Сохранить и отправить"),
          ]),
        ]),
      ]),

      el("div", { class: `step-card${uploadedGames.length > 0 ? " done-step" : guide.step === 3 ? " active-step" : ""}` }, [
        el("div", { class: "step-title" }, [
          el("strong", {}, [el("span", { class: "step-num" }, uploadedGames.length ? "✓" : "3"), `Сыгранные игры и отправка .replay (${active.replays_count || 0}/${active.best_of})`]),
          el("span", { class: `next-badge ${state.config.autoUploadReplays && state.status.watcherActive ? "ok" : "warn"}` }, state.config.autoUploadReplays && state.status.watcherActive ? "Автозагрузка ВКЛ ✓" : "Автозагрузка не активна"),
        ]),
        uploadedGames.length
          ? el("div", { class: "games-chips" }, uploadedGames.map((g, idx) => el("div", { class: "game-chip" }, [el("strong", {}, `Игра #${g.game_number || idx + 1}: ${g.home_goals} : ${g.away_goals}`), g.map_name ? el("span", { class: "muted" }, ` · ${g.map_name}`) : null, g.duration_sec ? el("span", { class: "faint" }, ` · ${fmtDuration(g.duration_sec)}`) : null])))
          : el("span", { class: "muted small" }, "В конце каждой карты просто сохраняйте реплей в игре — программа сама отправит счёт на сайт."),

        recentUnmatched
          ? el("div", { class: "alert-card" }, [
              el("strong", {}, `Найден свежий реплей: Синие ${recentUnmatched.team0Score} : ${recentUnmatched.team1Score} Оранжевые (${recentUnmatched.mapLabel})`),
              el("span", { class: "small muted" }, `${recentUnmatched.statusNote}. Выберите, какая команда играла за Синих:`),
              el("div", { class: "row" }, [
                el("button", { class: "btn btn-gold btn-sm", onClick: () => runAction(() => window.rlClient.uploadReplayFile(active.id, recentUnmatched.filePath, false), "Реплей отправлен", true) }, `${homeName} (Синие) ${recentUnmatched.team0Score} : ${recentUnmatched.team1Score} ${awayName}`),
                el("button", { class: "btn btn-ghost btn-sm", onClick: () => runAction(() => window.rlClient.uploadReplayFile(active.id, recentUnmatched.filePath, true), "Реплей отправлен", true) }, `${homeName} (Оранж) ${recentUnmatched.team1Score} : ${recentUnmatched.team0Score} ${awayName}`),
              ]),
            ])
          : null,

        el("div", { class: "row" }, [
          el("button", { class: "btn btn-sm", onClick: () => runAction(() => window.rlClient.uploadReplay(active.id), "Реплей загружен", true) }, "Выбрать .replay вручную"),
        ]),
        spoiler("manualSides", "Если не определило стороны автоматически — выбрать вручную", [
          el("div", { class: "row" }, [
            el("button", { class: "btn btn-ghost btn-sm", onClick: () => runAction(() => window.rlClient.uploadReplay(active.id, false), "Реплей загружен", true) }, `За синих (Blue) играли: ${homeName}`),
            el("button", { class: "btn btn-ghost btn-sm", onClick: () => runAction(() => window.rlClient.uploadReplay(active.id, true), "Реплей загружен", true) }, `За оранжевых (Orange) играли: ${homeName}`),
          ]),
        ]),
      ]),

      // Match Chat & Events Feed
      el("div", { class: "step-card" }, [
        el("div", { class: "step-title" }, [
          el("strong", {}, "💬 Чат и события матча"),
          el("div", { class: "row" }, [
            el("button", { class: "btn btn-ghost btn-sm", onClick: () => sendChatMsg("Го играть! Захожу в лобби.") }, "Го в лобби!"),
            el("button", { class: "btn btn-ghost btn-sm", onClick: () => sendChatMsg("GG WP!") }, "GG WP!"),
          ]),
        ]),
        events.length
          ? el(
              "div",
              { class: "chat-feed" },
              events.map((ev) =>
                el("div", { class: "chat-msg" }, [
                  el("span", {}, [ev.actor ? el("strong", {}, `${ev.actor}: `) : null, ev.text.replace(/^Сообщение:\s*/, "")]),
                  el("span", { class: "faint" }, new Date(ev.created_at).toLocaleTimeString("ru-RU", { hour: "2-digit", minute: "2-digit" })),
                ]),
              ),
            )
          : el("span", { class: "faint small" }, "Сообщений пока нет — напишите сопернику прямо отсюда (уведомление придёт ему на сайт и в ботов)."),
        el("div", { class: "row" }, [
          el("div", { style: "flex:1" }, chatInput),
          el("button", { class: "btn btn-sm", onClick: () => sendChatMsg(chatInput.value) }, "Отправить"),
        ]),
      ]),

      buildLiveTelemetryNode(state.status.lastTelemetry, active),
    ]);
  }

  let rconPanel = null;
  if (isStaff) {
    const rconInput = draftInput("rconCmd", "", { class: "input", placeholder: "Команда RCON" });
    const rconPass = draftInput("rconPass", state.config.rconPassword || "", { class: "input", type: "password", placeholder: "Пароль RCON (если задан)" });
    rconPanel = el("div", { class: "panel" }, [
      el("div", { class: "row between" }, [
        el("strong", {}, "⚖️ Панель судьи / стримера (BakkesMod RCON + OBS)"),
        el("button", { class: "btn btn-ghost btn-sm", onClick: () => copyText(`${state.config.serverUrl}/live?stream=1`, "OBS URL") }, "Копировать OBS-оверлей"),
      ]),
      el("div", { class: "grid-2" }, [
        rconPass,
        el("button", { class: "btn btn-sm", onClick: async () => { await window.rlClient.updateConfig({ rconPassword: rconPass.value }); await runAction(() => window.rlClient.rconConnect(), "RCON подключён"); } }, state.status.rconConnected ? "✓ RCON подключён" : "Подключить RCON"),
      ]),
      el("div", { class: "row" }, [
        el("button", { class: "btn btn-ghost btn-sm", onClick: () => runAction(() => window.rlClient.rconSend("replay_autosave 1"), "Отправлено") }, "Автосохранение реплеев"),
        el("button", { class: "btn btn-ghost btn-sm", onClick: () => runAction(() => window.rlClient.rconSend("cl_soccar_hud 0"), "HUD скрыт") }, "Скрыть HUD (OBS)"),
        el("button", { class: "btn btn-ghost btn-sm", onClick: () => runAction(() => window.rlClient.rconSend("cl_soccar_hud 1"), "HUD включён") }, "Вернуть HUD"),
      ]),
      el("div", { class: "row" }, [
        el("div", { style: "flex:1" }, rconInput),
        el("button", { class: "btn btn-gold btn-sm", onClick: () => runAction(() => window.rlClient.rconSend(rconInput.value), "Выполнено") }, "Отправить"),
      ]),
    ]);
  }

  const rightCol = el("div", { style: "display:grid;gap:16px" }, [workspace, rconPanel].filter(Boolean));
  appEl.replaceChildren(el("div", { class: "layout fade-in" }, [listPanel, rightCol]));
}

// ---------- SECTION 4: DIAGNOSTICS, LOCAL REPLAY STATS & SETTINGS ----------
function toggleRow(label, checked, onChange) {
  const box = el("input", { type: "checkbox", checked, onChange });
  return el("label", { class: "row small", style: "cursor:pointer" }, [box, el("span", {}, label)]);
}

function renderDiagnosticsTab() {
  const d = state.status.diagnostics || {};
  const s = state.status || {};
  const hist = s.replayHistory;
  const serverInput = draftInput("cfgServerUrl", state.config.serverUrl || "https://rlchamp.uz", { class: "input" });
  const sosInput = draftInput("cfgSosUrl", state.config.sosUrl || "ws://127.0.0.1:49122", { class: "input" });
  const rconInput = draftInput("cfgRconUrl", state.config.rconUrl || "ws://127.0.0.1:9002", { class: "input" });

  const systemPanel = el("div", { class: "panel fade-in" }, [
    el("div", { class: "row between" }, [
      el("strong", {}, "⚙️ Подключение к Rocket League и BakkesMod"),
      el("button", { class: "btn btn-sm", onClick: () => runAction(() => window.rlClient.rescanDiagnostics(), "Диагностика обновлена") }, "↻ Проверить систему"),
    ]),
    el("div", { class: "diag-grid" }, [
      el("div", { class: "diag-card" }, [
        el("div", { class: "row between" }, [el("strong", {}, "1. Игра Rocket League"), el("span", { class: `next-badge ${s.rocketLeagueRunning ? "ok" : "warn"}` }, s.rocketLeagueRunning ? "Запущена ✓" : "Не запущена")]),
        el("span", { class: "muted small" }, d.rlInstallMethod ? `Найдена установка: ${d.rlInstallMethod.toUpperCase()}` : "Путь запуска не найден — запускайте игру как обычно."),
        el("button", { class: "btn btn-gold btn-sm", disabled: !d.rlLaunchTarget, onClick: () => runAction(() => window.rlClient.launchRocketLeague(), "Запускаем Rocket League") }, "▶ Запустить Rocket League"),
      ]),
      el("div", { class: "diag-card" }, [
        el("div", { class: "row between" }, [el("strong", {}, "2. Мониторинг .replay файлов"), el("span", { class: `next-badge ${s.watcherActive ? "ok" : "warn"}` }, s.watcherActive ? "Активно ✓" : "Ждёт папку")]),
        el("span", { class: "muted small" }, s.watcherActive ? "Новые реплеи сразу считываются автоматически." : "Папка Demos/DemosEpic появится после 1-й сохранённой игры."),
        el("div", { class: "row" }, [
          el("button", { class: "btn btn-sm", onClick: () => window.rlClient.pickReplayDir() }, "Выбрать папку"),
          d.watchedDirs?.[0] ? el("button", { class: "btn btn-ghost btn-sm", onClick: () => runAction(() => window.rlClient.openDir(d.watchedDirs[0])) }, "Открыть папку") : null,
        ]),
      ]),
      el("div", { class: "diag-card" }, [
        el("div", { class: "row between" }, [el("strong", {}, "3. BakkesMod + SOS Plugin"), el("span", { class: `next-badge ${s.sosConnected ? "ok" : d.sosPluginInstalled ? "info" : "warn"}` }, s.sosConnected ? "Эфир подключён ✓" : d.sosPluginInstalled ? "Установлен" : "Опционально")]),
        el("span", { class: "muted small" }, d.bakkesModDir ? `BakkesMod найден. ${d.sosPluginInstalled ? "SOS плагин готов." : "SOS плагин не найден (нужен только для /live)."}` : "BakkesMod нужен только для трансляции на /live."),
        d.bakkesModDir ? el("button", { class: "btn btn-ghost btn-sm", onClick: () => runAction(() => window.rlClient.openDir(d.bakkesModDir)) }, "Открыть BakkesMod") : null,
      ]),
      el("div", { class: "diag-card" }, [
        el("div", { class: "row between" }, [el("strong", {}, "4. Связь с rlchamp.uz"), el("span", { class: `next-badge ${s.syncError ? "warn" : "ok"}` }, s.syncError ? "Ошибка сети" : "Онлайн ✓")]),
        el("span", { class: "muted small" }, `Последнее обновление: ${s.lastSyncedAt || "—"}`),
        state.user?.epic_id
          ? el("span", { class: "muted small" }, `Epic Verified: ${state.user.epic_username || state.user.epic_id}`)
          : el("button", { class: "btn btn-ghost btn-sm", onClick: () => openPlatformPage("/me") }, "Привязать Epic Games"),
      ]),
    ]),
  ]);

  const activeMatch = (state.matches || []).find((m) => m.id === state.config.selectedMatchId) || state.matches?.[0] || null;
  const analyticsPanel = el("div", { class: "panel fade-in" }, [
    el("div", { class: "row between" }, [
      el("strong", {}, `📊 История и статистика ваших .replay на ПК (${hist?.total ?? 0})`),
      el("button", { class: "btn btn-ghost btn-sm", onClick: () => runAction(() => window.rlClient.scanReplayHistory(), "Реплеи пересканированы") }, "↻ Сканировать .replay"),
    ]),
    hist && hist.total > 0
      ? el("div", { style: "display:grid;gap:12px" }, [
          el("div", { class: "grid-4" }, [
            el("div", { class: "kpi-pill" }, [el("small", {}, "Винрейт"), el("strong", { style: "color:var(--ok)" }, `${hist.winRate}%`)]),
            el("div", { class: "kpi-pill" }, [el("small", {}, "Голы / игру"), el("strong", {}, `${hist.avgGoals}`)]),
            el("div", { class: "kpi-pill" }, [el("small", {}, "Сейвы / игру"), el("strong", {}, `${hist.avgSaves}`)]),
            el("div", { class: "kpi-pill" }, [el("small", {}, "Любимая арена"), el("strong", { style: "font-size:13px" }, hist.favoriteMap || "—")]),
          ]),
          el(
            "div",
            { style: "display:grid;gap:6px;max-height:240px;overflow:auto" },
            hist.items.map((rp) =>
              el("div", { class: "dir-row" }, [
                el("div", {}, [
                  el("div", { class: "row" }, [
                    rp.won === true
                      ? el("span", { class: "next-badge ok" }, "Победа")
                      : rp.won === false
                        ? el("span", { class: "next-badge warn" }, "Поражение")
                        : el("span", { class: "next-badge" }, rp.matchType),
                    el("strong", {}, `${rp.team0Score} : ${rp.team1Score} · ${rp.mapLabel}`),
                    rp.myStats ? el("span", { class: "muted small" }, `(${rp.myStats.goals}Г · ${rp.myStats.assists}П · ${rp.myStats.saves}С · ${rp.myStats.shots}У)`) : null,
                  ]),
                  el("span", { class: "faint small" }, `${rp.dateLabel} · ${rp.fileName}`),
                ]),
                activeMatch && rp.team0Score !== rp.team1Score
                  ? el("button", { class: "btn btn-ghost btn-sm", onClick: () => runAction(() => window.rlClient.uploadReplayFile(activeMatch.id, rp.filePath), "Реплей отправлен", true) }, `В матч #${activeMatch.number}`)
                  : null,
              ]),
            ),
          ),
        ])
      : el("p", { class: "muted small", style: "margin:0" }, "На этом ПК пока нет сохранённых .replay файлов. Сохраните любой реплей в Rocket League — здесь появится ваша личная статистика!"),
  ]);

  const settingsPanel = el("div", { class: "panel fade-in" }, [
    el("strong", {}, "🎨 Внешний вид и настройки"),
    el("div", { class: "grid-2" }, [
      toggleRow("❄️ Новогодняя тема и снегопад", state.config.festiveTheme !== false, (e) => window.rlClient.updateConfig({ festiveTheme: e.target.checked })),
      toggleRow("Автоматически отправлять .replay турнирного матча", state.config.autoUploadReplays, (e) => window.rlClient.updateConfig({ autoUploadReplays: e.target.checked })),
      toggleRow("Отправлять live-счёт через BakkesMod SOS на /live", state.config.autoStreamSos, (e) => window.rlClient.updateConfig({ autoStreamSos: e.target.checked })),
      toggleRow("Звуковые уведомления и фанфары", state.config.soundEnabled, (e) => window.rlClient.updateConfig({ soundEnabled: e.target.checked })),
      toggleRow("Системные уведомления Windows", state.config.notificationsEnabled, (e) => window.rlClient.updateConfig({ notificationsEnabled: e.target.checked })),
      toggleRow("Сворачивать в трей вместо закрытия", state.config.minimizeToTray, (e) => window.rlClient.updateConfig({ minimizeToTray: e.target.checked })),
    ]),
    spoiler("advancedUrls", "Адреса сервера, SOS, RCON и проверенные папки", [
      el("div", { style: "display:grid;gap:10px" }, [
        el("div", { class: "grid-3" }, [
          el("label", { class: "field" }, [el("span", {}, "Сервер"), serverInput]),
          el("label", { class: "field" }, [el("span", {}, "BakkesMod SOS WS"), sosInput]),
          el("label", { class: "field" }, [el("span", {}, "BakkesMod RCON WS"), rconInput]),
        ]),
        el("div", {}, [el("button", { class: "btn btn-sm", onClick: () => runAction(() => window.rlClient.updateConfig({ serverUrl: serverInput.value.trim(), sosUrl: sosInput.value.trim(), rconUrl: rconInput.value.trim() }), "Адреса сохранены") }, "Применить адреса")]),
        ...(d.replayDirs || []).map((dir) => el("div", { class: "dir-row" }, [el("span", { class: "dir-path" }, `${dir.path} (${dir.exists ? `${dir.fileCount} файлов` : "не создана"})`), dir.exists ? el("button", { class: "btn btn-ghost btn-sm", onClick: () => runAction(() => window.rlClient.openDir(dir.path)) }, "Открыть") : null])),
      ]),
    ]),
    el("strong", { class: "small" }, "Журнал событий"),
    el("div", { class: "logs", id: "logsBox" }, (s.logs || []).map((l) => el("div", { class: `log-${l.level}` }, `[${l.at}] ${l.text}`))),
  ]);

  appEl.replaceChildren(el("div", { style: "display:grid;gap:16px" }, [systemPanel, analyticsPanel, settingsPanel]));
}

function patchTelemetryInPlace() {
  const liveMount = document.getElementById("liveMount");
  if (!liveMount) return;
  const matches = state.matches || [];
  const active = matches.find((m) => m.id === state.config.selectedMatchId) || matches[0] || null;
  liveMount.replaceWith(buildLiveTelemetryNode(state.status?.lastTelemetry, active));
}

function render(fromTelemetryOnly = false) {
  renderHeader();
  renderSidebar();
  if (!state.config?.token && !state.user) {
    appEl.hidden = false;
    webFrameEl.hidden = true;
    webControlsEl.hidden = true;
    window.rlClient.webHide();
    renderAuthView();
    return;
  }
  if (state.status?.miniMode) {
    appEl.hidden = false;
    webFrameEl.hidden = true;
    webControlsEl.hidden = true;
    renderMiniHud();
    return;
  }
  if (activeSection === "platform") return;
  if (fromTelemetryOnly && activeSection === "matches") {
    patchTelemetryInPlace();
    return;
  }
  if (isUserTyping()) {
    patchTelemetryInPlace();
    return;
  }
  if (activeSection === "diagnostics") renderDiagnosticsTab();
  else if (activeSection === "matches") renderMatchesTab();
  else renderHubTab();
}

let lastNonTelKey = "";
window.rlClient.onState((next) => {
  const prevTel = state.status?.lastTelemetry;
  state = next;
  const nextKey = JSON.stringify({
    u: next.user?.id,
    m: (next.matches || []).map((x) => `${x.id}:${x.status}:${x.lobby_name}:${x.home_checkin_at}:${x.away_checkin_at}:${x.replays_count}:${x.home_wins}:${x.away_wins}:${(x.events || []).length}`),
    d: next.dashboard ? `${next.dashboard.wallet.balance}:${next.dashboard.wallet.dailyClaimed}:${next.dashboard.pass.xp}:${(next.dashboard.quests.daily || []).map((q) => `${q.value}:${q.claimed}`).join(",")}` : null,
    h: next.status?.replayHistory ? `${next.status.replayHistory.total}:${next.status.replayHistory.winRate}` : null,
    s: [
      next.status?.rocketLeagueRunning,
      next.status?.bakkesModRunning,
      next.status?.sosConnected,
      next.status?.rconConnected,
      next.status?.watcherActive,
      next.status?.authPending,
      next.status?.miniMode,
      next.status?.syncError,
      (next.status?.logs || []).length,
      (next.status?.recentReplays || []).length,
      activeSection,
      next.config?.selectedMatchId,
      next.config?.replayDir,
      next.config?.autoUploadReplays,
      next.config?.autoStreamSos,
      next.config?.soundEnabled,
      next.config?.notificationsEnabled,
      next.config?.minimizeToTray,
      next.config?.festiveTheme,
    ],
  });
  const onlyTelemetryChanged = nextKey === lastNonTelKey && next.status?.lastTelemetry !== prevTel;
  lastNonTelKey = nextKey;
  render(onlyTelemetryChanged);
});

window.rlClient.getState().then((initial) => {
  state = initial;
  render(false);
});
