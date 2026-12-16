import { getT } from "@/lib/i18n/server";
import { epicOauthConfigured } from "@/lib/epic";

function EpicLogo() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M4 2.5A1.5 1.5 0 0 1 5.5 1h13A1.5 1.5 0 0 1 20 2.5v14.1a2.5 2.5 0 0 1-1.38 2.24l-5.72 2.86a2 2 0 0 1-1.8 0l-5.72-2.86A2.5 2.5 0 0 1 4 16.6V2.5Zm4.2 3.2v10.1l3.8 1.9 3.8-1.9v-2.2H11.5v-1.8h3.5V9.6h-3.5V7.9h4.3V5.7H8.2Z" />
    </svg>
  );
}

export async function EpicButton({ mode, next, label, divider }: { mode: "login" | "link"; next?: string; label?: string; divider?: boolean }) {
  if (!epicOauthConfigured()) return null;
  const t = await getT();
  const href = `/api/auth/epic?mode=${mode}${next ? `&next=${encodeURIComponent(next)}` : ""}`;
  const button = (
    // eslint-disable-next-line @next/next/no-html-link-for-pages
    <a href={href} className="btn btn-lg btn-epic">
      <EpicLogo />
      {label ?? t("Войти через Epic Games")}
    </a>
  );
  if (!divider) return button;
  return (
    <>
      <div className="or-divider">
        <span>{t("или")}</span>
      </div>
      {button}
    </>
  );
}
