import {
  type CompileMessage,
  type CompileReply,
  decodeCompileReply,
  decodeMultiplexServerMessage,
  encodeCompileMessage,
  encodeMultiplexClientMessage,
  isProjectEvent,
  projectEventsRequest,
  type MultiplexClientMessage,
  multiplexCollaborationProtocol,
  type MultiplexServerMessage,
  protocolSearchParam,
} from "./protocol";

// The room closes sockets of people who may no longer read the project.
const accessRevokedCloseCode = 1008;

export type CollaborationChannelHandlers = {
  onOpen: () => void;
  onMessage: (message: MultiplexServerMessage) => void;
  onDisconnect: () => void;
  onClosed?: (reason: string) => void;
};

/** Receives the project's build, file and comment events. */
export type ProjectEventHandlers = {
  onOpen: () => void;
  onEvent: (data: string | ArrayBuffer) => void;
  /** `revoked` when the room closed the socket because access is gone. */
  onDisconnect: (revoked: boolean) => void;
};

export type CollaborationChannel = {
  send: (message: MultiplexClientMessage) => boolean;
  isOpen: () => boolean;
  detach: () => void;
};

/**
 * A single multiplexed WebSocket connection per project. Open files, the
 * scratchpad and the project's events share it, so a project tab opens one
 * socket. The account's settings documents use one at their own path.
 */
export class CollaborationConnection {
  private socket: WebSocket | undefined;
  private reconnect: ReturnType<typeof setTimeout> | undefined;
  private heartbeat: ReturnType<typeof setInterval> | undefined;
  private pongAt = 0;
  private attempts = 0;
  private destroyed = false;
  private channels = new Map<string, CollaborationChannelHandlers>();
  // Project event listeners keep the socket open, like channels.
  private listeners = new Set<ProjectEventHandlers>();
  // Compile requests keep the socket open, like channels, until answered.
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

  // A destroyed connection comes back when used again, as after React
  // remounts what owns it.
  private revive() {
    if (!this.destroyed) return;
    this.destroyed = false;
    window.addEventListener("online", this.online);
    window.addEventListener("offline", this.offline);
  }

  // Whether anything needs the socket open.
  private wanted() {
    return Boolean(this.channels.size || this.requests || this.listeners.size);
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

  attach(
    nodeId: string,
    handlers: CollaborationChannelHandlers,
  ): CollaborationChannel {
    this.revive();
    this.channels.set(nodeId, handlers);
    if (!this.socket && navigator.onLine !== false) this.connect();
    let detached = false;
    return {
      send: (message) => {
        if (detached || this.channels.get(nodeId) !== handlers) return false;
        return this.send(message);
      },
      isOpen: () => !detached && this.isOpen(),
      detach: () => {
        if (detached) return;
        detached = true;
        if (this.channels.get(nodeId) !== handlers) return;
        this.send({ type: "close", nodeId });
        this.channels.delete(nodeId);
        if (!this.wanted()) this.closeIdle();
      },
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

  private send(message: MultiplexClientMessage) {
    if (this.socket?.readyState !== WebSocket.OPEN) return false;
    this.socket.send(encodeMultiplexClientMessage(message));
    return true;
  }

  private offline = () => this.disconnect();

  private online = () => {
    if (this.destroyed || !this.wanted()) return;
    if (!this.socket || this.socket.readyState === WebSocket.CLOSED) {
      clearTimeout(this.reconnect);
      this.connect();
    }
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
    clearTimeout(this.reconnect);
    clearInterval(this.heartbeat);
    this.detachSocket();
    this.attempts = 0;
  }

  private disconnect(revoked = false) {
    this.detachSocket();
    clearInterval(this.heartbeat);
    for (const handlers of this.channels.values()) handlers.onDisconnect();
    for (const handlers of this.listeners) handlers.onDisconnect(revoked);
    this.settleCompiles();
    clearTimeout(this.reconnect);
    if (!this.destroyed && this.wanted() && navigator.onLine !== false)
      this.reconnect = setTimeout(
        () => this.connect(),
        Math.min(10_000, 250 * 2 ** this.attempts++) + Math.random() * 250,
      );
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
    url.searchParams.set(protocolSearchParam, multiplexCollaborationProtocol);
    const socket = new WebSocket(url);
    socket.binaryType = "arraybuffer";
    this.socket = socket;
    socket.onopen = () => {
      if (this.socket !== socket) return;
      this.pongAt = Date.now();
      this.attempts = 0;
      for (const handlers of this.channels.values()) handlers.onOpen();
      for (const opened of this.opening) opened();
      if (this.listeners.size) {
        for (const handlers of this.listeners) handlers.onOpen();
        socket.send(projectEventsRequest);
      }
      this.heartbeat = setInterval(() => {
        if (
          Date.now() - this.pongAt > 45_000 ||
          socket.readyState !== WebSocket.OPEN
        )
          this.disconnect();
        else socket.send("ping");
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
          return;
        }
        const data = decodeMultiplexServerMessage(event.data);
        if (data.type === "people") {
          for (const handlers of this.channels.values())
            handlers.onMessage(data);
          return;
        }
        if (data.type === "closed") {
          this.channels.get(data.nodeId)?.onClosed?.(data.reason);
          return;
        }
        if (data.type === "error" && !data.nodeId) {
          for (const handlers of this.channels.values())
            handlers.onMessage(data);
          return;
        }
        if (data.nodeId) this.channels.get(data.nodeId)?.onMessage(data);
      } catch {
        for (const handlers of this.channels.values())
          handlers.onMessage({
            type: "error",
            message: "Could not synchronize this file. Reconnect to try again.",
          });
        socket.close();
      }
    };
    socket.onclose = (event: CloseEvent) => {
      if (this.socket === socket)
        this.disconnect(event.code === accessRevokedCloseCode);
    };
    socket.onerror = () => {
      if (this.socket === socket) this.disconnect();
    };
  }

  destroy() {
    if (this.destroyed) return;
    this.destroyed = true;
    window.removeEventListener("online", this.online);
    window.removeEventListener("offline", this.offline);
    clearTimeout(this.reconnect);
    clearInterval(this.heartbeat);
    this.detachSocket();
    this.channels.clear();
    this.listeners.clear();
    this.settleCompiles();
  }
}
