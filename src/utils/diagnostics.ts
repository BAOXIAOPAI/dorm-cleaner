import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';
import { APP_CONFIG } from '../config';
import { appRuntime } from './appRuntime';
import { getSupabaseClient } from '../api/supabaseClient';
import { DiagnosticCategory, DiagnosticErrorEvents, DiagnosticErrorUtils, DiagnosticJournal, DiagnosticSnapshot, diagnosticReportText, installDiagnosticHandlers } from './diagnosticsCore';

const journal = new DiagnosticJournal(AsyncStorage, appRuntime);

export function setDiagnosticIdentity(identity: { mode: 'mock' | 'cloud'; dormId: string; memberId: string } | null): void {
  journal.setScope(identity ? `${identity.mode}:${APP_CONFIG.CVM_TEST ? 'cvm-test:' : APP_CONFIG.CLOUDBASE_BUSINESS ? `cloudbase:${APP_CONFIG.CLOUDBASE_ENV_ID}:` : ''}${identity.dormId}:${identity.memberId}` : 'device');
}
export function recordDiagnostic(category: DiagnosticCategory, error?: unknown, options?: { code?: string; fatal?: boolean; level?: 'error' | 'warn' }): Promise<boolean> {
  return journal.record(category, error, options);
}
export const getDiagnosticSnapshot = () => journal.snapshot();
export const isDiagnosticSnapshotCurrent = (snapshot: DiagnosticSnapshot) => journal.isCurrent(snapshot);
export const bindDiagnosticRecorder = () => journal.bindRecorder();
export { diagnosticReportText } from './diagnosticsCore';
export type { DiagnosticSnapshot } from './diagnosticsCore';

class DiagnosticUploadError extends Error {
  constructor(readonly code: 'AUTH_REQUIRED' | 'INVALID_RESPONSE' | 'RATE_LIMITED' | 'NETWORK' | 'TIMEOUT') {
    super(code); this.name = 'DiagnosticUploadError';
  }
}

export async function uploadDiagnosticSnapshot(snapshot: DiagnosticSnapshot): Promise<string> {
  if (!journal.isCurrent(snapshot) || !snapshot.scope.startsWith('cloud:')) throw new DiagnosticUploadError('AUTH_REQUIRED');
  if ((APP_CONFIG.CLOUDBASE_BUSINESS || APP_CONFIG.CVM_TEST)) {
    const { getBusinessProvider } = await import('../api/businessClient');
    if (!journal.isCurrent(snapshot)) throw new DiagnosticUploadError('AUTH_REQUIRED');
    const memberId = snapshot.scope.split(':').at(-1);
    const result = await getBusinessProvider().callAuxiliary('submit_diagnostic_report', {
      p_report: JSON.parse(diagnosticReportText(snapshot.report)), p_member_id: memberId,
    });
    const id = result && typeof result === 'object' ? (result as { reportId?: unknown }).reportId : null;
    if (typeof id !== 'string' || !/^[a-f0-9-]{36}$/i.test(id)) throw new DiagnosticUploadError('INVALID_RESPONSE');
    return id;
  }
  const client = getSupabaseClient();
  if (!client) throw new DiagnosticUploadError('AUTH_REQUIRED');
  const { data, error } = await client.auth.getSession();
  if (error || !data.session || !journal.isCurrent(snapshot)) throw new DiagnosticUploadError('AUTH_REQUIRED');
  const safeReport = JSON.parse(diagnosticReportText(snapshot.report));
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15000);
  try {
    // Use the captured session for this one request so an identity change cannot
    // silently reattribute an already prepared report to a different Auth user.
    const response = await fetch(`${APP_CONFIG.SUPABASE_URL}/rest/v1/rpc/submit_diagnostic_report`, {
      method: 'POST', signal: controller.signal,
      headers: { 'Content-Type': 'application/json', apikey: APP_CONFIG.SUPABASE_ANON_KEY, Authorization: `Bearer ${data.session.access_token}` },
      body: JSON.stringify({ p_report: safeReport }),
    });
    if (response.status === 401 || response.status === 403) throw new DiagnosticUploadError('AUTH_REQUIRED');
    if (response.status === 429) throw new DiagnosticUploadError('RATE_LIMITED');
    if (!response.ok) throw new DiagnosticUploadError('NETWORK');
    const result: unknown = await response.json();
    const reportId = result && typeof result === 'object' ? (result as { reportId?: unknown }).reportId : null;
    if (typeof reportId !== 'string' || !/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(reportId)) throw new DiagnosticUploadError('INVALID_RESPONSE');
    return reportId;
  } catch (error) {
    if (controller.signal.aborted) throw new DiagnosticUploadError('TIMEOUT');
    if (error instanceof DiagnosticUploadError) throw error;
    throw new DiagnosticUploadError('NETWORK');
  } finally { clearTimeout(timer); }
}

let captureInstalled = false;
export function installGlobalDiagnosticCapture(): () => void {
  if (captureInstalled) return () => undefined;
  captureInstalled = true;
  const global = globalThis as typeof globalThis & { ErrorUtils?: DiagnosticErrorUtils; window?: DiagnosticErrorEvents };
  const restore = installDiagnosticHandlers(global.ErrorUtils, Platform.OS === 'web' ? global.window : undefined,
    (error, fatal) => { void recordDiagnostic('runtime', error, { fatal }); });
  let cleaned = false;
  return () => {
    if (cleaned) return; cleaned = true;
    captureInstalled = false;
    restore();
  };
}
