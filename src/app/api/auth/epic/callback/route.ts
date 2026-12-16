import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { q, one, isUniqueViolation } from "@/lib/db";
import { createSession, getUser, signShort, verifyShort, EPIC_PENDING_COOKIE } from "@/lib/auth";
import { epicExchangeCode } from "@/lib/epic";

function back(req: Request, path: string, key: "ok" | "err", msg: string) {
  const u = new URL(path, req.url);
  u.searchParams.set(key, msg);
  return NextResponse.redirect(u);
}

export async function GET(req: Request) {
  const url = new URL(req.url);
  const jar = await cookies();
  const state = await verifyShort<{ nonce: string; mode: "login" | "link"; next: string }>(jar.get("rla_epic_state")?.value);
  jar.delete("rla_epic_state");
  if (url.searchParams.get("error")) return back(req, "/login", "err", "Вход через Epic Games отменён");
  if (!state || state.nonce !== url.searchParams.get("state")) return back(req, "/login", "err", "Сессия входа устарела, попробуйте ещё раз");

  let epic: Awaited<ReturnType<typeof epicExchangeCode>>;
  try {
    epic = await epicExchangeCode(url.searchParams.get("code") ?? "");
  } catch (err) {
    console.error("[epic] oauth", err);
    return back(req, "/login", "err", "Epic Games не подтвердил вход, попробуйте ещё раз");
  }

  if (state.mode === "link") {
    const user = await getUser();
    if (!user) return back(req, "/login", "err", "Сначала войдите в аккаунт");
    try {
      await q(
        "update users set epic_id = $2, epic_username = $3, epic_verified_at = now() where id = $1",
        [user.id, epic.accountId, epic.displayName],
      );
    } catch (err) {
      if (isUniqueViolation(err)) return back(req, "/me", "err", "Этот Epic Games аккаунт уже привязан к другому профилю");
      throw err;
    }
    return back(req, "/me", "ok", "Epic Games привязан и подтверждён");
  }

  const existing = await one<{ id: string }>("select id from users where epic_id = $1", [epic.accountId]);
  if (existing) {
    await q("update users set epic_username = $2, epic_verified_at = coalesce(epic_verified_at, now()) where id = $1", [existing.id, epic.displayName]);
    await createSession(existing.id);
    return NextResponse.redirect(new URL(state.next, req.url));
  }

  jar.set(EPIC_PENDING_COOKIE, await signShort({ accountId: epic.accountId, displayName: epic.displayName }, "15m"), {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: 900,
  });
  const s = new URL("/signup", req.url);
  s.searchParams.set("next", state.next);
  return NextResponse.redirect(s);
}
