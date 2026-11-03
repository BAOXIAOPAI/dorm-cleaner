export interface RealtimeIdentity { dormId: string; memberId: string }
export interface RealtimeSocket {
  onopen: (() => void) | null;
  onmessage: ((event: { data: unknown }) => void) | null;
  onclose: ((event: { code: number }) => void) | null;
  onerror: (() => void) | null;
  send(value: string): void;
  close(): void;
}
interface Options {
  connect(): RealtimeSocket;
  session(): Promise<{ token: string }>;
  active(): boolean;
  onActivity(callback: (active: boolean) => void): () => void;
  retryMs?: number;
  handshakeMs?: number;
}
// A hint always fetches an authorized snapshot. Reconnecting also reconciles missed events.
// Background sockets are closed: Android remote push is a separate delivery mechanism.
export function subscribeCvmRealtime(options: Options, identity: RealtimeIdentity, changed: () => void): () => void {
  let stopped = false, active = options.active(), socket: RealtimeSocket | null = null;
  let retry: ReturnType<typeof setTimeout> | undefined, deadline: ReturnType<typeof setTimeout> | undefined;
  let attempt = 0, rejected = false;
  function clearTimers() {
    if (retry !== undefined) clearTimeout(retry);
    if (deadline !== undefined) clearTimeout(deadline);
    retry = deadline = undefined;
  }
  function disconnect() {
    clearTimers();
    const old = socket; socket = null;
    if (old) { old.onopen = old.onmessage = old.onclose = old.onerror = null; old.close(); }
  }
  function schedule() {
    if (stopped || !active || rejected || retry !== undefined) return;
    retry = setTimeout(() => { retry = undefined; start(); }, options.retryMs ?? Math.min(30000, 1000 * 2 ** Math.min(5, attempt++)) + Math.random() * 500);
  }
  function start() {
    if (stopped || !active || rejected || socket) return;
    let ws: RealtimeSocket;
    try { ws = options.connect(); socket = ws; } catch { schedule(); return; }
    const current = () => !stopped && active && socket === ws;
    const failed = () => { if (current()) { disconnect(); schedule(); } };
    deadline = setTimeout(failed, options.handshakeMs ?? 12000);
    ws.onopen = () => {
      void options.session().then(session => {
        if (current()) ws.send(JSON.stringify({ type: 'subscribe', token: session.token, ...identity }));
      }).catch(error => {
        if (!current()) return;
        if (error?.code === 'HTTP401' || error?.code === 'STORAGE') rejected = true;
        failed();
      });
    };
    let ready = false;
    ws.onmessage = event => {
      if (!current() || typeof event.data !== 'string') return;
      try {
        const m = JSON.parse(event.data);
        if (m.type === 'ready' && !ready) {
          ready = true; attempt = 0;
          if (deadline !== undefined) clearTimeout(deadline); deadline = undefined;
          changed();
        } else if (m.type === 'change' && ready) changed();
      } catch { /* Ignore malformed hints; periodic snapshot refresh remains available. */ }
    };
    ws.onclose = event => {
      if (!current()) return;
      if (event.code === 4001 || event.code === 1008) rejected = true;
      failed();
    };
    ws.onerror = failed;
  }
  const detach = options.onActivity(next => {
    active = next;
    if (active) start(); else disconnect();
  });
  start();
  return () => { stopped = true; detach(); disconnect(); };
}
