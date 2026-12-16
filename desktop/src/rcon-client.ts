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
    const urlChanged = this.url !== url;
    this.url = url;
    this.password = password;
    if (urlChanged && this.ws) this.disconnect();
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
          reject(
            new Error(
              `Не удалось подключиться к BakkesMod RCON (${this.url}). Проверьте, что BakkesMod запущен и в настройках включён RCON.`,
            ),
          );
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

      ws.on("error", () => {
        this.authed = false;
        this.onStatus(false);
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          reject(
            new Error(
              `Нет ответа от BakkesMod RCON (${this.url}). Запустите Rocket League с BakkesMod перед подключением.`,
            ),
          );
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
