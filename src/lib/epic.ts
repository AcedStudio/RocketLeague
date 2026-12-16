import "server-only";
import { siteUrl } from "./discord";

export function epicEnv() {
  return {
    clientId: process.env.EPIC_CLIENT_ID ?? "",
    clientSecret: process.env.EPIC_CLIENT_SECRET ?? "",
    redirectUri: process.env.EPIC_REDIRECT_URI || `${siteUrl()}/api/auth/epic/callback`,
  };
}

export const epicOauthConfigured = () => !!(epicEnv().clientId && epicEnv().clientSecret);

export class EpicError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export function epicAuthorizeUrl(state: string): string {
  const { clientId, redirectUri } = epicEnv();
  const u = new URL("https://www.epicgames.com/id/authorize");
  u.searchParams.set("client_id", clientId);
  u.searchParams.set("redirect_uri", redirectUri);
  u.searchParams.set("response_type", "code");
  u.searchParams.set("scope", "basic_profile");
  u.searchParams.set("state", state);
  return u.toString();
}

export async function epicExchangeCode(code: string): Promise<{ accountId: string; displayName: string }> {
  const { clientId, clientSecret, redirectUri } = epicEnv();
  const auth = Buffer.from(`${clientId}:${clientSecret}`).toString("base64");
  const tokenRes = await fetch("https://api.epicgames.dev/epic/oauth/v2/token", {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      Authorization: `Basic ${auth}`,
    },
    body: new URLSearchParams({
      grant_type: "authorization_code",
      code,
      redirect_uri: redirectUri,
    }),
    signal: AbortSignal.timeout(10_000),
  });
  const tokenText = await tokenRes.text();
  if (!tokenRes.ok) throw new EpicError(tokenRes.status, tokenText.slice(0, 300));
  const tok = JSON.parse(tokenText) as { access_token: string; account_id?: string };

  const infoRes = await fetch("https://api.epicgames.dev/epic/oauth/v2/userInfo", {
    headers: { Authorization: `Bearer ${tok.access_token}` },
    signal: AbortSignal.timeout(10_000),
  });
  const infoText = await infoRes.text();
  if (!infoRes.ok) throw new EpicError(infoRes.status, infoText.slice(0, 300));
  const info = JSON.parse(infoText) as { sub?: string; account_id?: string; displayName?: string; preferred_username?: string };
  const accountId = info.sub || info.account_id || tok.account_id;
  if (!accountId) throw new EpicError(500, "Epic account_id missing");
  const displayName = info.displayName || info.preferred_username || accountId.slice(0, 12);
  return { accountId, displayName };
}
