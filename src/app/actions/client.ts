"use server";

import { redirect } from "next/navigation";
import { requireUser, signShort } from "@/lib/auth";
import { issueClientToken, revokeClientToken } from "@/lib/client-auth";
import { FormError } from "@/lib/errors";
import { guard, ok } from "@/lib/forms";

export async function approveClientLinkAction(fd: FormData) {
  const port = Number(fd.get("port"));
  const state = String(fd.get("state") ?? "");
  const label = String(fd.get("label") ?? "Windows Client").slice(0, 60);
  const user = await requireUser(`/client-link?port=${encodeURIComponent(String(port))}&state=${encodeURIComponent(state)}`);
  if (!Number.isInteger(port) || port < 1024 || port > 65535 || !state) {
    throw new FormError("Неверные параметры подключения клиента");
  }
  const code = await signShort({ kind: "client-code", uid: user.id, label }, "5m");
  const u = new URL(`http://127.0.0.1:${port}/callback`);
  u.searchParams.set("code", code);
  u.searchParams.set("state", state);
  redirect(u.toString());
}

export async function generateClientTokenAction(fd: FormData) {
  const user = await requireUser("/me#client");
  const label = String(fd.get("label") ?? "Windows Client").trim().slice(0, 60) || "Windows Client";
  const issued = await issueClientToken(user.id, label);
  ok("/me#client", `Токен клиента (показывается один раз): ${issued.token}`);
}

export async function revokeClientTokenAction(fd: FormData) {
  const user = await requireUser("/me#client");
  const id = String(fd.get("token_id") ?? "");
  await guard("/me#client", async () => {
    if (!/^[0-9a-f-]{36}$/i.test(id)) throw new FormError("Неверный идентификатор токена");
    await revokeClientToken(user.id, id);
  });
  ok("/me#client", "Доступ программы отозван");
}
