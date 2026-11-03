export const DIAGNOSTIC_CATEGORIES = ['startup', 'auth', 'sync', 'task', 'poll', 'notification', 'update', 'storage', 'runtime', 'export', 'upload'] as const;
export const DIAGNOSTIC_CODES = ['UNKNOWN', 'NETWORK', 'TIMEOUT', 'PERMISSION', 'AUTH_REQUIRED', 'RATE_LIMITED', 'INVALID_RESPONSE', 'STORAGE', 'TYPE_ERROR', 'REFERENCE_ERROR', 'RANGE_ERROR', 'SYNTAX_ERROR', 'ABORTED', 'P0001', '42501', '23505', '23503', '40001', '40P01', 'PGRST202', 'PGRST205', 'PGRST301', 'HTTP400', 'HTTP401', 'HTTP403', 'HTTP404', 'HTTP408', 'HTTP409', 'HTTP429', 'HTTP500', 'HTTP502', 'HTTP503', 'HTTP504'] as const;
export const DIAGNOSTIC_FILES = ['App.tsx', 'index.js', 'index.bundle', 'index.android.bundle', 'DormContext.tsx', 'sessionLifecycle.ts', 'supabaseDataProvider.ts', 'supabaseClient.ts', 'cloudbaseHttpCore.ts', 'cloudbaseDataProvider.ts', 'cloudbaseClient.ts', 'cvmHttpCore.ts', 'cvmClient.ts', 'businessClient.ts', 'mockDataProviderCore.ts', 'notification.ts', 'appUpdates.ts', 'diagnostics.ts', 'diagnosticsCore.ts', 'DiagnosticsControl.tsx', 'HeaderBar.tsx', 'HomeScreen.tsx', 'ManageScreen.tsx', 'LogsScreen.tsx', 'JoinDormScreen.tsx', 'PollModal.tsx', 'FeedbackProvider.tsx', 'push.ts', 'pushRuntime.ts', 'NotificationsControl.tsx','NotificationCenter.tsx','NotificationContext.tsx','messageCore.ts','pushCore.ts', 'notificationClient.ts'] as const;
export type DiagnosticCategory = typeof DIAGNOSTIC_CATEGORIES[number];
export type DiagnosticCode = typeof DIAGNOSTIC_CODES[number];
export type DiagnosticPlatform = 'android' | 'ios' | 'web';
export interface DiagnosticRuntime { appVersion: string; buildVersion: string | null; platform: DiagnosticPlatform; osVersion: string; }
export interface DiagnosticFrame { file: typeof DIAGNOSTIC_FILES[number]; line: number; column: number; }
export interface DiagnosticEntry {
  id: string; at: string; level: 'error' | 'warn'; category: DiagnosticCategory; code: DiagnosticCode;
  appVersion: string; buildVersion: string | null; fatal: boolean; frames: DiagnosticFrame[];
}
export interface DiagnosticReport extends DiagnosticRuntime { schemaVersion: 1; generatedAt: string; entries: DiagnosticEntry[]; }
export interface DiagnosticSnapshot { scope: string; report: DiagnosticReport; storageAvailable: boolean; }
export interface DiagnosticStorage { getItem(key: string): Promise<string | null>; setItem(key: string, value: string): Promise<void>; }
export type DiagnosticRecorder = (category: DiagnosticCategory, error?: unknown, options?: { code?: string; fatal?: boolean; level?: 'error' | 'warn' }) => Promise<boolean>;
export interface DiagnosticErrorUtils {
  getGlobalHandler(): ((error: unknown, fatal?: boolean) => void) | undefined;
  setGlobalHandler(handler: (error: unknown, fatal?: boolean) => void): void;
}
export interface DiagnosticErrorEvents {
  addEventListener(type: 'error' | 'unhandledrejection', handler: (event: { error?: unknown; reason?: unknown }) => void): void;
  removeEventListener(type: 'error' | 'unhandledrejection', handler: (event: { error?: unknown; reason?: unknown }) => void): void;
}
const MAX_ENTRIES = 100;
const RETENTION_MS = 14 * 24 * 60 * 60 * 1000;
const STORAGE_PREFIX = '@susu_diagnostics_v1:';
const categorySet = new Set<string>(DIAGNOSTIC_CATEGORIES);
const codeSet = new Set<string>(DIAGNOSTIC_CODES);
const fileSet = new Set<string>(DIAGNOSTIC_FILES);
let sequence = 0;
const makeId = () => `${(++sequence).toString(16).padStart(8, '0')}${Array.from({ length: 24 }, () => Math.floor(Math.random() * 16).toString(16)).join('')}`;
const readField = (value: unknown, key: string): unknown => {
  try { return value !== null && typeof value === 'object' ? (value as Record<string, unknown>)[key] : undefined; } catch { return undefined; }
};
const version = (value: unknown) => typeof value === 'string' && /^\d{1,6}\.\d{1,6}\.\d{1,6}$/.test(value) ? value : '0.0.0';
const build = (value: unknown) => typeof value === 'string' && /^\d{1,16}$/.test(value) ? value : null;
export function safeDiagnosticRuntime(value: Partial<DiagnosticRuntime>): DiagnosticRuntime {
  return {
    appVersion: version(value.appVersion), buildVersion: build(value.buildVersion),
    platform: value.platform === 'android' || value.platform === 'ios' ? value.platform : 'web',
    osVersion: typeof value.osVersion === 'string' && /^\d+(?:\.\d+){0,3}$/.test(value.osVersion) && value.osVersion.length <= 24 ? value.osVersion : 'unknown',
  };
}

export function diagnosticCode(error: unknown, explicit?: string): DiagnosticCode {
  if (explicit && codeSet.has(explicit)) return explicit as DiagnosticCode;
  const code = readField(error, 'code');
  if (typeof code === 'string' && codeSet.has(code)) return code as DiagnosticCode;
  const status = readField(error, 'status');
  const statusCode = typeof status === 'number' ? `HTTP${status}` : '';
  if (codeSet.has(statusCode)) return statusCode as DiagnosticCode;
  // Auth also uses this error for HTTP 5xx. Only status 0 means no usable
  // response; it cannot distinguish DNS, TLS, routing or an aborted fetch.
  if (readField(error, 'name') === 'AuthRetryableFetchError' && status === 0) return 'NETWORK';
  switch (readField(error, 'name')) {
    case 'TypeError': return 'TYPE_ERROR';
    case 'ReferenceError': return 'REFERENCE_ERROR';
    case 'RangeError': return 'RANGE_ERROR';
    case 'SyntaxError': return 'SYNTAX_ERROR';
    case 'AbortError': return 'ABORTED';
    default: return 'UNKNOWN';
  }
}

// Keep source coordinates only. Messages, function names, directories and URL queries never enter a report.
export function diagnosticFrames(error: unknown): DiagnosticFrame[] {
  const stack = readField(error, 'stack');
  if (typeof stack !== 'string') return [];
  const frames: DiagnosticFrame[] = [];
  for (const line of stack.slice(0, 24000).split('\n').slice(0, 80)) {
    if (!/^\s*at\s/.test(line) && !/^[^\s:]+@/.test(line)) continue;
    const match = /(?:^|[(@\s])([^()\s]+):(\d{1,8}):(\d{1,8})\)?\s*$/.exec(line);
    if (!match) continue;
    const file = match[1].slice(match[1].lastIndexOf('@') + 1).split(/[?#]/)[0].split(/[\\/]/).pop() || '';
    const row = Number(match[2]); const column = Number(match[3]);
    if (!fileSet.has(file) || row < 1 || column < 1) continue;
    frames.push({ file: file as DiagnosticFrame['file'], line: row, column });
    if (frames.length === 8) break;
  }
  return frames;
}

export function installDiagnosticHandlers(utils: DiagnosticErrorUtils | undefined, browser: DiagnosticErrorEvents | undefined, record: (error: unknown, fatal: boolean) => void): () => void {
  const previous = utils?.getGlobalHandler();
  const capture = (error: unknown, fatal = false) => { try { record(error, fatal); } catch { /* Reporting cannot replace application error handling. */ } };
  const handler = (error: unknown, fatal?: boolean) => { capture(error, fatal === true); previous?.(error, fatal); };
  if (utils && previous) utils.setGlobalHandler(handler);
  const onError = (event: { error?: unknown }) => capture(readField(event, 'error'));
  const onRejection = (event: { reason?: unknown }) => capture(readField(event, 'reason'));
  browser?.addEventListener('error', onError);
  browser?.addEventListener('unhandledrejection', onRejection);
  let cleaned = false;
  return () => {
    if (cleaned) return; cleaned = true;
    if (utils?.getGlobalHandler() === handler && previous) utils.setGlobalHandler(previous);
    browser?.removeEventListener('error', onError);
    browser?.removeEventListener('unhandledrejection', onRejection);
  };
}

function storedEntry(value: unknown): DiagnosticEntry {
  const id = readField(value, 'id'); const at = readField(value, 'at'); const level = readField(value, 'level');
  const category = readField(value, 'category'); const code = readField(value, 'code'); const fatal = readField(value, 'fatal');
  const appVersion = readField(value, 'appVersion'); const buildVersion = readField(value, 'buildVersion'); const rawFrames = readField(value, 'frames');
  if (typeof id !== 'string' || !/^[a-f0-9]{16,64}$/.test(id) || typeof at !== 'string' || !Number.isFinite(Date.parse(at))
    || new Date(at).toISOString() !== at || (level !== 'error' && level !== 'warn') || typeof category !== 'string' || !categorySet.has(category)
    || typeof code !== 'string' || !codeSet.has(code) || typeof fatal !== 'boolean' || appVersion !== version(appVersion)
    || buildVersion !== build(buildVersion) || !Array.isArray(rawFrames) || rawFrames.length > 8) throw new Error('Diagnostic storage unavailable');
  const frames = rawFrames.map(frame => {
    const file = readField(frame, 'file'); const line = readField(frame, 'line'); const column = readField(frame, 'column');
    if (typeof file !== 'string' || !fileSet.has(file) || typeof line !== 'number' || !Number.isInteger(line) || line < 1 || line > 99999999
      || typeof column !== 'number' || !Number.isInteger(column) || column < 1 || column > 99999999) throw new Error('Diagnostic storage unavailable');
    return { file: file as DiagnosticFrame['file'], line, column };
  });
  return { id, at, level, category: category as DiagnosticCategory, code: code as DiagnosticCode, fatal, appVersion: appVersion as string, buildVersion: buildVersion as string | null, frames };
}

export class DiagnosticJournal {
  private scope = 'device';
  private queue: Promise<unknown> = Promise.resolve();
  private pending = new Map<string, DiagnosticEntry[]>();
  private failedScopes = new Set<string>();
  private readonly runtime: DiagnosticRuntime;
  constructor(private storage: DiagnosticStorage, runtime: Partial<DiagnosticRuntime>, private clock = () => Date.now(), private id = makeId) {
    this.runtime = safeDiagnosticRuntime(runtime);
  }
  setScope(scope: string): void {
    if (!/^[A-Za-z0-9:_-]{1,200}$/.test(scope)) throw new Error('Invalid diagnostic scope');
    this.scope = scope;
  }
  isCurrent(snapshot: DiagnosticSnapshot): boolean { return snapshot.scope === this.scope; }
  bindRecorder(): DiagnosticRecorder {
    const scope = this.scope;
    return (category, error, options = {}) => this.recordForScope(scope, category, error, options);
  }
  private serialize<T>(work: () => Promise<T>): Promise<T> {
    const task = this.queue.then(work, work); this.queue = task.catch(() => undefined); return task;
  }
  private bounded(entries: DiagnosticEntry[]): DiagnosticEntry[] {
    const now = this.clock();
    return [...new Map(entries.filter(e => Date.parse(e.at) >= now - RETENTION_MS && Date.parse(e.at) <= now + 300000).map(e => [e.id, e])).values()]
      .sort((a, b) => a.at.localeCompare(b.at) || a.id.localeCompare(b.id)).slice(-MAX_ENTRIES);
  }
  private async read(scope: string): Promise<DiagnosticEntry[]> {
    const raw = await this.storage.getItem(STORAGE_PREFIX + scope);
    if (!raw) return [];
    if (raw.length > 250000) throw new Error('Diagnostic storage unavailable');
    const data = JSON.parse(raw);
    if (data?.schemaVersion !== 1 || !Array.isArray(data.entries) || data.entries.length > MAX_ENTRIES) throw new Error('Diagnostic storage unavailable');
    return this.bounded(data.entries.map(storedEntry));
  }
  record(category: DiagnosticCategory, error?: unknown, options: { code?: string; fatal?: boolean; level?: 'error' | 'warn' } = {}): Promise<boolean> {
    return this.recordForScope(this.scope, category, error, options);
  }
  private recordForScope(scope: string, category: DiagnosticCategory, error: unknown, options: { code?: string; fatal?: boolean; level?: 'error' | 'warn' }): Promise<boolean> {
    const entry: DiagnosticEntry = {
      id: this.id(), at: new Date(this.clock()).toISOString(), level: options.level === 'warn' ? 'warn' : 'error',
      category: categorySet.has(category) ? category : 'runtime', code: diagnosticCode(error, options.code),
      appVersion: this.runtime.appVersion, buildVersion: this.runtime.buildVersion, fatal: options.fatal === true, frames: diagnosticFrames(error),
    };
    // RAM fallback also covers AsyncStorage failures without overwriting unreadable data.
    if (!this.pending.has(scope) && this.pending.size >= 8) {
      const oldest = this.pending.keys().next().value!;
      this.pending.delete(oldest); this.failedScopes.delete(oldest);
    }
    this.pending.set(scope, this.bounded([...(this.pending.get(scope) || []), entry]));
    return this.serialize(async () => {
      try {
        const entries = this.bounded([...(await this.read(scope)), ...(this.pending.get(scope) || []), entry]);
        await this.storage.setItem(STORAGE_PREFIX + scope, JSON.stringify({ schemaVersion: 1, entries }));
        const savedIds = new Set(entries.map(e => e.id));
        this.pending.set(scope, (this.pending.get(scope) || []).filter(e => !savedIds.has(e.id)));
        this.failedScopes.delete(scope);
        return true;
      } catch { this.failedScopes.add(scope); return false; }
    });
  }
  snapshot(): Promise<DiagnosticSnapshot> {
    const scope = this.scope;
    return this.serialize(async () => {
      let entries: DiagnosticEntry[] = []; let storageAvailable = !this.failedScopes.has(scope);
      try { entries = await this.read(scope); } catch { storageAvailable = false; }
      return { scope, storageAvailable, report: {
        schemaVersion: 1, ...this.runtime, generatedAt: new Date(this.clock()).toISOString(),
        entries: this.bounded([...entries, ...(this.pending.get(scope) || [])]).map(storedEntry),
      } };
    });
  }
}

export function diagnosticReportText(report: DiagnosticReport): string {
  // A second whitelist projection prevents accidental internal snapshot fields from being exported.
  const runtime = safeDiagnosticRuntime(report);
  const safe: DiagnosticReport = { schemaVersion: 1, ...runtime, generatedAt: new Date(report.generatedAt).toISOString(), entries: report.entries.slice(-MAX_ENTRIES).map(storedEntry) };
  return JSON.stringify(safe, null, 2);
}
