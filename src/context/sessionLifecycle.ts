import type { DormGroup, Member, Task, CleaningLog } from '../types';

export type SessionIdentity = { dorm: DormGroup; member: Member };
type Details = { dorm: DormGroup; members: Member[]; tasks: Task[]; logs: CleaningLog[] };

export interface SessionLifecycle {
  load(identity: SessionIdentity): Promise<Details>;
  apply(details: Details, identity: SessionIdentity): void;
  restore(identity: SessionIdentity): Promise<SessionIdentity | null>;
  clear(): void;
  persist(identity: SessionIdentity): Promise<void>;
  clearPersisted(): Promise<void>;
  persistenceFailed(): void;
}

async function recoverPrevious(session: SessionLifecycle, previous: SessionIdentity | null): Promise<SessionIdentity | null> {
  try {
    const restored = previous && await session.restore(previous);
    if (restored) {
      session.apply(await session.load(restored), restored);
      return restored;
    }
  } catch {
    // 无法验证 provider 的真实身份时，界面必须退出，不能继续使用旧 actor。
  }
  session.clear();
  return null;
}

export async function activateIdentity(
  session: SessionLifecycle, identity: SessionIdentity, previous: SessionIdentity | null,
): Promise<void> {
  try {
    session.apply(await session.load(identity), identity);
  } catch (error) {
    await recoverPrevious(session, previous);
    throw error;
  }
  try {
    await session.persist(identity);
  } catch {
    // 写入失败仍保留已生效的新身份，并尽量移除可能指向旧身份的缓存。
    try { await session.clearPersisted(); } catch { /* 保留当前可操作身份并告知用户。 */ }
    session.persistenceFailed();
  }
}

export async function logoutIdentity(
  session: SessionLifecycle, previous: SessionIdentity | null, signOut: () => Promise<void>,
): Promise<void> {
  // 清除缓存失败时，provider 与界面均保持原身份。
  await session.clearPersisted();
  try {
    await signOut();
  } catch (error) {
    const restored = await recoverPrevious(session, previous);
    if (restored) {
      try { await session.persist(restored); } catch { session.persistenceFailed(); }
    }
    throw error;
  }
  session.clear();
}
