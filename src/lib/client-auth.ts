import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { NextResponse } from "next/server";
import { q, one } from "./db";
import type { User } from "./auth";
import { FormError } from "./errors";
import { interpolate } from "./i18n/core";

export function clientErrorResponse(err: unknown): NextResponse {
  if (err instanceof FormError) {
    return NextResponse.json({ error: interpolate(err.message, err.params) }, { status: 400 });
  }
  throw err;
}

const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");

export async function issueClientToken(userId: string, label = "Windows Client"): Promise<{ id: string; token: string; expiresAt: Date }> {
  const token = `rlc_${randomBytes(32).toString("base64url")}`;
  const cleanLabel = label.trim().slice(0, 60) || "Windows Client";
  const row = await one<{ id: string; expires_at: Date }>(
    `insert into client_tokens (user_id, label, token_hash, expires_at)
     values ($1, $2, $3, now() + interval '90 days')
     returning id, expires_at`,
    [userId, cleanLabel, hashToken(token)],
  );
  return { id: row!.id, token, expiresAt: row!.expires_at };
}

export async function authenticateClient(req: Request): Promise<User | null> {
  const header = req.headers.get("authorization") ?? "";
  const m = /^Bearer\s+(\S+)$/i.exec(header.trim());
  if (!m) return null;
  const hash = hashToken(m[1]);
  const row = await one<User & { token_id: string }>(
    `select u.id, u.email, u.display_name, u.rl_nickname, u.rl_id, u.platform, u.contact, u.role,
            u.epic_id, u.epic_username, u.epic_verified_at, u.created_at, t.id as token_id
       from client_tokens t
       join users u on u.id = t.user_id
      where t.token_hash = $1 and t.expires_at > now()`,
    [hash],
  );
  if (!row) return null;
  await q("update client_tokens set last_used_at = now() where id = $1 and (last_used_at is null or last_used_at < now() - interval '5 minutes')", [row.token_id]).catch(() => {});
  const { token_id: _, ...user } = row;
  return user;
}

export async function listClientTokens(userId: string) {
  return q<{ id: string; label: string; last_used_at: Date | null; expires_at: Date; created_at: Date }>(
    "select id, label, last_used_at, expires_at, created_at from client_tokens where user_id = $1 and expires_at > now() order by created_at desc",
    [userId],
  );
}

export async function revokeClientToken(userId: string, tokenId: string) {
  await q("delete from client_tokens where id = $1 and user_id = $2", [tokenId, userId]);
}
