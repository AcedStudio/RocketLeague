import { contextBridge, ipcRenderer } from "electron";
import type { ClientConfig } from "./types";

export type Rect = { x: number; y: number; width: number; height: number };

contextBridge.exposeInMainWorld("rlClient", {
  getState: () => ipcRenderer.invoke("state:get"),
  refresh: () => ipcRenderer.invoke("state:refresh"),
  rescanDiagnostics: () => ipcRenderer.invoke("app:rescan"),
  scanReplayHistory: () => ipcRenderer.invoke("app:scanReplays"),
  claimDailyBonus: () => ipcRenderer.invoke("app:claimDaily"),
  claimQuest: (ref: string) => ipcRenderer.invoke("app:claimQuest", ref),
  toggleMiniMode: () => ipcRenderer.invoke("app:toggleMini"),
  launchRocketLeague: () => ipcRenderer.invoke("app:launchRL"),
  openDir: (dirPath: string) => ipcRenderer.invoke("app:openDir", dirPath),
  authBrowser: () => ipcRenderer.invoke("auth:browser"),
  authCancel: () => ipcRenderer.invoke("auth:cancel"),
  authToken: (token: string) => ipcRenderer.invoke("auth:token", token),
  logout: () => ipcRenderer.invoke("auth:logout"),
  updateConfig: (patch: Partial<ClientConfig>) => ipcRenderer.invoke("config:update", patch),
  pickReplayDir: () => ipcRenderer.invoke("config:pickReplayDir"),
  checkIn: (matchId: string) => ipcRenderer.invoke("match:checkin", matchId),
  ensureLobby: (matchId: string, custom?: { name?: string; password?: string; region?: string }) =>
    ipcRenderer.invoke("match:lobby", matchId, custom),
  sendMatchChat: (matchId: string, message: string) => ipcRenderer.invoke("match:chat", matchId, message),
  uploadReplay: (matchId: string, swapTeams?: boolean) => ipcRenderer.invoke("match:uploadReplay", matchId, swapTeams),
  uploadReplayFile: (matchId: string, filePath: string, swapTeams?: boolean) =>
    ipcRenderer.invoke("match:uploadReplayFile", matchId, filePath, swapTeams),
  rconConnect: () => ipcRenderer.invoke("rcon:connect"),
  rconSend: (cmd: string) => ipcRenderer.invoke("rcon:send", cmd),
  openExternal: (url: string) => ipcRenderer.invoke("shell:open", url),
  webNavigate: (routePath: string, bounds?: Rect) => ipcRenderer.invoke("view:navigate", routePath, bounds),
  webSetBounds: (bounds: Rect) => ipcRenderer.invoke("view:bounds", bounds),
  webHide: () => ipcRenderer.invoke("view:hide"),
  webBack: () => ipcRenderer.invoke("view:back"),
  webForward: () => ipcRenderer.invoke("view:forward"),
  webReload: () => ipcRenderer.invoke("view:reload"),
  onState: (fn: (payload: unknown) => void) => {
    const listener = (_e: unknown, payload: unknown) => fn(payload);
    ipcRenderer.on("state:update", listener);
    return () => ipcRenderer.removeListener("state:update", listener);
  },
  onNotify: (fn: (payload: { kind: "info" | "ok" | "warn" | "err"; title: string; body: string }) => void) => {
    const listener = (_e: unknown, payload: { kind: "info" | "ok" | "warn" | "err"; title: string; body: string }) => fn(payload);
    ipcRenderer.on("ui:notify", listener);
    return () => ipcRenderer.removeListener("ui:notify", listener);
  },
  onWebNav: (fn: (payload: { url: string; path: string; canGoBack: boolean; canGoForward: boolean; loading: boolean; title: string }) => void) => {
    const listener = (_e: unknown, payload: { url: string; path: string; canGoBack: boolean; canGoForward: boolean; loading: boolean; title: string }) => fn(payload);
    ipcRenderer.on("view:nav", listener);
    return () => ipcRenderer.removeListener("view:nav", listener);
  },
  onDeepLinkRoute: (fn: (payload: { tab: string; path?: string; matchId?: string }) => void) => {
    const listener = (_e: unknown, payload: { tab: string; path?: string; matchId?: string }) => fn(payload);
    ipcRenderer.on("app:deeplink", listener);
    return () => ipcRenderer.removeListener("app:deeplink", listener);
  },
});
