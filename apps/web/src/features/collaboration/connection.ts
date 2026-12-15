import ReconnectingWebSocket from "partysocket/ws";

import {
  type CompileMessage,
  type CompileReply,
  decodeCompileReply,
  encodeCompileMessage,
  isProjectEvent,
  projectEventsRequest,
} from "./protocol";

// The room closes sockets of people who may no longer read the project.
const accessRevokedCloseCode = 1008;

/** Receives the project's build and file events. */
export type ProjectEventHandlers = {
  onOpen: () => void;
  onEvent: (data: string | ArrayBuffer) => void;
  /** `revoked` when the room closed the socket because access is gone. */
  onDisconnect: (revoked: boolean) => void;
};

/** Project events and compile requests share one connection. */
export class CollaborationConnection {
  private socket: ReconnectingWebSocket | undefined;
  private heartbeat: ReturnType<typeof setInterval> | undefined;
  private pongAt = 0;
  private destroyed = false;
  private listeners = new Set<ProjectEventHandlers>();
  // Compile requests keep the socket open until answered.
  private requests = 0;
  private compiles = new Map<string, (reply: CompileReply | null) => void>();
  private opening = new Set<() => void>();

  constructor(
    projectId: string,
    private readonly path = `/api/collaboration/${projectId}`,
  ) {
    window.addEventListener("online", this.online);
    window.addEventListener("offline", this.offline);
  }

  isOpen() {
    return this.socket?.readyState === WebSocket.OPEN;
  }

  // A destroyed connection comes back when used again, as after remounting
  // what owns it.
  private revive() {
    if (!this.destroyed) return;
    this.destroyed = false;
    window.addEventListener("online", this.online);
    window.addEventListener("offline", this.offline);
  }

  // Whether anything needs the socket open.
  private wanted() {
    return Boolean(this.requests || this.listeners.size);
  }

  /**
   * Receives the project's events until the returned function is called. The
   * room sends the current build and file versions when asked, which happens
   * on every open and when a listener joins an open socket.
   */
  listen(handlers: ProjectEventHandlers) {
    this.revive();
    this.listeners.add(handlers);
    if (!this.socket && navigator.onLine !== false) this.connect();
    else if (this.isOpen()) {
      handlers.onOpen();
      this.socket?.send(projectEventsRequest);
    }
    return () => {
      if (!this.listeners.delete(handlers)) return;
      if (!this.wanted()) this.closeIdle();
    };
  }

  /**
   * Asks the room to save every unsaved document and build the saved
   * project. Resolves with null when the socket closes before the answer, so
   * whether the build was accepted is unknown.
   */
  async compile(
    message: CompileMessage,
    signal?: AbortSignal,
  ): Promise<CompileReply | null> {
    this.requests++;
    try {
      if (this.destroyed) throw new Error("Project closed");
      if (!this.socket && navigator.onLine !== false) this.connect();
      await this.whenOpen(signal);
      const reply = Promise.withResolvers<CompileReply | null>();
      this.compiles.set(message.id, reply.resolve);
      const abort = () => reply.reject(signal?.reason);
      signal?.addEventListener("abort", abort, { once: true });
      try {
        const { socket } = this;
        if (socket?.readyState !== WebSocket.OPEN)
          throw new Error("Collaboration disconnected. Try compiling again.");
        socket.send(encodeCompileMessage(message));
        return await reply.promise;
      } finally {
        signal?.removeEventListener("abort", abort);
        this.compiles.delete(message.id);
      }
    } finally {
      this.requests--;
      if (!this.wanted()) this.closeIdle();
    }
  }

  private whenOpen(signal?: AbortSignal) {
    if (this.isOpen()) return Promise.resolve();
    return new Promise<void>((resolve, reject) => {
      const done = (error?: unknown) => {
        clearTimeout(timer);
        this.opening.delete(opened);
        signal?.removeEventListener("abort", aborted);
        if (error === undefined) resolve();
        else reject(error);
      };
      const opened = () => done();
      const aborted = () => done(signal?.reason);
      const timer = setTimeout(
        () =>
          done(
            new Error(
              "Connect to collaboration before compiling. Your edits are kept in this browser.",
            ),
          ),
        15_000,
      );
      this.opening.add(opened);
      signal?.addEventListener("abort", aborted, { once: true });
    });
  }

  private offline = () => {
    this.closeIdle();
    this.notifyDisconnect(false);
  };

  private online = () => {
    if (this.destroyed || !this.wanted()) return;
    if (!this.socket) this.connect();
    else if (this.socket.readyState !== WebSocket.OPEN) this.socket.reconnect();
  };

  private detachSocket() {
    const socket = this.socket;
    this.socket = undefined;
    if (!socket) return;
    socket.onopen = null;
    socket.onmessage = null;
    socket.onclose = null;
    socket.onerror = null;
    socket.close();
  }

  private closeIdle() {
    clearInterval(this.heartbeat);
    this.detachSocket();
  }

  private notifyDisconnect(revoked: boolean) {
    clearInterval(this.heartbeat);
    for (const handlers of this.listeners) handlers.onDisconnect(revoked);
    this.settleCompiles();
  }

  // Requests sent on a socket that closed may or may not have arrived.
  private settleCompiles() {
    for (const settle of this.compiles.values()) settle(null);
    this.compiles.clear();
  }

  private connect() {
    if (this.destroyed || this.socket || !this.wanted()) return;
    const url = new URL(this.path, window.location.href);
    url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
    const socket = new ReconnectingWebSocket(url.href, [], {
      WebSocket: globalThis.WebSocket,
      minReconnectionDelay: 250,
      maxReconnectionDelay: 10_000,
      reconnectionDelayGrowFactor: 2,
      maxEnqueuedMessages: 0,
      shouldReconnectOnClose: () =>
        !this.destroyed && this.wanted() && navigator.onLine !== false,
    });
    socket.binaryType = "arraybuffer";
    this.socket = socket;
    socket.onopen = () => {
      if (this.socket !== socket) return;
      this.pongAt = Date.now();
      for (const opened of this.opening) opened();
      if (this.listeners.size) {
        for (const handlers of this.listeners) handlers.onOpen();
        socket.send(projectEventsRequest);
      }
      clearInterval(this.heartbeat);
      this.heartbeat = setInterval(() => {
        if (
          Date.now() - this.pongAt > 45_000 ||
          socket.readyState !== WebSocket.OPEN
        ) {
          this.notifyDisconnect(false);
          socket.reconnect();
        } else {
          socket.send("ping");
        }
      }, 15_000);
    };
    socket.onmessage = (event: MessageEvent<unknown>) => {
      if (this.socket !== socket) return;
      if (event.data === "pong") {
        this.pongAt = Date.now();
        return;
      }
      if (isProjectEvent(event.data)) {
        for (const handlers of this.listeners) handlers.onEvent(event.data);
        return;
      }
      try {
        const reply = decodeCompileReply(event.data);
        if (reply) {
          this.compiles.get(reply.id)?.(reply);
        }
      } catch {
        socket.reconnect();
      }
    };
    socket.onclose = (event) => {
      if (this.socket !== socket) return;
      this.notifyDisconnect(event.code === accessRevokedCloseCode);
    };
    socket.onerror = () => {
      if (this.socket !== socket) return;
      this.notifyDisconnect(false);
    };
  }

  destroy() {
    if (this.destroyed) return;
    this.destroyed = true;
    window.removeEventListener("online", this.online);
    window.removeEventListener("offline", this.offline);
    clearInterval(this.heartbeat);
    this.detachSocket();
    this.listeners.clear();
    this.settleCompiles();
  }
}
