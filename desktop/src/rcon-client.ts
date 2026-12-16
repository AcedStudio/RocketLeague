import WebSocket from "ws";

export class RconClient {
  private ws: WebSocket | null = null;
  private authed = false;

  constructor(
    private url: string,
    private password: string,
    private onStatus: (connected: boolean) => void,
    private onLog: (level: "info" | "ok" | "warn" | "err", text: string) => void,
  ) {}

  configure(url: string, password: string) {
    this.url = url;
    this.password = password;
  }

  async connect(): Promise<void> {
    this.disconnect();
    return new Promise((resolve, reject) => {
      let settled = false;
      const ws = new WebSocket(this.url);
      this.ws = ws;
      const timer = setTimeout(() => {
        if (!settled) {
          settled = true;
          this.disconnect();
          reject(new Error("Таймаут подключения к BakkesMod RCON"));
        }
      }, 4000);

      ws.on("open", () => {
        if (this.password) {
          ws.send(`rcon_password ${this.password}`);
        }
        this.authed = true;
        this.onStatus(true);
        this.onLog("ok", `BakkesMod RCON подключён (${this.url})`);
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          resolve();
        }
      });

      ws.on("message", (msg) => {
        const line = msg.toString("utf8").trim();
        if (line) this.onLog("info", `RCON: ${line}`);
      });

      ws.on("close", () => {
        this.authed = false;
        this.onStatus(false);
      });

      ws.on("error", (err) => {
        this.authed = false;
        this.onStatus(false);
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          reject(err);
        }
      });
    });
  }

  disconnect() {
    if (this.ws) {
      this.ws.removeAllListeners();
      try {
        this.ws.close();
      } catch {
        // ignore
      }
      this.ws = null;
    }
    this.authed = false;
    this.onStatus(false);
  }

  async sendCommand(cmd: string) {
    const clean = cmd.trim();
    if (!clean) return;
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN || !this.authed) {
      await this.connect();
    }
    this.ws!.send(clean);
    this.onLog("info", `RCON → ${clean}`);
  }
}
