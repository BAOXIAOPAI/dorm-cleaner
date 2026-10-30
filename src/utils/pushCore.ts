export type PushEvent = { type: 'received' | 'opened'; notificationId: string; dormId: string; taskId?: string; pollId?: string };
export type PushIdentity = { dormId: string; memberId: string };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isPushUuid = (value: unknown): value is string => typeof value === 'string' && UUID.test(value);
export const validRegistrationId = (value: unknown): value is string => typeof value === 'string' && /^[A-Za-z0-9_-]{8,256}$/.test(value);

// SDK extras can be an object or JSON string. Never expose raw notification text or trust it as a command.
export function parsePushEvent(value: unknown): PushEvent | null {
  if (!value || typeof value !== 'object') return null;
  const record = value as Record<string, unknown>;
  const type = record.notificationEventType === 'notificationOpened' ? 'opened' : record.notificationEventType === 'notificationArrived' ? 'received' : null;
  if (!type) return null;
  let extras = record.extras;
  if (typeof extras === 'string') {
    if (extras.length > 4096) return null;
    try { extras = JSON.parse(extras); } catch { return null; }
  }
  if (!extras || typeof extras !== 'object' || Array.isArray(extras)) return null;
  const e = extras as Record<string, unknown>;
  if (!isPushUuid(e.notification_id) || !isPushUuid(e.dorm_id)) return null;
  return { type, notificationId: e.notification_id, dormId: e.dorm_id,
    ...(isPushUuid(e.task_id) ? { taskId: e.task_id } : {}), ...(isPushUuid(e.poll_id) ? { pollId: e.poll_id } : {}) };
}

// Serialize registration/unregistration, and discard queued work from an identity that has changed.
export class PushBindingQueue {
  private generation = 0;
  private identity: PushIdentity | null = null;
  private tail: Promise<unknown> = Promise.resolve();
  activate(identity: PushIdentity | null): number {
    this.identity = identity; return ++this.generation;
  }
  current(generation: number): boolean { return generation === this.generation && this.identity !== null; }
  active(): PushIdentity | null { return this.identity; }
  enqueue<T>(generation: number, operation: () => Promise<T>): Promise<T | null> {
    const result = this.tail.then(() => this.current(generation) ? operation() : null);
    this.tail = result.catch(() => undefined); return result;
  }
  cleanup(operation: () => Promise<void>): Promise<void> {
    const result = this.tail.then(operation);
    this.tail = result.catch(() => undefined); return result;
  }
}
