import type {
  ClientToServerMessage,
  ServerToClientMessage,
} from '../game/types';

export type ServerMessageListener = (msg: ServerToClientMessage) => void;

export class MultiplayerClient {
  private ws: WebSocket | null = null;
  private listeners = new Set<ServerMessageListener>();
  private queue: ClientToServerMessage[] = [];
  private joinPayload: Extract<ClientToServerMessage, { type: 'player:join' }> | null = null;
  private reconnectTimer: number | null = null;
  private disposed = false;

  public playerId: string | null = null;
  public connected = false;

  connect(joinPayload: Extract<ClientToServerMessage, { type: 'player:join' }>) {
    this.joinPayload = joinPayload;
    this.disposed = false;
    this.openSocket();
  }

  private openSocket() {
    if (this.disposed) return;
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const url = `${proto}//${window.location.host}/ws`;
    const ws = new WebSocket(url);
    this.ws = ws;

    ws.onopen = () => {
      this.connected = true;
      if (this.joinPayload) {
        ws.send(JSON.stringify(this.joinPayload));
      }
      while (this.queue.length > 0) {
        const next = this.queue.shift();
        if (next) ws.send(JSON.stringify(next));
      }
    };

    ws.onmessage = (ev) => {
      let msg: ServerToClientMessage;
      try {
        msg = JSON.parse(String(ev.data)) as ServerToClientMessage;
      } catch {
        return;
      }

      if (msg.type === 'world:init') {
        this.playerId = msg.playerId;
      }
      for (const cb of this.listeners) {
        cb(msg);
      }
    };

    ws.onclose = () => {
      this.connected = false;
      this.ws = null;
      if (!this.disposed) {
        this.reconnectTimer = window.setTimeout(() => this.openSocket(), 2000);
      }
    };

    ws.onerror = () => {
      ws.close();
    };
  }

  send(msg: ClientToServerMessage) {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(msg));
    } else if (msg.type !== 'player:move') {
      this.queue.push(msg);
    }
  }

  subscribe(cb: ServerMessageListener): () => void {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }

  dispose() {
    this.disposed = true;
    if (this.reconnectTimer !== null) clearTimeout(this.reconnectTimer);
    this.ws?.close();
    this.ws = null;
  }
}
