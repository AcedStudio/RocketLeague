/* RL Champ Client v2.0 Renderer: Esports Launcher + Native RL Cockpit + Embedded Website SSO */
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

let state = {
  config: {},
  user: null,
  matches: [],
  status: { logs: [], recentReplays: [], diagnostics: { replayDirs: [], watchedDirs: [] } },
};
let activeNav = "matches"; // "matches" | "diagnostics" | "web:/..."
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
    {
      class: "spoiler",
      ...(openSpoilers.has(key) ? { open: "open" } : {}),
    },
    [el("summary", {}, title), ...(Array.isArray(children) ? children : [children])],
  );
  details.addEventListener("toggle", () => {
    if (details.open) openSpoilers.add(key);
    else openSpoilers.delete(key);
  });
  return details;
}

function playTone(kind) {
  if (!state.config?.soundEnabled) return;
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.connect(gain);
    gain.connect(ctx.destination);
    const now = ctx.currentTime;
    const freq = kind === "ok" ? 660 : kind === "warn" ? 520 : kind === "err" ? 260 : 587;
    osc.type = kind === "err" ? "triangle" : "sine";
    osc.frequency.setValueAtTime(freq, now);
    if (kind === "ok") osc.frequency.setValueAtTime(880, now + 0.08);
    gain.gain.setValueAtTime(0.06, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
    osc.start(now);
    osc.stop(now + 0.25);
    setTimeout(() => ctx.close().catch(() => {}), 350);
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

window.rlClient.onNotify((n) => showToast(n.kind || "info", n.title || "", n.body || ""));

window.rlClient.onWebNav((info) => {
  currentWebUrl = info.url || "";
  btnBack.disabled = !info.canGoBack;
  btnFwd.disabled = !info.canGoForward;
  webUrlBadgeEl.textContent = info.loading ? "Загрузка…" : info.path || "/";
});

window.rlClient.onDeepLinkRoute((payload) => {
  if (!payload) return;
  if (payload.tab === "web" && payload.path) navigateTo(`web:${payload.path}`);
  else if (payload.tab === "matches") navigateTo("matches");
});

btnBack.addEventListener("click", () => window.rlClient.webBack());
btnFwd.addEventListener("click", () => window.rlClient.webForward());
btnReload.addEventListener("click", () => window.rlClient.webReload());
btnOpenExt.addEventListener("click", () => {
  if (currentWebUrl) window.rlClient.openExternal(currentWebUrl);
  else window.rlClient.openExternal(state.config.serverUrl || "https://rlchamp.uz");
});

function getHostRect() {
  const r = webHostEl.getBoundingClientRect();
  return { x: r.left, y: r.top, width: r.width, height: r.height };
}

const webResizeObserver = new ResizeObserver(() => {
  if (activeNav.startsWith("web:") && !webFrameEl.hidden) {
    window.rlClient.webSetBounds(getHostRect());
  }
});
webResizeObserver.observe(webHostEl);
window.addEventListener("resize", () => {
  if (activeNav.startsWith("web:") && !webFrameEl.hidden) {
    window.rlClient.webSetBounds(getHostRect());
  }
});

function navigateTo(target) {
  activeNav = target;
  if (target.startsWith("web:") && (state.config?.token || state.user)) {
    const routePath = target.slice(4) || "/";
    appEl.hidden = true;
    webFrameEl.hidden = false;
    webControlsEl.hidden = false;
    renderHeader();
    renderSidebar();
    renderWebSubbar(routePath);
    requestAnimationFrame(() => {
      window.rlClient.webNavigate(routePath, getHostRect());
    });
  } else {
    appEl.hidden = false;
    webFrameEl.hidden = true;
    webControlsEl.hidden = true;
    window.rlClient.webHide();
    render();
  }
}

async function runAction(fn, okToastTitle) {
  try {
    const res = await fn();
    if (okToastTitle && res !== null && res !== undefined) {
      showToast("ok", okToastTitle, res?.message || "");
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

function pill(variantClass, label, tooltip, onClick) {
  return el("button", { class: `pill ${variantClass}`, title: tooltip, onClick }, `${variantClass === "ok" ? "●" : "○"} ${label}`);
}

function renderHeader() {
  const s = state.status || {};
  const openDiag = () => navigateTo("diagnostics");

  pillsEl.replaceChildren(
    pill(
      s.rocketLeagueRunning ? "ok" : "muted-pill",
      s.rocketLeagueRunning ? "RL в игре" : "RL не запущена",
      "Нажмите для диагностики и запуска Rocket League",
      openDiag,
    ),
    pill(
      s.watcherActive ? "ok" : "warn",
      s.watcherActive ? ".replay авто" : ".replay ждёт папку",
      "Мониторинг сохранённых матчей",
      openDiag,
    ),
    pill(
      s.sosConnected ? "ok" : "muted-pill",
      s.sosConnected ? "SOS эфир ✓" : "SOS (опц.)",
      "Прямой эфир через BakkesMod SOS",
      openDiag,
    ),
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
  if (!state.user) {
    sidebarEl.hidden = true;
    return;
  }
  sidebarEl.hidden = false;

  const s = state.status || {};
  const matches = state.matches || [];
  const urgentCount = matches.filter((m) => (m.my_side && getCheckinState(m).canClick) || !m.lobby_name).length;
  const isStaff = state.user.role === "admin" || state.user.role === "superadmin" || state.user.role === "referee";
  const needsDiagAttn = !s.watcherActive || (s.recentReplays || []).some((r) => r.status === "needs_side");

  const navBtn = (id, label, badgeText = null, badgeClass = "") =>
    el(
      "button",
      {
        class: `nav-item${activeNav === id ? " active" : ""}`,
        onClick: () => navigateTo(id),
      },
      [
        el("span", {}, label),
        badgeText !== null && badgeText !== undefined ? el("span", { class: `nav-badge ${badgeClass}` }, badgeText) : null,
      ],
    );

  sidebarEl.replaceChildren(
    el("div", { class: "nav-user" }, [
      el("strong", {}, state.user.rl_nickname),
      el("div", { class: "row", style: "gap:5px" }, [
        el("span", { class: "faint small" }, (state.user.platform || "pc").toUpperCase()),
        state.user.epic_id
          ? el("span", { class: "next-badge ok", style: "font-size:10px" }, "✓ Epic Verified")
          : el("button", { class: "next-badge warn", style: "font-size:10px;cursor:pointer", onClick: () => navigateTo("web:/me") }, "Привязать Epic"),
      ]),
    ]),

    el("div", { class: "nav-section" }, [
      el("div", { class: "nav-title" }, "Игра и матчи"),
      navBtn("matches", "Матч-центр RL", urgentCount || matches.length || null, urgentCount ? "" : "cyan"),
      navBtn("web:/", "Главная арена"),
      navBtn("web:/competitions", "Турниры и сетка"),
      navBtn("web:/live", "Прямой эфир"),
    ]),

    el("div", { class: "nav-section" }, [
      el("div", { class: "nav-title" }, "Сезон и награды"),
      navBtn("web:/players", "Рейтинг и карточки"),
      navBtn("web:/pass", "Боевой пропуск"),
      navBtn("web:/shop", "Магазин наград"),
      navBtn("web:/duels", "Дуэли и события"),
      navBtn("web:/clubs", "Клубы"),
    ]),

    el("div", { class: "nav-section" }, [
      el("div", { class: "nav-title" }, "Аккаунт и система"),
      navBtn("web:/me", "Профиль и карточка"),
      navBtn("diagnostics", "Подключение к RL", needsDiagAttn ? "!" : null),
      isStaff ? navBtn(state.user.role === "referee" ? "web:/referee" : "web:/admin", "Судейская / Админка") : null,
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

const COMMUNITY_SUBLINKS = [
  { route: "/duels", label: "Дуэли" },
  { route: "/events", label: "События" },
  { route: "/bets", label: "Прогнозы" },
  { route: "/story", label: "Путь чемпиона" },
  { route: "/hall", label: "Зал славы" },
  { route: "/stats", label: "Статистика" },
  { route: "/rules", label: "Правила" },
];

function renderWebSubbar(activePath) {
  const showCommunity = ["/duels", "/events", "/bets", "/story", "/hall", "/stats", "/rules", "/faq"].some((p) =>
    activePath.startsWith(p),
  );
  if (!showCommunity) {
    webSubbarEl.hidden = true;
    return;
  }
  webSubbarEl.hidden = false;
  webSubbarEl.replaceChildren(
    ...COMMUNITY_SUBLINKS.map((item) =>
      el(
        "button",
        {
          class: `subpill${activePath.startsWith(item.route) ? " active" : ""}`,
          onClick: () => navigateTo(`web:${item.route}`),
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

  const card = el("div", { class: "auth-card" }, [
    el("div", { class: "auth-hero" }, [
      el("img", { src: "../../assets/icon.png", alt: "RL Champ" }),
      el("div", {}, [
        el("h2", { style: "margin:0" }, "Добро пожаловать в RL Champ Client"),
        el("p", { class: "muted small", style: "margin:3px 0 0" }, "Вся турнирная платформа rlchamp.uz + автоматизация матчей Rocket League"),
      ]),
    ]),
    el("ul", { class: "auth-list" }, [
      el("li", {}, "Турниры, сетки, рейтинг, Боевой пропуск и магазин прямо внутри программы"),
      el("li", {}, "Чек-ин перед игрой, закрытое лобби и пароль в 1 клик"),
      el("li", {}, "Автозагрузка .replay с точным разбором счёта и статистики"),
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
        el("span", { class: "muted small" }, "На сайте в профиле /me#client нажмите «Создать токен вручную»."),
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
      hint: oppChecked ? "Оба игрока отметились — заходите в лобби и начинайте!" : "Вы на месте ✓ Ждём отметку соперника.",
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
      hint: `Кнопка откроется за 30 минут до начала (в ${new Date(opensAt).toLocaleTimeString("ru-RU", { hour: "2-digit", minute: "2-digit" })}).`,
      tone: "info",
    };
  }
  if (closesAt && now > closesAt) {
    return { canClick: false, myChecked: false, oppChecked, label: "Окно отметки закрыто", hint: "Время отметки вышло — свяжитесь с судьёй на странице матча.", tone: "warn" };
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
    return { step: 3, tone: "info", title: "Ждём подтверждения результата", text: "Счёт уже отправлен. Как только соперник или судья подтвердят, матч закроется." };
  }
  if (unmatchedReplay) {
    return {
      step: 3,
      tone: "warn",
      title: "Следующий шаг: подтвердите найденный .replay",
      text: `Обнаружен реплей ${unmatchedReplay.team0Score}:${unmatchedReplay.team1Score} (${unmatchedReplay.mapLabel}). Нажмите кнопку стороны в шаге 3.`,
    };
  }
  if (match.my_side && ci.canClick) {
    return { step: 1, tone: "gold", title: "Следующий шаг: нажмите «Я на месте» (Шаг 1)", text: ci.hint };
  }
  if (!match.lobby_name && (match.status === "ready" || match.status === "live" || ci.myChecked || !match.scheduled_at)) {
    return {
      step: 2,
      tone: "gold",
      title: "Следующий шаг: создайте комнату лобби (Шаг 2)",
      text: "Нажмите «Создать комнату и уведомить соперника» — данные сразу отправятся оппоненту.",
    };
  }
  if (match.lobby_name && (match.replays_count || 0) === 0) {
    return {
      step: 2,
      tone: "ok",
      title: "Лобби готово — заходите в Rocket League!",
      text: `Играть → Закрытый матч → Присоединиться: ${match.lobby_name} / пароль ${match.lobby_password || "—"}.`,
    };
  }
  if ((match.replays_count || 0) > 0) {
    return {
      step: 3,
      tone: "ok",
      title: `Идёт серия Bo${match.best_of} (игр загружено: ${match.replays_count})`,
      text: "Играйте следующую карту и сохраняйте реплей в конце игры — программа сама доотправит счёт.",
    };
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
  return el("div", { class: "player-line" }, [
    el("strong", {}, p.rl_nickname),
    el("span", { class: "faint" }, tags || "—"),
  ]);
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
      el("span", { class: "faint" }, "(Опционально — нужен только для трансляции счёта на /live. Для игры достаточно обычного .replay!)"),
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

function renderMatchesTab() {
  const matches = state.matches || [];
  const selectedId = state.config.selectedMatchId;
  const active = matches.find((m) => m.id === selectedId) || matches[0] || null;
  const isStaff = state.user && (state.user.role === "admin" || state.user.role === "superadmin" || state.user.role === "referee" || active?.can_referee);

  const listPanel = el("div", { class: "panel" }, [
    el("div", { class: "row between" }, [
      el("strong", {}, `Активные матчи (${matches.length})`),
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
            if (m.status === "under_review") {
              badgeText = "На рассмотрении";
            } else if (m.my_side && ci.canClick) {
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
                el("div", { class: "row between" }, [
                  el("strong", {}, `${m.home_name || "TBD"} vs ${m.away_name || "TBD"}`),
                  el("span", { class: badgeCls }, badgeText),
                ]),
                el("small", {}, `${m.competition_name} · #${m.number} · Bo${m.best_of} · ${fmtDateTime(m.scheduled_at)}`),
              ],
            );
          }),
        )
      : el("div", { style: "display:grid;gap:10px" }, [
          el("p", { class: "muted small", style: "margin:0" }, "Сейчас нет активных турнирных матчей. Откройте «Турниры и сетка» слева и подайте заявку на участие!"),
          el("button", { class: "btn btn-gold btn-sm", onClick: () => navigateTo("web:/competitions") }, "Выбрать турнир в программе"),
        ]),
  ]);

  let workspace;
  if (!active) {
    workspace = el("div", { class: "panel" }, [
      el("h3", { style: "margin:0" }, "Готовы к турнирам RL Championship"),
      el("p", { class: "muted", style: "margin:0" }, "Как только начнётся ваш матч или откроется жеребьёвка, здесь появятся чек-ин, комната лобби и авто-отправка .replay. А пока можно открыть турниры, Боевой пропуск или рейтинг в меню слева!"),
      el("div", { class: "row" }, [
        el("button", { class: "btn btn-gold", onClick: () => navigateTo("web:/competitions") }, "Турниры и регистрация"),
        el("button", { class: "btn btn-ghost", onClick: () => navigateTo("web:/pass") }, "Боевой пропуск"),
        el("button", { class: "btn btn-ghost", onClick: () => navigateTo("web:/players") }, "Рейтинг игроков"),
      ]),
    ]);
  } else {
    const homeName = active.home_name || "Сторона 1";
    const awayName = active.away_name || "Сторона 2";
    const ci = getCheckinState(active);
    const recentUnmatched = (state.status.recentReplays || []).find((r) => r.status === "needs_side");
    const guide = getNextGuide(active, ci, recentUnmatched);
    const uploadedGames = Array.isArray(active.replays) ? active.replays : [];

    const customLobbyName = draftInput(`lobbyName_${active.id}`, active.lobby_name || "", { class: "input", placeholder: "Напр. RLC42" });
    const customLobbyPass = draftInput(`lobbyPass_${active.id}`, active.lobby_password || "", { class: "input", placeholder: "Напр. 4821" });
    const customLobbyRegion = draftInput(`lobbyReg_${active.id}`, active.lobby_region || active.competition_region || "Europe", { class: "input", placeholder: "Europe" });

    workspace = el("div", { class: "panel" }, [
      el("div", { class: "match-hero" }, [
        el("div", { class: "row between" }, [
          el("span", { class: "muted small" }, `${active.competition_name} · Тур ${active.round} · ${active.mode} · ${fmtDateTime(active.scheduled_at)}`),
          el("div", { class: "row" }, [
            el("button", { class: "btn btn-ghost btn-sm", onClick: () => navigateTo(`web:/match/${active.id}`) }, "Открыть матч в программе"),
          ]),
        ]),
        el("div", { class: "scoreboard-head" }, [
          el("div", { class: "team-col left" }, [
            el("span", { class: "team-name" }, homeName),
            active.my_side === "home" ? el("span", { class: "next-badge ok" }, "Ваша команда (Синие)") : null,
          ]),
          el("div", {}, [
            el("div", { class: "series-score" }, `${active.home_wins ?? 0} : ${active.away_wins ?? 0}`),
            seriesPips(active.best_of, active.home_wins, active.away_wins),
            el("div", { class: "series-sub" }, `Серия Bo${active.best_of}`),
          ]),
          el("div", { class: "team-col right" }, [
            el("span", { class: "team-name" }, awayName),
            active.my_side === "away" ? el("span", { class: "next-badge warn" }, "Ваша команда (Оранж)") : null,
          ]),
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
                  onClick: () => runAction(() => window.rlClient.checkIn(active.id), "Чек-ин выполнен"),
                },
                ci.label,
              ),
              !active.scheduled_at
                ? el("button", { class: "btn btn-ghost btn-sm", onClick: () => navigateTo(`web:/match/${active.id}`) }, "Согласовать время матча")
                : null,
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
        el("div", { class: "grid-3" }, [
          copyBox("Имя комнаты", active.lobby_name),
          copyBox("Пароль лобби", active.lobby_password),
          copyBox("Регион", active.lobby_region || active.competition_region),
        ]),
        el("span", { class: "muted small" }, "В Rocket League: Играть → Закрытый матч → Присоединиться по имени/паролю (или Создать, если создаёте комнату первым)."),
        el("div", { class: "row" }, [
          el(
            "button",
            {
              class: active.lobby_name ? "btn btn-ghost btn-sm" : "btn btn-gold btn-sm",
              onClick: () => runAction(() => window.rlClient.ensureLobby(active.id), "Лобби создано и отправлено сопернику"),
            },
            active.lobby_name ? "Пересоздать данные лобби" : "Создать комнату и уведомить соперника",
          ),
        ]),
        spoiler("customLobby", "Задать своё имя комнаты или пароль", [
          el("div", { class: "grid-3" }, [
            el("label", { class: "field" }, [el("span", {}, "Имя"), customLobbyName]),
            el("label", { class: "field" }, [el("span", {}, "Пароль"), customLobbyPass]),
            el("label", { class: "field" }, [el("span", {}, "Регион"), customLobbyRegion]),
          ]),
          el("div", { style: "margin-top:8px" }, [
            el(
              "button",
              {
                class: "btn btn-sm",
                onClick: () =>
                  runAction(
                    () => window.rlClient.ensureLobby(active.id, { name: customLobbyName.value, password: customLobbyPass.value, region: customLobbyRegion.value }),
                    "Свои данные лобби сохранены",
                  ),
              },
              "Сохранить и отправить сопернику",
            ),
          ]),
        ]),
      ]),

      el("div", { class: `step-card${uploadedGames.length > 0 ? " done-step" : guide.step === 3 ? " active-step" : ""}` }, [
        el("div", { class: "step-title" }, [
          el("strong", {}, [el("span", { class: "step-num" }, uploadedGames.length ? "✓" : "3"), `Сыгранные игры и отправка .replay (${active.replays_count || 0}/${active.best_of})`]),
          el("span", { class: `next-badge ${state.config.autoUploadReplays && state.status.watcherActive ? "ok" : "warn"}` }, state.config.autoUploadReplays && state.status.watcherActive ? "Автозагрузка ВКЛ ✓" : "Автозагрузка не активна"),
        ]),
        uploadedGames.length
          ? el(
              "div",
              { class: "games-chips" },
              uploadedGames.map((g, idx) =>
                el("div", { class: "game-chip" }, [
                  el("strong", {}, `Игра #${g.game_number || idx + 1}: ${g.home_goals} : ${g.away_goals}`),
                  g.map_name ? el("span", { class: "muted" }, ` · ${g.map_name}`) : null,
                  g.duration_sec ? el("span", { class: "faint" }, ` · ${fmtDuration(g.duration_sec)}`) : null,
                ]),
              ),
            )
          : el("span", { class: "muted small" }, "В конце каждой карты просто сохраняйте реплей в игре — программа сама считает счёт и отправит его на сайт."),

        recentUnmatched
          ? el("div", { class: "alert-card" }, [
              el("strong", {}, `Найден свежий реплей: Синие ${recentUnmatched.team0Score} : ${recentUnmatched.team1Score} Оранжевые (${recentUnmatched.mapLabel})`),
              el("span", { class: "small muted" }, `${recentUnmatched.statusNote}. Выберите, какая команда играла за Синих:`),
              el("div", { class: "row" }, [
                el(
                  "button",
                  {
                    class: "btn btn-gold btn-sm",
                    onClick: () => runAction(() => window.rlClient.uploadReplayFile(active.id, recentUnmatched.filePath, false), "Реплей отправлен"),
                  },
                  `${homeName} (Синие) ${recentUnmatched.team0Score} : ${recentUnmatched.team1Score} ${awayName}`,
                ),
                el(
                  "button",
                  {
                    class: "btn btn-ghost btn-sm",
                    onClick: () => runAction(() => window.rlClient.uploadReplayFile(active.id, recentUnmatched.filePath, true), "Реплей отправлен"),
                  },
                  `${homeName} (Оранж) ${recentUnmatched.team1Score} : ${recentUnmatched.team0Score} ${awayName}`,
                ),
              ]),
            ])
          : null,

        el("div", { class: "row" }, [
          el("button", { class: "btn btn-sm", onClick: () => runAction(() => window.rlClient.uploadReplay(active.id), "Реплей загружен") }, "Выбрать .replay вручную"),
        ]),
        spoiler("manualSides", "Если не определило команды автоматически — выбрать стороны вручную", [
          el("div", { class: "row" }, [
            el("button", { class: "btn btn-ghost btn-sm", onClick: () => runAction(() => window.rlClient.uploadReplay(active.id, false), "Реплей загружен") }, `За синих (Blue) играли: ${homeName}`),
            el("button", { class: "btn btn-ghost btn-sm", onClick: () => runAction(() => window.rlClient.uploadReplay(active.id, true), "Реплей загружен") }, `За оранжевых (Orange) играли: ${homeName}`),
          ]),
        ]),
      ]),

      buildLiveTelemetryNode(state.status.lastTelemetry, active),
    ]);
  }

  let rconPanel = null;
  if (isStaff) {
    const rconInput = draftInput("rconCmd", "", { class: "input", placeholder: "Команда RCON (напр. sv_soccar_enablegoalreplay 0)" });
    const rconPass = draftInput("rconPass", state.config.rconPassword || "", { class: "input", type: "password", placeholder: "Пароль RCON (если задан)" });
    rconPanel = el("div", { class: "panel" }, [
      el("div", { class: "row between" }, [
        el("strong", {}, "Панель судьи / стримера (BakkesMod RCON + OBS)"),
        el("button", { class: "btn btn-ghost btn-sm", onClick: () => copyText(`${state.config.serverUrl}/live?stream=1`, "OBS URL") }, "Копировать OBS-оверлей"),
      ]),
      el("div", { class: "grid-2" }, [
        rconPass,
        el(
          "button",
          {
            class: "btn btn-sm",
            onClick: async () => {
              await window.rlClient.updateConfig({ rconPassword: rconPass.value });
              await runAction(() => window.rlClient.rconConnect(), "BakkesMod RCON подключён");
            },
          },
          state.status.rconConnected ? "✓ RCON подключён (переподкл.)" : "Подключить RCON",
        ),
      ]),
      el("div", { class: "row" }, [
        el("button", { class: "btn btn-ghost btn-sm", onClick: () => runAction(() => window.rlClient.rconSend("replay_autosave 1"), "RCON отправлен") }, "Автосохранение реплеев"),
        el("button", { class: "btn btn-ghost btn-sm", onClick: () => runAction(() => window.rlClient.rconSend("cl_soccar_hud 0"), "HUD скрыт") }, "Скрыть игровой HUD (для OBS)"),
        el("button", { class: "btn btn-ghost btn-sm", onClick: () => runAction(() => window.rlClient.rconSend("cl_soccar_hud 1"), "HUD включён") }, "Вернуть игровой HUD"),
      ]),
      el("div", { class: "row" }, [
        el("div", { style: "flex:1" }, rconInput),
        el("button", { class: "btn btn-gold btn-sm", onClick: () => runAction(() => window.rlClient.rconSend(rconInput.value), "Команда RCON выполнена") }, "Отправить"),
      ]),
    ]);
  }

  const rightCol = el("div", { style: "display:grid;gap:16px" }, [workspace, rconPanel].filter(Boolean));
  appEl.replaceChildren(el("div", { class: "layout" }, [listPanel, rightCol]));
}

function toggleRow(label, checked, onChange) {
  const box = el("input", { type: "checkbox", checked, onChange });
  return el("label", { class: "row small", style: "cursor:pointer" }, [box, el("span", {}, label)]);
}

function renderDiagnosticsTab() {
  const d = state.status.diagnostics || {};
  const s = state.status || {};
  const serverInput = draftInput("cfgServerUrl", state.config.serverUrl || "https://rlchamp.uz", { class: "input" });
  const sosInput = draftInput("cfgSosUrl", state.config.sosUrl || "ws://127.0.0.1:49122", { class: "input" });
  const rconInput = draftInput("cfgRconUrl", state.config.rconUrl || "ws://127.0.0.1:9002", { class: "input" });

  const systemPanel = el("div", { class: "panel" }, [
    el("div", { class: "row between" }, [
      el("strong", {}, "Диагностика подключения к Rocket League и BakkesMod"),
      el("button", { class: "btn btn-sm", onClick: () => runAction(() => window.rlClient.rescanDiagnostics(), "Диагностика обновлена") }, "↻ Проверить систему"),
    ]),
    el("div", { class: "diag-grid" }, [
      el("div", { class: "diag-card" }, [
        el("div", { class: "row between" }, [
          el("strong", {}, "1. Игра Rocket League"),
          el("span", { class: `next-badge ${s.rocketLeagueRunning ? "ok" : "warn"}` }, s.rocketLeagueRunning ? "Запущена ✓" : "Не запущена"),
        ]),
        el("span", { class: "muted small" }, d.rlInstallMethod ? `Найдена установка: ${d.rlInstallMethod.toUpperCase()}` : "Путь запуска не найден — открывайте игру как обычно."),
        el(
          "button",
          {
            class: "btn btn-gold btn-sm",
            disabled: !d.rlLaunchTarget,
            onClick: () => runAction(() => window.rlClient.launchRocketLeague(), "Запускаем Rocket League"),
          },
          "▶ Запустить Rocket League",
        ),
      ]),
      el("div", { class: "diag-card" }, [
        el("div", { class: "row between" }, [
          el("strong", {}, "2. Мониторинг .replay файлов"),
          el("span", { class: `next-badge ${s.watcherActive ? "ok" : "warn"}` }, s.watcherActive ? "Активно ✓" : "Ждёт папку"),
        ]),
        el("span", { class: "muted small" }, s.watcherActive ? "Новые сохранённые реплеи сразу читаются автоматически." : "Папка Demos/DemosEpic появится после 1-го сохранённого реплея в игре."),
        el("div", { class: "row" }, [
          el("button", { class: "btn btn-sm", onClick: () => window.rlClient.pickReplayDir() }, "Выбрать папку вручную"),
          d.watchedDirs?.[0]
            ? el("button", { class: "btn btn-ghost btn-sm", onClick: () => runAction(() => window.rlClient.openDir(d.watchedDirs[0])) }, "Открыть папку")
            : null,
        ]),
      ]),
      el("div", { class: "diag-card" }, [
        el("div", { class: "row between" }, [
          el("strong", {}, "3. BakkesMod + SOS Plugin (для /live)"),
          el("span", { class: `next-badge ${s.sosConnected ? "ok" : d.sosPluginInstalled ? "info" : "warn"}` }, s.sosConnected ? "Эфир подключён ✓" : d.sosPluginInstalled ? "Плагин установлен" : "Не установлен"),
        ]),
        el(
          "span",
          { class: "muted small" },
          d.bakkesModDir
            ? `BakkesMod найден. ${d.sosPluginInstalled ? "SOS плагин найден — запустите игру и BakkesMod для эфира." : "SOS плагин не найден в plugins/ (нужен только для /live)."}`
            : "BakkesMod не обязателен для турниров! Нужен только если хотите отправлять live-счёт на /live.",
        ),
        d.bakkesModDir ? el("button", { class: "btn btn-ghost btn-sm", onClick: () => runAction(() => window.rlClient.openDir(d.bakkesModDir)) }, "Открыть папку BakkesMod") : null,
      ]),
      el("div", { class: "diag-card" }, [
        el("div", { class: "row between" }, [
          el("strong", {}, "4. Связь с rlchamp.uz"),
          el("span", { class: `next-badge ${s.syncError ? "warn" : "ok"}` }, s.syncError ? "Ошибка сети" : "Онлайн ✓"),
        ]),
        el("span", { class: "muted small" }, `Последнее обновление: ${s.lastSyncedAt || "—"}`),
        state.user?.epic_id
          ? el("span", { class: "muted small" }, `Epic Verified: ${state.user.epic_username || state.user.epic_id}`)
          : el("button", { class: "btn btn-ghost btn-sm", onClick: () => navigateTo("web:/me") }, "Привязать Epic Games в профиле"),
      ]),
    ]),
    el("strong", { class: "small" }, "Проверенные папки реплеев на этом ПК:"),
    el(
      "div",
      { style: "display:grid;gap:6px" },
      (d.replayDirs || []).map((dir) =>
        el("div", { class: "dir-row" }, [
          el("div", {}, [
            el("div", {}, el("span", { class: "dir-path" }, dir.path)),
            el("span", { class: "faint" }, dir.exists ? `Найдено реплеев: ${dir.fileCount}` : "Папка пока не создана"),
          ]),
          dir.exists ? el("button", { class: "btn btn-ghost btn-sm", onClick: () => runAction(() => window.rlClient.openDir(dir.path)) }, "Открыть") : null,
        ]),
      ),
    ),
  ]);

  const activeMatch = (state.matches || []).find((m) => m.id === state.config.selectedMatchId) || state.matches?.[0] || null;
  const recentPanel = el("div", { class: "panel" }, [
    el("strong", {}, `Недавно обнаруженные .replay (${(s.recentReplays || []).length})`),
    (s.recentReplays || []).length
      ? el(
          "div",
          { style: "display:grid;gap:8px" },
          s.recentReplays.map((rp) =>
            el("div", { class: "dir-row" }, [
              el("div", {}, [
                el("strong", {}, `${rp.team0Score} : ${rp.team1Score} · ${rp.mapLabel} (${rp.matchType})`),
                el("div", { class: "muted" }, `${rp.fileName} — ${rp.statusNote}`),
              ]),
              activeMatch && rp.status !== "uploaded" && rp.status !== "skipped_draw"
                ? el("button", { class: "btn btn-ghost btn-sm", onClick: () => runAction(() => window.rlClient.uploadReplayFile(activeMatch.id, rp.filePath), "Реплей отправлен") }, `Загрузить в #${activeMatch.number}`)
                : el("span", { class: "faint" }, rp.status === "uploaded" ? "Загружен ✓" : "—"),
            ]),
          ),
        )
      : el("p", { class: "muted small", style: "margin:0" }, "После запуска программы здесь будут появляться все только что сыгранные реплеи."),
  ]);

  const settingsPanel = el("div", { class: "panel" }, [
    el("strong", {}, "Настройки программы"),
    el("div", { class: "grid-2" }, [
      toggleRow("Автоматически отправлять .replay турнирного матча", state.config.autoUploadReplays, (e) => window.rlClient.updateConfig({ autoUploadReplays: e.target.checked })),
      toggleRow("Отправлять live-счёт через BakkesMod SOS на /live", state.config.autoStreamSos, (e) => window.rlClient.updateConfig({ autoStreamSos: e.target.checked })),
      toggleRow("Звуковые уведомления в программе", state.config.soundEnabled, (e) => window.rlClient.updateConfig({ soundEnabled: e.target.checked })),
      toggleRow("Системные уведомления Windows", state.config.notificationsEnabled, (e) => window.rlClient.updateConfig({ notificationsEnabled: e.target.checked })),
      toggleRow("Сворачивать в трей вместо закрытия", state.config.minimizeToTray, (e) => window.rlClient.updateConfig({ minimizeToTray: e.target.checked })),
    ]),
    spoiler("advancedUrls", "Адреса сервера, SOS и RCON (для продвинутых)", [
      el("div", { class: "grid-3" }, [
        el("label", { class: "field" }, [el("span", {}, "Сервер"), serverInput]),
        el("label", { class: "field" }, [el("span", {}, "BakkesMod SOS WS"), sosInput]),
        el("label", { class: "field" }, [el("span", {}, "BakkesMod RCON WS"), rconInput]),
      ]),
      el("div", { style: "margin-top:8px" }, [
        el("button", { class: "btn btn-sm", onClick: () => runAction(() => window.rlClient.updateConfig({ serverUrl: serverInput.value.trim(), sosUrl: sosInput.value.trim(), rconUrl: rconInput.value.trim() }), "Адреса сохранены") }, "Применить адреса"),
      ]),
    ]),
    el("strong", { class: "small" }, "Журнал событий"),
    el("div", { class: "logs", id: "logsBox" }, (s.logs || []).map((l) => el("div", { class: `log-${l.level}` }, `[${l.at}] ${l.text}`))),
  ]);

  appEl.replaceChildren(el("div", { style: "display:grid;gap:16px" }, [systemPanel, recentPanel, settingsPanel]));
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
  if (activeNav.startsWith("web:")) return;
  if (fromTelemetryOnly && activeNav === "matches") {
    patchTelemetryInPlace();
    return;
  }
  if (isUserTyping()) {
    patchTelemetryInPlace();
    return;
  }
  if (activeNav === "diagnostics") renderDiagnosticsTab();
  else renderMatchesTab();
}

let lastNonTelKey = "";
window.rlClient.onState((next) => {
  const prevTel = state.status?.lastTelemetry;
  state = next;
  const nextKey = JSON.stringify({
    u: next.user?.id,
    m: (next.matches || []).map((x) => `${x.id}:${x.status}:${x.lobby_name}:${x.home_checkin_at}:${x.away_checkin_at}:${x.replays_count}:${x.home_wins}:${x.away_wins}`),
    s: [
      next.status?.rocketLeagueRunning,
      next.status?.bakkesModRunning,
      next.status?.sosConnected,
      next.status?.rconConnected,
      next.status?.watcherActive,
      next.status?.authPending,
      next.status?.syncError,
      (next.status?.logs || []).length,
      (next.status?.recentReplays || []).length,
      activeNav,
      next.config?.selectedMatchId,
      next.config?.replayDir,
      next.config?.autoUploadReplays,
      next.config?.autoStreamSos,
      next.config?.soundEnabled,
      next.config?.notificationsEnabled,
      next.config?.minimizeToTray,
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
