import Link from "next/link";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { login } from "../actions/auth";
import { getUser } from "@/lib/auth";
import { DiscordButton } from "@/components/DiscordButton";
import { EpicButton } from "@/components/EpicButton";
import { oauthConfigured } from "@/lib/discord";
import { Flash, pick, type SP } from "@/components/ui";
import { SubmitButton } from "@/components/client";
import { getT } from "@/lib/i18n/server";

export async function generateMetadata() {
  const t = await getT();
  return { title: t("Вход") };
}

export default async function LoginPage({ searchParams }: { searchParams: SP }) {
  const [t, sp, hdrs] = await Promise.all([getT(), searchParams, headers()]);
  const inApp = (hdrs.get("user-agent") ?? "").includes("RLChampClient");
  const next = pick(sp, "next") || (inApp ? "/play" : "/app");
  if (await getUser()) redirect(next.startsWith("/") ? next : "/me");
  return (
    <div className="wrap section" style={{ maxWidth: 480 }}>
      <div className="stack">
        <h1 style={{ fontSize: "2rem" }}>{t("Вход")}</h1>
        <Flash sp={sp} />
        <form action={login} className="panel stack">
          <input type="hidden" name="next" value={next} />
          <label className="field">
            <span>Email</span>
            <input className="input" type="email" name="email" required autoComplete="email" />
          </label>
          <label className="field">
            <span>{t("Пароль")}</span>
            <input className="input" type="password" name="password" required autoComplete="current-password" />
          </label>
          <SubmitButton className="btn btn-lg" pendingText={t("Входим…")}>
            {t("Войти")}
          </SubmitButton>
          <DiscordButton mode="login" next={next} divider />
          <EpicButton mode="login" next={next} divider={!oauthConfigured()} />
        </form>
        <p className="muted">
          {t("Нет аккаунта?")} <Link href={`/signup?next=${encodeURIComponent(next)}`}>{t("Создать")}</Link>
          {" · "}
          <Link href="/reset">{t("Забыли пароль?")}</Link>
        </p>
        <p className="small muted" style={{ marginTop: 4 }}>
          {t("Если Telegram и Discord не привязаны, напишите администратору — он пришлёт одноразовую ссылку.")}
        </p>
      </div>
    </div>
  );
}
