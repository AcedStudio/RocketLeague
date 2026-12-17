import Link from "next/link";
import { getUser, signShort } from "@/lib/auth";
import { siteUrl } from "@/lib/discord";
import { pick, type SP } from "@/components/ui";
import { getT } from "@/lib/i18n/server";

export const dynamic = "force-dynamic";

export async function generateMetadata() {
  const t = await getT();
  return { title: t("RL Champ Client — программа для ПК") };
}

export default async function AppLauncherPage({ searchParams }: { searchParams: SP }) {
  const [t, user, sp] = await Promise.all([getT(), getUser(), searchParams]);
  const welcome = pick(sp, "welcome") === "1";

  const releasesUrl = process.env.CLIENT_RELEASES_URL?.trim() || "https://github.com/AcedStudio/RocketLeague/releases/latest";
  const installerUrl = process.env.CLIENT_INSTALLER_URL?.trim() || releasesUrl;
  const portableUrl = process.env.CLIENT_PORTABLE_URL?.trim() || releasesUrl;

  let deepLink: string | null = null;
  if (user) {
    const code = await signShort({ kind: "client-code", uid: user.id, label: "Browser Launch" }, "5m");
    deepLink = `rlchamp://auth?code=${encodeURIComponent(code)}&server=${encodeURIComponent(siteUrl())}`;
  }

  return (
    <div className="wrap section stack-lg" style={{ maxWidth: 860 }}>
      {welcome && (
        <div className="flash flash-ok">
          {t("Аккаунт создан! Запустите программу RL Champ Client для удобной игры на ПК или продолжайте в браузере.")}
        </div>
      )}

      <div className="panel app-gateway-hero stack-lg">
        <div className="stack" style={{ gap: 10 }}>
          <p className="eyebrow">WINDOWS DESKTOP LAUNCHER · V2.0</p>
          <h1 style={{ fontSize: "clamp(1.7rem, 3.2vw, 2.4rem)", margin: 0 }}>
            {t("Вся платформа RL Championship в одной программе")}
          </h1>
          <p className="muted measure" style={{ margin: 0 }}>
            {t("Зарегистрируйтесь на сайте один раз и используйте программу: внутри доступны турниры, сетки, карточка игрока, Боевой пропуск, магазин, чек-ин, лобби в 1 клик и автоотправка .replay прямо из Rocket League.")}
          </p>
        </div>

        {user && deepLink ? (
          <div className="row" style={{ gap: 12, flexWrap: "wrap" }}>
            <a className="btn btn-gold btn-lg" href={deepLink}>
              {t("Открыть в RL Champ Client")}
            </a>
            <a className="btn btn-lg" href={installerUrl} target="_blank" rel="noopener noreferrer">
              {t("Скачать установщик (.exe)")}
            </a>
            <a className="btn btn-ghost btn-lg" href={portableUrl} target="_blank" rel="noopener noreferrer">
              {t("Портативная версия (.exe)")}
            </a>
          </div>
        ) : (
          <div className="row" style={{ gap: 12, flexWrap: "wrap" }}>
            <Link className="btn btn-gold btn-lg" href="/signup?next=%2Fapp%3Fwelcome%3D1">
              {t("Создать аккаунт и запустить")}
            </Link>
            <Link className="btn btn-lg" href="/login?next=%2Fapp">
              {t("Войти на сайт")}
            </Link>
            <a className="btn btn-ghost btn-lg" href={installerUrl} target="_blank" rel="noopener noreferrer" id="download">
              {t("Скачать .exe для Windows")}
            </a>
          </div>
        )}

        <p className="small muted" style={{ margin: 0 }}>
          {user
            ? t("Вы вошли как {nick}. Нажмите «Открыть в RL Champ Client» — программа запустится и войдёт в ваш профиль автоматически.", { nick: user.rl_nickname })
            : t("После входа на сайт кнопка запуска программы сразу авторизует вас в приложении без ввода паролей и токенов.")}
        </p>
      </div>

      <div className="grid-3">
        <div className="panel stack" style={{ gap: 6 }}>
          <strong className="eyebrow">01</strong>
          <h3>{t("Весь сайт внутри")}</h3>
          <p className="muted small" style={{ margin: 0 }}>
            {t("Турниры, рейтинг ELO, профиль с Epic Verified, Боевой пропуск, дуэли, прогнозы и магазин прямо в окне программы.")}
          </p>
        </div>
        <div className="panel stack" style={{ gap: 6 }}>
          <strong className="eyebrow">02</strong>
          <h3>{t("Авто-результат из .replay")}</h3>
          <p className="muted small" style={{ margin: 0 }}>
            {t("Программа сама находит файлы в Demos / DemosEpic, определяет команды и отправляет итог карты на сайт.")}
          </p>
        </div>
        <div className="panel stack" style={{ gap: 6 }}>
          <strong className="eyebrow">03</strong>
          <h3>{t("Лобби, Чек-ин и Live")}</h3>
          <p className="muted small" style={{ margin: 0 }}>
            {t("Уведомления о сопернике, готовое имя и пароль закрытого матча и живой эфир через BakkesMod SOS.")}
          </p>
        </div>
      </div>

      <div className="panel row between" style={{ flexWrap: "wrap", gap: 12 }}>
        <div className="stack" style={{ gap: 4 }}>
          <strong>{t("Играете с PlayStation, Xbox, Nintendo Switch или с телефона?")}</strong>
          <span className="muted small">{t("Все функции сайта по-прежнему доступны прямо в браузере без установки программы.")}</span>
        </div>
        <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>
          <Link className="btn btn-ghost btn-sm" href={welcome ? "/start" : "/play"}>
            {welcome ? t("Первые шаги в браузере") : t("Мои игры в браузере")}
          </Link>
          <Link className="btn btn-ghost btn-sm" href="/competitions">
            {t("Турниры")}
          </Link>
          <Link className="btn btn-ghost btn-sm" href="/me">
            {t("Профиль")}
          </Link>
        </div>
      </div>
    </div>
  );
}
