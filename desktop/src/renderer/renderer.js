/* Safe DOM-only UI renderer for RL Champ Client */
const appEl = document.getElementById("app");
const pillsEl = document.getElementById("statusPills");
const userBarEl = document.getElementById("userBar");

let state = { config: {}, user: null, matches: [], status: { logs: [] } };

function el(tag, attrs = {}, children = []) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === "class") node.className = v;
    else if (k === "onClick") node.addEventListener("click", v);
    else if (k === "onChange") node.addEventListener("change", v);
    else if (v !== undefined && v !== null) node.setAttribute(k, String(v));
  }
  for (const ch of Array.isArray(children) ? children : [children]) {
    if (ch === null || ch === undefined) continue;
    node.appendChild(typeof ch === "string" || typeof ch === "number" ? document.createTextNode(String(ch)) : ch);
  }
  return node;
}

function pill(ok, label) {
  return el("span", { class: `pill ${ok ? "ok" : "warn"}` }, `${ok ? "●" : "○"} ${label}`);
}

function renderHeader() {
  const s = state.status;
  pillsEl.replaceChildren(
    pill(s.rocketLeagueRunning, s.rocketLeagueRunning ? "Rocket League" : "RL не запущена"),
    pill(s.bakkesModRunning, s.bakkesModRunning ? "BakkesMod" : "BakkesMod не найден"),
    pill(s.sosConnected, s.sosConnected ? "SOS Live" : "SOS ожидание"),
    pill(s.watcherActive, s.watcherActive ? ".replay авто" : ".replay выкл"),
  );

  if (state.user) {
    userBarEl.replaceChildren(
      el("span", { class: "pill ok" }, state.user.rl_nickname + (state.user.epic_verified_at || state.user.epic_id ? " ✓ Epic" : "")),
      el("button", { class: "btn btn-ghost btn-sm", onClick: () => window.rlClient.refresh() }, "Обновить"),
      el("button", { class: "btn btn-ghost btn-sm", onClick: () => window.rlClient.logout() }, "Выйти"),
    );
  } else {
    userBarEl.replaceChildren(el("span", { class: "faint" }, "Не авторизован"));
  }
}

function renderAuthView() {
  const urlInput = el("input", { class: "input", value: state.config.serverUrl || "https://rlchamp.uz" });
  const tokenInput = el("input", { class: "input", placeholder: "rlc_... (если входите по токену из /me)" });

  const card = el("div", { class: "auth-card" }, [
    el("h2", { style: "margin:0" }, "Подключение к RL Championship"),
    el("p", { class: "muted", style: "margin:0" }, "Авторизуйтесь через аккаунт сайта: программа получит ваши турнирные матчи, включит автозагрузку .replay и live-счёт для /live."),
    el("label", { class: "field" }, [el("span", {}, "Сервер турнира"), urlInput]),
    el(
      "button",
      {
        class: "btn btn-gold",
        onClick: async () => {
          await window.rlClient.updateConfig({ serverUrl: urlInput.value.trim() });
          await window.rlClient.authBrowser().catch((e) => alert(e.message));
        },
      },
      "Войти через браузер (1 клик)",
    ),
    el("div", { class: "row" }, [
      tokenInput,
      el(
        "button",
        {
          class: "btn btn-ghost",
          onClick: async () => {
            await window.rlClient.updateConfig({ serverUrl: urlInput.value.trim() });
            const res = await window.rlClient.authToken(tokenInput.value);
            if (!res.ok) alert("Неверный или просроченный токен");
          },
        },
        "Войти по токену",
      ),
    ]),
  ]);

  appEl.replaceChildren(card);
}

function copyBox(label, value) {
  return el("div", { class: "code-box" }, [
    el("small", {}, label),
    el("div", { class: "row between" }, [
      el("code", {}, value || "—"),
      value
        ? el(
            "button",
            {
              class: "btn btn-ghost btn-sm",
              onClick: () => navigator.clipboard.writeText(value),
            },
            "Копировать",
          )
        : null,
    ]),
  ]);
}

function renderDashboard() {
  const matches = state.matches || [];
  const selectedId = state.config.selectedMatchId;
  const active = matches.find((m) => m.id === selectedId) || matches[0] || null;
  const isStaff = state.user && (state.user.role === "admin" || state.user.role === "superadmin" || state.user.role === "referee" || active?.can_referee);

  const listNode = el("div", { class: "panel" }, [
    el("div", { class: "row between" }, [
      el("strong", {}, `Матчи (${matches.length})`),
      el("button", { class: "btn btn-ghost btn-sm", onClick: () => window.rlClient.openExternal(`${state.config.serverUrl}/live`) }, "Открыть /live"),
    ]),
    matches.length
      ? el(
          "div",
          { class: "match-list" },
          matches.map((m) =>
            el(
              "button",
              {
                class: `match-item${active && m.id === active.id ? " active" : ""}`,
                onClick: () => window.rlClient.updateConfig({ selectedMatchId: m.id }),
              },
              [
                el("strong", {}, `${m.home_name || "TBD"} vs ${m.away_name || "TBD"}`),
                el("small", {}, `${m.competition_name} · #${m.number} · Bo${m.best_of} · ${m.status}`),
              ],
            ),
          ),
        )
      : el("p", { class: "muted", style: "margin:0" }, "Нет активных турнирных матчей. Запишитесь на турнир на сайте."),
  ]);

  const workspace = active
    ? el("div", { class: "panel" }, [
        el("div", { class: "row between" }, [
          el("div", {}, [
            el("h2", { style: "margin:0" }, `${active.home_name || "TBD"} vs ${active.away_name || "TBD"}`),
            el("span", { class: "muted" }, `${active.competition_name} · Тур ${active.round} · Bo${active.best_of} · Реплеев: ${active.replays_count}`),
          ]),
          el("div", { class: "row" }, [
            active.my_side
              ? el(
                  "button",
                  {
                    class: "btn btn-gold btn-sm",
                    onClick: () => window.rlClient.checkIn(active.id).catch((e) => alert(e.message)),
                  },
                  "Я на месте (Чек-ин)",
                )
              : null,
            el(
              "button",
              {
                class: "btn btn-ghost btn-sm",
                onClick: () => window.rlClient.openExternal(`${state.config.serverUrl}/match/${active.id}`),
              },
              "Матч на сайте",
            ),
          ]),
        ]),

        el("div", { class: "grid-3" }, [
          copyBox("Имя лобби", active.lobby_name),
          copyBox("Пароль лобби", active.lobby_password),
          copyBox("Регион", active.lobby_region || active.competition_region),
        ]),

        el("div", { class: "row" }, [
          el(
            "button",
            {
              class: "btn btn-sm",
              onClick: () => window.rlClient.ensureLobby(active.id).catch((e) => alert(e.message)),
            },
            active.lobby_name ? "Обновить / пересоздать лобби" : "Создать данные лобби и уведомить соперника",
          ),
          el(
            "button",
            {
              class: "btn btn-ghost btn-sm",
              onClick: () => window.rlClient.uploadReplay(active.id).catch((e) => alert(e.message)),
            },
            "Загрузить .replay (авто)",
          ),
          el(
            "button",
            {
              class: "btn btn-ghost btn-sm",
              onClick: () => window.rlClient.uploadReplay(active.id, false).catch((e) => alert(e.message)),
            },
            "Загрузить .replay (Синие = Home)",
          ),
          el(
            "button",
            {
              class: "btn btn-ghost btn-sm",
              onClick: () => window.rlClient.uploadReplay(active.id, true).catch((e) => alert(e.message)),
            },
            "Загрузить .replay (Оранж = Home)",
          ),
        ]),

        state.status.lastTelemetry
          ? el("div", { class: "live-box" }, [
              el("div", {}, [
                el("strong", {}, "SOS Live-телеметрия"),
                el("div", { class: "muted" }, `${state.status.lastTelemetry.clock || "--:--"} ${state.status.lastTelemetry.isOT ? "OT" : ""} · ${state.status.lastTelemetry.arena || ""}`),
              ]),
              el("div", { class: "live-score" }, `${state.status.lastTelemetry.homeGoals} : ${state.status.lastTelemetry.awayGoals}`),
            ])
          : el("div", { class: "muted" }, "BakkesMod SOS: запустите Rocket League и установите SOS Plugin для live-счёта на /live."),
      ])
    : el("div", { class: "panel" }, el("p", { class: "muted", style: "margin:0" }, "Выберите матч слева."));

  const rconInput = el("input", { class: "input", placeholder: "Команда BakkesMod RCON (напр. replay_autosave 1)" });
  const rconPass = el("input", { class: "input", type: "password", value: state.config.rconPassword || "", placeholder: "Пароль RCON (если задан)" });
  const rconPanel = isStaff
    ? el("div", { class: "panel" }, [
        el("div", { class: "row between" }, [
          el("strong", {}, "Панель организатора / судьи (BakkesMod RCON + OBS)"),
          el(
            "button",
            {
              class: "btn btn-ghost btn-sm",
              onClick: () => window.rlClient.openExternal(`${state.config.serverUrl}/live?stream=1`),
            },
            "OBS-оверлей (/live?stream=1)",
          ),
        ]),
        el("div", { class: "grid-2" }, [
          rconPass,
          el(
            "button",
            {
              class: "btn btn-sm",
              onClick: async () => {
                await window.rlClient.updateConfig({ rconPassword: rconPass.value });
                await window.rlClient.rconConnect().catch((e) => alert(e.message));
              },
            },
            state.status.rconConnected ? "Переподключить RCON" : "Подключить RCON",
          ),
        ]),
        el("div", { class: "row" }, [
          el("div", { style: "flex:1" }, rconInput),
          el(
            "button",
            {
              class: "btn btn-gold btn-sm",
              onClick: () => window.rlClient.rconSend(rconInput.value).catch((e) => alert(e.message)),
            },
            "Отправить команду",
          ),
        ]),
      ])
    : null;

  const autoReplayCheck = el("input", {
    type: "checkbox",
    checked: state.config.autoUploadReplays ? "checked" : undefined,
    onChange: (e) => window.rlClient.updateConfig({ autoUploadReplays: e.target.checked }),
  });
  if (state.config.autoUploadReplays) autoReplayCheck.checked = true;

  const autoSosCheck = el("input", {
    type: "checkbox",
    onChange: (e) => window.rlClient.updateConfig({ autoStreamSos: e.target.checked }),
  });
  if (state.config.autoStreamSos) autoSosCheck.checked = true;

  const settingsAndLogs = el("div", { class: "panel" }, [
    el("div", { class: "row between" }, [
      el("strong", {}, "Настройки и журнал событий"),
      el("button", { class: "btn btn-ghost btn-sm", onClick: () => window.rlClient.pickReplayDir() }, `Папка .replay: ${state.config.replayDir}`),
    ]),
    el("div", { class: "row" }, [
      el("label", { class: "row" }, [autoReplayCheck, el("span", {}, "Автозагрузка .replay после матча")]),
      el("label", { class: "row" }, [autoSosCheck, el("span", {}, "Отправлять SOS live-счёт на сайт")]),
    ]),
    el(
      "div",
      { class: "logs" },
      (state.status.logs || []).map((l) => el("div", { class: `log-${l.level}` }, `[${l.at}] ${l.text}`)),
    ),
  ]);

  const rightCol = el("div", { style: "display:grid;gap:16px" }, [workspace, rconPanel, settingsAndLogs].filter(Boolean));
  appEl.replaceChildren(el("div", { class: "layout" }, [listNode, rightCol]));
}

function render() {
  renderHeader();
  if (!state.token && !state.user) renderAuthView();
  else renderDashboard();
}

window.rlClient.onState((next) => {
  state = next;
  render();
});

window.rlClient.getState().then((initial) => {
  state = initial;
  render();
});
