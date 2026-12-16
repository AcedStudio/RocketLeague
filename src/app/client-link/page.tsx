import { requireUser } from "@/lib/auth";
import { approveClientLinkAction } from "@/app/actions/client";
import { pick, type SP } from "@/components/ui";
import { SubmitButton } from "@/components/client";
import { getT } from "@/lib/i18n/server";

export const dynamic = "force-dynamic";

export async function generateMetadata() {
  const t = await getT();
  return { title: t("Подключение RL Champ Client"), robots: { index: false } };
}

export default async function ClientLinkPage({ searchParams }: { searchParams: SP }) {
  const t = await getT();
  const sp = await searchParams;
  const port = pick(sp, "port");
  const state = pick(sp, "state");
  const label = pick(sp, "label") || "Windows Client";
  const self = `/client-link?port=${encodeURIComponent(port)}&state=${encodeURIComponent(state)}&label=${encodeURIComponent(label)}`;
  const user = await requireUser(self);
  const validPort = /^\d+$/.test(port) && Number(port) >= 1024 && Number(port) <= 65535;

  return (
    <div className="wrap section" style={{ maxWidth: 520 }}>
      <div className="panel stack">
        <p className="eyebrow">RL Champ Client</p>
        <h1 style={{ fontSize: "1.7rem" }}>{t("Подключение программы")}</h1>
        <p className="muted">
          {t("Вы вошли как {nick}. Программа получит доступ к вашим турнирным матчам, чек-ину, автозагрузке .replay и эфиру.", { nick: user.rl_nickname })}
        </p>
        {validPort && state ? (
          <form action={approveClientLinkAction} className="stack">
            <input type="hidden" name="port" value={port} />
            <input type="hidden" name="state" value={state} />
            <input type="hidden" name="label" value={label} />
            <SubmitButton className="btn btn-lg btn-gold" pendingText={t("Подключаем…")}>
              {t("Разрешить подключение")}
            </SubmitButton>
          </form>
        ) : (
          <div className="flash flash-err">{t("Откройте эту страницу из кнопки «Войти через браузер» в программе RL Champ Client.")}</div>
        )}
      </div>
    </div>
  );
}
