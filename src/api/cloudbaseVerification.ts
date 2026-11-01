import { CloudBaseHttpClient, CloudBaseHttpError } from './cloudbaseHttpCore';

export type VerificationNetwork = 'mobile' | 'campus' | 'other';
export interface VerificationStep { name: string; passed: boolean; durationMs: number; code?: string }
export interface VerificationReport {
  version: 1; at: string; network: VerificationNetwork; platform: string;
  phase: 'synthetic-only'; passed: boolean; restoredPreviousProbe: boolean | null;
  steps: VerificationStep[];
}
interface Storage { getItem(key: string): Promise<string | null>; setItem(key: string, value: string): Promise<void> }
const probeId = (raw: unknown): string => {
  const v = raw as { probeId?: unknown; phase?: unknown; role?: unknown } | null;
  if (!v || typeof v.probeId !== 'string' || !/^[0-9a-f-]{36}$/i.test(v.probeId)
    || v.phase !== 'synthetic-only' || v.role !== 'anon') throw new CloudBaseHttpError('INVALID_RESPONSE', 'rpc');
  return v.probeId;
};
const syntheticPin = '649273';

export async function runCloudBaseVerification(options: {
  client: CloudBaseHttpClient; storage: Storage; network: VerificationNetwork; platform: string;
  onStep?(step: VerificationStep): void; shouldContinue?(): boolean;
}): Promise<VerificationReport> {
  const { client, storage } = options;
  const baselineKey = `${client.storageKey}:probe`;
  const report: VerificationReport = { version: 1, at: new Date().toISOString(), network: options.network,
    platform: options.platform, phase: 'synthetic-only', passed: false, restoredPreviousProbe: null, steps: [] };
  async function step(name: string, work: () => Promise<void>) {
    const start = Date.now();
    let result: VerificationStep;
    try {
      if (options.shouldContinue?.() === false) throw new CloudBaseHttpError('CANCELLED', 'auth');
      await work(); result = { name, passed: true, durationMs: Date.now() - start };
    } catch (error) {
      result = { name, passed: false, durationMs: Date.now() - start,
        code: error instanceof CloudBaseHttpError ? error.code : 'STORAGE' };
    }
    report.steps.push(result); options.onStep?.(result);
    if (!result.passed) throw new Error('Verification stopped');
  }
  let id = '';
  try {
    await step('建立或恢复云端会话', async () => { await client.ensureSession(); });
    await step('验证匿名身份契约', async () => {
      const raw = await client.rpc('susu_migration_session_info', {}, { readOnly: true });
      const info = raw as Record<string, unknown> | null;
      if (!info || info.hasSubject !== true || info.publicSubject !== false || info.role !== 'anon'
        || info.anonymous !== true || info.environmentMatches !== true || info.expPresent !== true) {
        throw new CloudBaseHttpError('INVALID_RESPONSE', 'rpc');
      }
    });
    await step('校验合成 PIN 与事务 RPC', async () => {
      id = probeId(await client.rpc('susu_migration_probe', { p_action: 'open', p_pin: syntheticPin }));
    });
    await step('读取隔离记录与重启恢复', async () => {
      const previous = await storage.getItem(baselineKey);
      if (previous !== null && !/^[0-9a-f-]{36}$/i.test(previous)) throw new CloudBaseHttpError('STORAGE', 'storage');
      report.restoredPreviousProbe = previous === null ? null : previous === id;
      if (previous !== null && previous !== id) throw new CloudBaseHttpError('AUTH_REQUIRED', 'auth');
      const readId = probeId(await client.rpc('susu_migration_probe', { p_action: 'read', p_probe_id: id }, { readOnly: true }));
      if (readId !== id) throw new CloudBaseHttpError('INVALID_RESPONSE', 'rpc');
      await storage.setItem(baselineKey, id);
    });
    await step('主动续期并确认身份不变', async () => {
      await client.ensureSession(true);
      if (options.shouldContinue?.() === false) throw new CloudBaseHttpError('CANCELLED', 'auth');
      const next = probeId(await client.rpc('susu_migration_probe', { p_action: 'read', p_probe_id: id }, { readOnly: true }));
      if (next !== id) throw new CloudBaseHttpError('AUTH_REQUIRED', 'auth');
    });
    report.passed = true;
  } catch { /* The failed step carries only a whitelisted code; retain prior storage. */ }
  return report;
}
