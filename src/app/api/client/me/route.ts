import { NextResponse } from "next/server";
import { authenticateClient } from "@/lib/client-auth";
import { isAdmin, isReferee } from "@/lib/auth";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const user = await authenticateClient(req);
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  return NextResponse.json({
    user: {
      id: user.id,
      display_name: user.display_name,
      rl_nickname: user.rl_nickname,
      rl_id: user.rl_id,
      platform: user.platform,
      role: user.role,
      epic_id: user.epic_id ?? null,
      epic_username: user.epic_username ?? null,
      epic_verified_at: user.epic_verified_at ?? null,
    },
    permissions: {
      isReferee: isReferee(user.role),
      isAdmin: isAdmin(user.role),
    },
  });
}
