import Link from "next/link";
import { getSettings } from "@/lib/data";
import { dbConfigured, one } from "@/lib/db";
import { getT } from "@/lib/i18n/server";

export async function generateMetadata() {
  const t = await getT();
  return { title: t("Политика конфиденциальности") };
}

export default async function PrivacyPage() {
  const t = await getT();
  const [s, tg] = await Promise.all([
    getSettings(),
    dbConfigured() ? one<{ value: string }>("select value from settings where key = 'tg_username'").catch(() => null) : null,
  ]);

  return (
    <div className="wrap section stack-lg" style={{ maxWidth: 760 }}>
      <div className="stack">
        <h1>{t("Политика конфиденциальности")}</h1>
        <p className="muted measure">
          {t("Настоящая политика объясняет, какие данные собирает платформа RL Championship (rlchamp.uz) и как они используются при участии в турнирах по Rocket League.")}
        </p>
      </div>

      <div className="panel stack">
        <h2>{t("Какие данные мы собираем")}</h2>
        <ul className="stack" style={{ gap: 10, paddingLeft: 18 }}>
          <li>{t("Epic Games (OAuth2 Basic Profile): только уникальный идентификатор аккаунта (Account ID) и отображаемое имя (Display Name) при добровольном входе или привязке профиля. Мы не получаем пароль, email, список друзей или платёжные данные Epic Games.")}</li>
          <li>{t("Профиль игрока: игровой ник, платформа (PC, PlayStation, Xbox, Nintendo Switch) и по желанию привязанные аккаунты Discord или Telegram для уведомлений и связи по матчам.")}</li>
          <li>{t("Турнирная статистика и .replay: результаты матчей, заголовки файлов .replay и live-состояние игры, переданные через RL Champ Client или сайт.")}</li>
          <li>{t("Технические cookie-файлы: используются исключительно для сохранения авторизованной сессии и выбранного языка сайта.")}</li>
        </ul>
      </div>

      <div className="panel stack">
        <h2>{t("Как мы используем данные")}</h2>
        <ul className="stack" style={{ gap: 10, paddingLeft: 18 }}>
          <li>{t("Подтверждение подлинности игроков и защита турниров от фейковых аккаунтов.")}</li>
          <li>{t("Автоматическая сверка участников, расчёт рейтинга ELO, публикация таблиц, карточек игроков и результатов матчей.")}</li>
          <li>{t("Мы не продаём и не передаём персональные данные третьим лицам для рекламы или маркетинга.")}</li>
        </ul>
      </div>

      <div className="panel stack">
        <h2>{t("Отзыв доступа и удаление данных")}</h2>
        <p className="muted measure">
          {t("Вы можете в любой момент отвязать аккаунт Epic Games, Discord или Telegram на странице своего профиля.")}
        </p>
        <p className="muted measure">
          {t("Для полного удаления аккаунта и всех связанных данных напишите организаторам через раздел контактов.")}
        </p>
        <div className="row" style={{ flexWrap: "wrap", gap: 10 }}>
          <Link href="/me" className="btn btn-sm">{t("Профиль")}</Link>
          <Link href="/contacts" className="btn btn-ghost btn-sm">{t("Контакты")}</Link>
          {s.contact_email && (
            <a className="btn btn-ghost btn-sm" href={`mailto:${s.contact_email}`}>
              {s.contact_email}
            </a>
          )}
          {tg?.value && (
            <a className="btn btn-ghost btn-sm" href={`https://t.me/${tg.value}`} target="_blank" rel="noopener noreferrer">
              Telegram: @{tg.value}
            </a>
          )}
          {s.discord_url && (
            <a className="btn btn-ghost btn-sm" href={s.discord_url} target="_blank" rel="noopener noreferrer">
              Discord
            </a>
          )}
        </div>
      </div>
    </div>
  );
}
