import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { epicAuthorizeUrl, epicOauthConfigured } from "@/lib/epic";
import { signShort } from "@/lib/auth";

export async function GET(req: Request) {
  const url = new URL(req.url);
  if (!epicOauthConfigured()) {
    return NextResponse.redirect(new URL("/login?err=" + encodeURIComponent("Вход через Epic Games ещё не настроен"), url));
  }
  const mode = url.searchParams.get("mode") === "link" ? "link" : "login";
  const nextRaw = url.searchParams.get("next") ?? "/me";
  const next = nextRaw.startsWith("/") && !nextRaw.startsWith("//") ? nextRaw : "/me";
  const nonce = crypto.randomUUID();
  (await cookies()).set("rla_epic_state", await signShort({ nonce, mode, next }, "10m"), {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: 600,
  });
  return NextResponse.redirect(epicAuthorizeUrl(nonce));
}
