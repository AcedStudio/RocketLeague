import Link from "next/link";
import { getSettings } from "@/lib/data";
import { one, dbConfigured } from "@/lib/db";
import { getT } from "@/lib/i18n/server";

export async function generateMetadata() {
  const t = await getT();
  return { title: t("Контакты") };
}

export default async function ContactsPage() {
  const t = await getT();
  const [s, tg] = await Promise.all([
    getSettings(),
    dbConfigured() ? one<{ value: string }>("select value from settings where key = 'tg_username'").catch(() => null) : null,
  ]);
  return (
    <div className="wrap section stack-lg" style={{ maxWidth: 720 }}>
      <div className="stack">
        <h1>{t("Контакты")}</h1>
        <p className="muted measure">
          {t("По вопросам регистрации, спорных матчей, партнёрства и работы платформы обращайтесь напрямую к организаторам.")}
        </p>
      </div>
      <div className="panel stack">
        <h2>{t("Связаться с организаторами")}</h2>
        {s.discord_url || s.contact_email || tg?.value ? (
          <div className="stack" style={{ gap: 10 }}>
            {s.discord_url && (
              <a className="btn" href={s.discord_url} target="_blank" rel="noopener noreferrer">
                {t("Discord сервер")}
              </a>
            )}
            {tg?.value && (
              <a className="btn btn-ghost" href={`https://t.me/${tg.value}`} target="_blank" rel="noopener noreferrer">
                Telegram: @{tg.value}
              </a>
            )}
            {s.contact_email && (
              <a className="btn btn-ghost" href={`mailto:${s.contact_email}`}>
                {s.contact_email}
              </a>
            )}
          </div>
        ) : (
          <p className="muted small">{t("Контакты организаторов скоро появятся.")}</p>
        )}
      </div>
      <div className="row">
        <Link href="/faq" className="btn btn-ghost">{t("Вопросы и ответы")}</Link>
        <Link href="/rules" className="btn btn-ghost">{t("Правила")}</Link>
      </div>
    </div>
  );
}
