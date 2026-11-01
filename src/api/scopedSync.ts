// One identity, one in-flight read. A committed write invalidates that read.
export class SyncScopeChangedError extends Error {
  readonly code = 'AUTH_REQUIRED';
  constructor() { super('登录身份已变更，请重新进入寝室'); }
}
export class ScopedSync<T> {
  private scope: string | null = null;
  private generation = 0;
  private revision = 0;
  private cached: { value: T; at: number } | null = null;
  private pending: Promise<T> | null = null;
  private failure: { error: unknown; until: number } | null = null;
  private failures = 0;
  private listeners = new Set<() => void>();
  constructor(private readonly load: (scope: string) => Promise<T>, private readonly now = Date.now) {}
  activate(scope: string | null): void {
    if (scope === this.scope) return;
    this.scope = scope; this.generation++; this.revision++;
    this.cached = null; this.pending = null; this.failure = null; this.failures = 0;
  }
  invalidate(): void { this.revision++; this.cached = null; }
  subscribe(callback: () => void): () => void {
    this.listeners.add(callback); return () => { this.listeners.delete(callback); };
  }
  lastSyncedAt(): number | null { return this.cached?.at ?? null; }
  peek(scope: string): T | null {
    if (scope !== this.scope) throw new SyncScopeChangedError();
    return this.cached?.value ?? null;
  }
  async read(scope: string, force = false): Promise<T> {
    if (scope !== this.scope) throw new SyncScopeChangedError();
    if (this.pending) return this.pending;
    if (!force && this.cached && this.now() - this.cached.at < 1000) return this.cached.value;
    if (!force && this.failure && this.now() < this.failure.until) throw this.failure.error;
    const generation = this.generation;
    const work = (async () => {
      try {
        let value: T; let revision: number;
        do {
          revision = this.revision;
          value = await this.load(scope);
          if (generation !== this.generation) throw new SyncScopeChangedError();
          // Coalesce all writes during this request into one follow-up read.
        } while (revision !== this.revision);
        this.cached = { value, at: this.now() }; this.failure = null; this.failures = 0;
        return value;
      } catch (error) {
        if (generation === this.generation) {
          const code = (error as { code?: unknown } | null)?.code;
          const retryAfter = (error as { retryAfterMs?: unknown } | null)?.retryAfterMs;
          const status = (error as { status?: unknown } | null)?.status;
          const transient = ['NETWORK', 'TIMEOUT', 'HTTP429'].includes(String(code))
            || code === 'HTTP_ERROR' && typeof status === 'number' && status >= 500;
          const delay = transient ? Math.min(60000, 15000 * 2 ** Math.min(3, this.failures++)) : Infinity;
          this.failure = { error, until: this.now() + Math.max(delay, typeof retryAfter === 'number' ? retryAfter : 0) };
        }
        throw error;
      }
    })();
    this.pending = work;
    try {
      const result = await work;
      if (generation === this.generation && this.pending === work) {
        this.pending = null;
        for (const callback of this.listeners) callback();
      }
      return result;
    } finally { if (this.pending === work) this.pending = null; }
  }
}
