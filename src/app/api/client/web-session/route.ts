import { NextResponse } from "next/server";
import { createSession, verifyShort } from "@/lib/auth";
import { one } from "@/lib/db";
import { safeNext } from "@/lib/forms";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const u = new URL(req.url);
  const ticket = u.searchParams.get("ticket") ?? "";
  const p = await verifyShort<{ kind?: string; uid?: string; next?: string }>(ticket);
  if (!p || p.kind !== "client-web" || !p.uid) {
    return NextResponse.redirect(new URL("/login?err=" + encodeURIComponent("Ссылка входа истекла"), req.url));
  }
  const exists = await one<{ id: string }>("select id from users where id = $1", [p.uid]);
  if (!exists) {
    return NextResponse.redirect(new URL("/login", req.url));
  }
  await createSession(p.uid);
  const next = safeNext(u.searchParams.get("next") ?? p.next, "/");
  return NextResponse.redirect(new URL(next, req.url));
}
