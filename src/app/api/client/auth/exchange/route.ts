import { NextResponse } from "next/server";
import { verifyShort } from "@/lib/auth";
import { issueClientToken } from "@/lib/client-auth";
import { one } from "@/lib/db";

export async function POST(req: Request) {
  const body = (await req.json().catch(() => null)) as { code?: string; label?: string } | null;
  const p = await verifyShort<{ kind?: string; uid?: string; label?: string }>(body?.code);
  if (!p || p.kind !== "client-code" || !p.uid) {
    return NextResponse.json({ error: "Invalid or expired code" }, { status: 400 });
  }
  const user = await one<{
    id: string;
    rl_nickname: string;
    rl_id: string;
    platform: string;
    role: string;
    epic_id: string | null;
    epic_username: string | null;
  }>("select id, rl_nickname, rl_id, platform, role, epic_id, epic_username from users where id = $1", [p.uid]);
  if (!user) return NextResponse.json({ error: "User not found" }, { status: 404 });

  const issued = await issueClientToken(user.id, body?.label || p.label || "Windows Client");
  return NextResponse.json({
    token: issued.token,
    expiresAt: issued.expiresAt.toISOString(),
    user,
  });
}
