// HTTP-only CloudBase client for Expo 52 / old-architecture React Native.
// No native storage adapter, hardware ID, background timer or automatic retry.
export type CloudBaseErrorCode = 'CONFIGURATION' | 'NETWORK' | 'TIMEOUT' | 'HTTP401' | 'HTTP403' | 'PERMISSION'
  | 'HTTP429' | 'HTTP400' | 'HTTP_ERROR' | 'P0001' | 'RATE_LIMITED' | 'INVALID_RESPONSE' | 'STORAGE' | 'AUTH_REQUIRED' | 'CANCELLED'
  | 'PIN_INVALID' | 'PIN_LOCKED';
export class CloudBaseHttpError extends Error {
  constructor(readonly code: CloudBaseErrorCode, readonly phase: 'config' | 'storage' | 'auth' | 'rpc', readonly status?: number, readonly retryAfterMs?: number) {
    super(`${phase}: ${code}`); this.name = 'CloudBaseHttpError';
  }
}
interface Storage {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
}
interface Session { accessToken: string; refreshToken: string; subject: string; expiresAt: number }
interface StoredState { version: 1; deviceId: string; session: Session | null }
interface Options {
  envId: string; publishableKey: string; storage: Storage; randomUUID(): string;
  fetch: typeof fetch; now?: () => number; timeoutMs?: number;
  storageNamespace?: string;
}
const object = (value: unknown): Record<string, unknown> | null =>
  typeof value === 'object' && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : null;
const text = (value: unknown): value is string => typeof value === 'string' && value.length > 0;
const subject = (value: unknown): value is string => text(value) && !['anon', 'service_account'].includes(value);
const uuid = (value: unknown): value is string => typeof value === 'string' && /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value);
const validSession = (value: unknown): value is Session => {
  const v = object(value);
  return Boolean(v && text(v.accessToken) && text(v.refreshToken) && subject(v.subject)
    && typeof v.expiresAt === 'number' && Number.isFinite(v.expiresAt) && v.expiresAt > 0);
};

export class CloudBaseHttpClient {
  readonly storageKey: string;
  private readonly baseUrl: string;
  private readonly now: () => number;
  private state?: StoredState;
  private loading?: Promise<StoredState>;
  private generation = 0;
  private authFlight?: { generation: number; promise: Promise<Session> };
  private writes: Promise<void> = Promise.resolve();
  constructor(private readonly options: Options) {
    if (!/^[a-z0-9][a-z0-9-]{5,100}$/.test(options.envId) || !text(options.publishableKey)) {
      throw new CloudBaseHttpError('CONFIGURATION', 'config');
    }
    this.baseUrl = `https://${options.envId}.api.tcloudbasegateway.com`;
    if (options.storageNamespace && !/^[a-z_]{1,40}$/.test(options.storageNamespace)) throw new CloudBaseHttpError('CONFIGURATION', 'config');
    this.storageKey = `@susu_${options.storageNamespace || 'cloudbase_verify'}:v1:${options.envId}:auth`;
    this.now = options.now || Date.now;
  }
  private current(generation: number): void {
    if (generation !== this.generation) throw new CloudBaseHttpError('CANCELLED', 'auth');
  }
  private async load(): Promise<StoredState> {
    if (this.state) return this.state;
    if (this.loading) return this.loading;
    const pending = (async () => {
      try {
        const raw = await this.options.storage.getItem(this.storageKey);
        let next: StoredState;
        if (raw === null) {
          const deviceId = this.options.randomUUID();
          if (!uuid(deviceId)) throw new Error('Invalid random installation ID');
          next = { version: 1, deviceId, session: null };
          // Persist before login. Failed storage must not create fresh users on every attempt.
          await this.options.storage.setItem(this.storageKey, JSON.stringify(next));
        } else {
          const v = object(JSON.parse(raw));
          if (!v || v.version !== 1 || !uuid(v.deviceId) || (v.session !== null && !validSession(v.session))) {
            throw new Error('Invalid stored session');
          }
          next = { version: 1, deviceId: v.deviceId, session: v.session as Session | null };
        }
        this.state = next;
        return next;
      } catch { throw new CloudBaseHttpError('STORAGE', 'storage'); }
    })();
    this.loading = pending;
    try { return await pending; }
    finally { if (this.loading === pending) this.loading = undefined; }
  }
  private save(state: StoredState, generation: number): Promise<void> {
    const pending = this.writes.then(async () => {
      this.current(generation);
      try { await this.options.storage.setItem(this.storageKey, JSON.stringify(state)); }
      catch { throw new CloudBaseHttpError('STORAGE', 'storage'); }
      this.current(generation);
      this.state = state;
    });
    this.writes = pending.catch(() => {}); // Keep the queue usable; the caller still receives the failure.
    return pending;
  }
  private async request(path: string, body: Record<string, unknown>, phase: 'auth' | 'rpc', token?: string): Promise<unknown> {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const state = await this.load();
      const work = async () => {
        const response = await this.options.fetch(`${this.baseUrl}${path}`, {
          method: 'POST', signal: controller.signal,
          headers: { 'Content-Type': 'application/json', 'x-device-id': state.deviceId,
            ...(token ? { Authorization: `Bearer ${token}` } : {}) },
          body: JSON.stringify(body),
        });
        if (!response.ok) {
          const status = response.status;
          // PG permission errors for role=anon use HTTP 401 too. They must never
          // trigger token refresh. Read only the code; discard all server prose.
          let errorCode: unknown;
          try { errorCode = object(await response.json())?.code; } catch { /* Status still classifies non-JSON errors. */ }
          const wait = response.headers?.get('retry-after');
          const retryAfterMs = wait && /^\d+$/.test(wait) ? Number(wait) * 1000
            : wait && Number.isFinite(Date.parse(wait)) ? Math.max(0, Date.parse(wait) - this.now()) : undefined;
          throw new CloudBaseHttpError(errorCode === 'DATABASE_42501' || errorCode === '42501' ? 'PERMISSION'
            : errorCode === 'DATABASE_P0001' || errorCode === 'P0001' ? 'P0001'
            : errorCode === 'DATABASE_54000' || errorCode === '54000' ? 'RATE_LIMITED'
            : errorCode === 'DATABASE_22023' || status === 400 ? 'HTTP400'
            : status === 401 ? 'HTTP401' : status === 403 ? 'HTTP403'
            : status === 429 ? 'HTTP429' : 'HTTP_ERROR', phase, status, retryAfterMs);
        }
        if (response.status === 204) return null;
        try { return await response.json(); }
        catch { throw new CloudBaseHttpError('INVALID_RESPONSE', phase); }
      };
      return await Promise.race([
        work(),
        new Promise<never>((_resolve, reject) => {
          timer = setTimeout(() => {
            reject(new CloudBaseHttpError('TIMEOUT', phase)); controller.abort();
          }, this.options.timeoutMs ?? 15000);
        }),
      ]);
    } catch (error) {
      if (error instanceof CloudBaseHttpError) throw error;
      if (object(error)?.stage === 'TIMEOUT') throw new CloudBaseHttpError('TIMEOUT', phase);
      if (object(error)?.stage === 'ABORT') throw new CloudBaseHttpError('CANCELLED', phase);
      throw new CloudBaseHttpError('NETWORK', phase);
    } finally { if (timer !== undefined) clearTimeout(timer); }
  }
  private parseToken(raw: unknown, previous?: Session): Session {
    const v = object(raw);
    if (!v || !text(v.access_token) || !text(v.refresh_token) || !subject(v.sub)
      || typeof v.expires_in !== 'number' || !Number.isFinite(v.expires_in) || v.expires_in <= 0
      || (previous && v.sub !== previous.subject)) throw new CloudBaseHttpError('INVALID_RESPONSE', 'auth');
    return { accessToken: v.access_token, refreshToken: v.refresh_token, subject: v.sub,
      expiresAt: this.now() + v.expires_in * 1000 };
  }
  async ensureSession(forceRefresh = false, rejectedToken?: string): Promise<Session> {
    const generation = this.generation;
    if (this.authFlight?.generation === generation) return this.authFlight.promise;
    const pending = (async () => {
      const state = await this.load(); this.current(generation);
      const previous = state.session;
      // Another request may already have rotated a rejected token.
      if (previous && (rejectedToken && previous.accessToken !== rejectedToken
        || !forceRefresh && previous.expiresAt > this.now() + 60000)) return previous;
      const raw = previous
        ? await this.request('/auth/v1/token', { grant_type: 'refresh_token', refresh_token: previous.refreshToken }, 'auth')
        : await this.request('/auth/v1/signin/anonymously', {}, 'auth');
      this.current(generation);
      const session = this.parseToken(raw, previous || undefined);
      await this.save({ ...state, session }, generation);
      return session;
    })();
    this.authFlight = { generation, promise: pending };
    try { return await pending; }
    finally { if (this.authFlight?.promise === pending) this.authFlight = undefined; }
  }
  async rpc(name: string, args: Record<string, unknown>, options: { readOnly?: boolean } = {}): Promise<unknown> {
    if (!/^[a-z][a-z0-9_]*$/.test(name)) throw new CloudBaseHttpError('CONFIGURATION', 'config');
    const generation = this.generation;
    const session = await this.ensureSession(); this.current(generation);
    let raw: unknown;
    try { raw = await this.request(`/v1/rdb/rest/rpc/${name}`, args, 'rpc', session.accessToken); }
    catch (error) {
      this.current(generation);
      // Only explicit reads can replay once. Writes may have committed before a timeout.
      if (!(error instanceof CloudBaseHttpError) || error.code !== 'HTTP401' || !options.readOnly) throw error;
      const refreshed = await this.ensureSession(true, session.accessToken); this.current(generation);
      raw = await this.request(`/v1/rdb/rest/rpc/${name}`, args, 'rpc', refreshed.accessToken);
    }
    this.current(generation);
    const failure = object(raw)?.error;
    if (failure !== undefined) throw new CloudBaseHttpError(failure === 'PIN_INVALID' ? 'PIN_INVALID'
      : failure === 'PIN_LOCKED' ? 'PIN_LOCKED' : 'INVALID_RESPONSE', 'rpc');
    return raw;
  }
  // Explicit login/logout recovery only. Reuse the persisted random installation
  // ID and require the same subject; never silently replace an identity on a read.
  async recoverSession(): Promise<Session> {
    const generation = this.generation;
    if (this.authFlight?.generation === generation) return this.authFlight.promise;
    const pending = (async () => {
      const state = await this.load(); this.current(generation);
      if (!state.session) throw new CloudBaseHttpError('AUTH_REQUIRED', 'auth');
      const raw = await this.request('/auth/v1/signin/anonymously', {}, 'auth');
      this.current(generation);
      const session = this.parseToken(raw, state.session);
      await this.save({ ...state, session }, generation); return session;
    })();
    this.authFlight = { generation, promise: pending };
    try { return await pending; }
    finally { if (this.authFlight?.promise === pending) this.authFlight = undefined; }
  }
  async logout(): Promise<void> {
    const generation = ++this.generation;
    const state = await this.load(); this.current(generation);
    // Device ID stays stable: CloudBase anonymous login reuses this installation's identity.
    await this.save({ ...state, session: null }, generation);
  }
}
