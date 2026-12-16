import type { MetadataRoute } from "next";
import { getT } from "@/lib/i18n/server";

export const dynamic = "force-dynamic";

export default async function manifest(): Promise<MetadataRoute.Manifest> {
  const t = await getT();
  return {
    name: "RL Championship",
    short_name: "RL Champ",
    description: t("Rocket League: лиги и кубки, таблицы, расписание матчей и рейтинг игроков."),
    start_url: "/",
    scope: "/",
    display: "standalone",
    orientation: "portrait",
    background_color: "#081A32",
    theme_color: "#081A32",
    lang: t.locale,
    icons: [
      { src: "/api/app-icon/192", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/api/app-icon/512", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/api/app-icon/512", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
    shortcuts: [
      { name: t("Мои игры"), url: "/play" },
      { name: t("Соревнования"), url: "/competitions" },
    ],
  };
}
