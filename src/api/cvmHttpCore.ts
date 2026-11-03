import { CloudBaseHttpError } from './cloudbaseHttpCore';
import type { RealtimeIdentity } from './cvmRealtime';

interface Session { token: string; expiresAt: number }
interface State { version: 1; session: Session | null }
interface Options {
  baseUrl: string;
  storage: { getItem(key: string): Promise<string | null>; setItem(key: string, value: string): Promise<void> };
  fetch: typeof fetch; now?: () => number; timeoutMs?: number;
  realtime?: (identity: RealtimeIdentity, changed: () => void, session: () => Promise<Session>) => () => void;
}
const object = (v: unknown): Record<string, unknown> | null => v && typeof v === 'object' && !Array.isArray(v) ? v as Record<string, unknown> : null;
const valid = (v: unknown): v is Session => {
  const s = object(v);
  return Boolean(s && typeof s.token === 'string' && /^[A-Za-z0-9_-]{43}$/.test(s.token)
    && typeof s.expiresAt === 'number' && Number.isFinite(s.expiresAt) && s.expiresAt > 0);
};
// Native CVM auth is opaque-token based. No CloudBase credentials or endpoint fallback.
export class CvmHttpClient {
  readonly storageKey: string;
  private state?: State;
  private loading?: Promise<State>;
  private generation = 0;
  private rejectedToken?: string;
  private writes: Promise<void> = Promise.resolve();
  private authFlight?: { generation: number; promise: Promise<Session> };
  private readonly now: () => number;
  constructor(private readonly options: Options) {
    if (options.baseUrl !== 'https://192.0.2.10') throw new CloudBaseHttpError('CONFIGURATION', 'config');
    this.storageKey = '@susu_cvm_test:v1:https://192.0.2.10:auth';
    this.now = options.now || Date.now;
  }
  private current(generation: number) {
    if (generation !== this.generation) throw new CloudBaseHttpError('CANCELLED', 'auth');
  }
  private async load(): Promise<State> {
    if (this.state) return this.state;
    if (this.loading) return this.loading;
    const pending = (async () => {
      try {
        const raw = await this.options.storage.getItem(this.storageKey);
        if (raw === null) {
          const initial: State = { version: 1, session: null };
          await this.options.storage.setItem(this.storageKey, JSON.stringify(initial));
          this.state = initial; return initial;
        }
        const s = object(JSON.parse(raw));
        if (!s || s.version !== 1 || (s.session !== null && !valid(s.session))) throw Error('Invalid storage');
        const state: State = { version: 1, session: s.session as Session | null };
        this.state = state; return state;
      } catch { throw new CloudBaseHttpError('STORAGE', 'storage'); }
    })();
    this.loading = pending;
    try { return await pending; } finally { if (this.loading === pending) this.loading = undefined; }
  }
  private save(session: Session | null, generation: number): Promise<void> {
    const pending = this.writes.then(async () => {
      this.current(generation);
      const state: State = { version: 1, session };
      try { await this.options.storage.setItem(this.storageKey, JSON.stringify(state)); }
      catch { throw new CloudBaseHttpError('STORAGE', 'storage'); }
      this.current(generation); this.state = state;
    });
    this.writes = pending.catch(() => {});
    return pending;
  }
  private async request(path: string, body: Record<string, unknown>, phase: 'auth' | 'rpc', token?: string): Promise<unknown> {
    const controller = new AbortController(); let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      return await Promise.race([
        (async () => {
          const response = await this.options.fetch(this.options.baseUrl + path, {
            method: 'POST', signal: controller.signal, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(body),
          });
          let raw: unknown;
          try { raw = await response.json(); }
          catch { if (response.ok) throw new CloudBaseHttpError('INVALID_RESPONSE', phase); }
          if (!response.ok) {
            const code = object(raw)?.code;
            const retry = response.headers?.get('retry-after');
            throw new CloudBaseHttpError(code === 'PERMISSION' || response.status === 403 ? 'PERMISSION'
              : code === 'P0001' ? 'P0001' : response.status === 401 ? 'HTTP401'
              : response.status === 429 ? 'HTTP429' : response.status === 400 ? 'HTTP400'
              : code === 'TIMEOUT' ? 'TIMEOUT' : 'HTTP_ERROR', phase, response.status,
            retry && /^\d+$/.test(retry) ? Number(retry) * 1000 : undefined);
          }
          const error = object(raw)?.error;
          if (error === 'PIN_INVALID' || error === 'PIN_LOCKED') throw new CloudBaseHttpError(error, phase);
          return raw;
        })(),
        new Promise<never>((_resolve, reject) => {
          timer = setTimeout(() => { reject(new CloudBaseHttpError('TIMEOUT', phase)); controller.abort(); }, this.options.timeoutMs ?? 15000);
        }),
      ]);
    } catch (error) {
      if (error instanceof CloudBaseHttpError) throw error;
      const stage = object(error)?.stage;
      throw new CloudBaseHttpError(stage === 'TIMEOUT' ? 'TIMEOUT' : stage === 'ABORT' ? 'CANCELLED' : 'NETWORK', phase);
    } finally { if (timer !== undefined) clearTimeout(timer); }
  }
  private parse(raw: unknown, token?: string): Session {
    const s = object(raw);
    const next = { token: token || s?.token, expiresAt: typeof s?.expiresAt === 'string' ? Date.parse(s.expiresAt) : 0 };
    if (!valid(next) || next.expiresAt <= this.now()) throw new CloudBaseHttpError('INVALID_RESPONSE', 'auth');
    return next;
  }
  subscribe(identity: RealtimeIdentity, changed: () => void): () => void {
    return this.options.realtime?.(identity, changed, () => this.ensureSession()) ?? (() => {});
  }
  async ensureSession(): Promise<Session> {
    const generation = this.generation;
    if (this.authFlight?.generation === generation) return this.authFlight.promise;
    const promise = (async () => {
      const { session } = await this.load(); this.current(generation);
      if (session && (session.expiresAt <= this.now() || session.token === this.rejectedToken)) throw new CloudBaseHttpError('HTTP401', 'auth', 401);
      if (session && session.expiresAt > this.now() + 7 * 86400000) return session;
      const raw = await this.request(session ? '/v1/session/renew' : '/v1/session', {}, 'auth', session?.token);
      this.current(generation);
      const next = this.parse(raw, session?.token); await this.save(next, generation); return next;
    })();
    this.authFlight = { generation, promise };
    try { return await promise; } finally { if (this.authFlight?.promise === promise) this.authFlight = undefined; }
  }
  async recoverSession(): Promise<Session> {
    // Called only by the explicit PIN login flow after an auth rejection.
    const generation = ++this.generation;
    await this.load(); this.current(generation);
    const next = this.parse(await this.request('/v1/session', {}, 'auth'));
    this.current(generation); await this.save(next, generation); return next;
  }
  async rpc(name: string, args: Record<string, unknown>, _options?: { readOnly?: boolean }): Promise<unknown> {
    if (!/^[a-z][a-z_]*$/.test(name)) throw new CloudBaseHttpError('CONFIGURATION', 'config');
    const generation = this.generation;
    const session = await this.ensureSession(); this.current(generation);
    try {
      const result = await this.request(`/v1/rpc/${name}`, args, 'rpc', session.token);
      this.current(generation); return result;
    } catch (error) {
      if (generation === this.generation && error instanceof CloudBaseHttpError && error.code === 'HTTP401') this.rejectedToken = session.token;
      throw error;
    }
  }
  async logout(): Promise<void> {
    const generation = ++this.generation;
    const { session } = await this.load(); this.current(generation);
    if (session) {
      try { await this.request('/v1/session/logout', {}, 'auth', session.token); }
      catch (error) { if (!(error instanceof CloudBaseHttpError && error.code === 'HTTP401')) throw error; }
    }
    await this.save(null, generation);
  }
}
