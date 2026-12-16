import "server-only";
import { cache } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { SignJWT, jwtVerify } from "jose";
import { one, dbConfigured } from "./db";

export type Role = "superadmin" | "admin" | "referee" | "participant";

export type User = {
  id: string;
  email: string;
  display_name: string;
  rl_nickname: string;
  rl_id: string;
  platform: "pc" | "playstation" | "xbox" | "switch";
  contact: string;
  role: Role;
  epic_id?: string | null;
  epic_username?: string | null;
  epic_verified_at?: string | null;
  created_at: string;
};

const COOKIE = "rla_session";

import { secret, hashPassword, verifyPassword, signShort, verifyShort } from "./crypto";
export { hashPassword, verifyPassword, signShort, verifyShort };

export async function createSession(userId: string) {
  const token = await new SignJWT({})
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(userId)
    .setIssuedAt()
    .setExpirationTime("30d")
    .sign(secret());
  (await cookies()).set(COOKIE, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: 60 * 60 * 24 * 30,
  });
}

export async function destroySession() {
  (await cookies()).delete(COOKIE);
}

export const getUser = cache(async (): Promise<User | null> => {
  if (!dbConfigured()) return null;
  const token = (await cookies()).get(COOKIE)?.value;
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, secret(), { algorithms: ["HS256"] });
    if (!payload.sub) return null;
    return await one<User>(
      "select id, email, display_name, rl_nickname, rl_id, platform, contact, role, epic_id, epic_username, epic_verified_at, created_at from users where id = $1",
      [payload.sub],
    );
  } catch {
    return null;
  }
});

export async function requireUser(next = "/"): Promise<User> {
  const u = await getUser();
  if (!u) redirect(`/login?next=${encodeURIComponent(next)}`);
  return u;
}

export const isAdmin = (r?: Role | null) => r === "admin" || r === "superadmin";
export const isReferee = (r?: Role | null) => r === "referee" || isAdmin(r);

/** Admin pages and actions. Participants never get past this. */
export async function requireAdmin(): Promise<User> {
  const u = await requireUser("/admin");
  if (!isAdmin(u.role)) redirect("/?err=" + encodeURIComponent("Нет доступа"));
  return u;
}

/** Referees can resolve disputes and manage match results/status. */
export async function requireReferee(): Promise<User> {
  const u = await requireUser("/admin");
  if (!isReferee(u.role)) redirect("/?err=" + encodeURIComponent("Нет доступа"));
  return u;
}

export const ROLE_LABELS: Record<Role, string> = {
  superadmin: "Супер-администратор",
  admin: "Администратор",
  referee: "Судья",
  participant: "Участник",
};

export const DISCORD_PENDING_COOKIE = "rla_discord_pending";
export type DiscordPending = { id: string; username: string; displayName: string; accessToken: string };

export async function getDiscordPending(): Promise<DiscordPending | null> {
  return verifyShort<DiscordPending>((await cookies()).get(DISCORD_PENDING_COOKIE)?.value);
}

export const EPIC_PENDING_COOKIE = "rla_epic_pending";
export type EpicPending = { accountId: string; displayName: string };

export async function getEpicPending(): Promise<EpicPending | null> {
  return verifyShort<EpicPending>((await cookies()).get(EPIC_PENDING_COOKIE)?.value);
}
