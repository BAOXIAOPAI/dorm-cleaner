import AsyncStorage from '@react-native-async-storage/async-storage';
import { APP_CONFIG } from '../config';

export interface SavedSession {
  dormId: string;
  memberId: string;
  mode: 'mock' | 'cloud';
}
const sessionKey = () => APP_CONFIG.CVM_TEST ? '@susu_cvm_test:v1:https://192.0.2.10:member' : APP_CONFIG.CLOUDBASE_BUSINESS
  ? `@susu_cloudbase_business:v1:${APP_CONFIG.CLOUDBASE_ENV_ID}:member` : APP_CONFIG.STORAGE_KEYS.AUTH_SESSION;

export const StorageService = {
  async saveSession(session: SavedSession): Promise<void> {
    await AsyncStorage.setItem(sessionKey(), JSON.stringify(session));
  },
  async getSession(): Promise<SavedSession | null> {
    const data = await AsyncStorage.getItem(sessionKey());
    if (!data) return null;
    try {
      const session = JSON.parse(data);
      if (typeof session.dormId !== 'string' || typeof session.memberId !== 'string') return null;
      // 旧版本只有本机身份记录，不能拿它恢复云端身份。
      return { dormId: session.dormId, memberId: session.memberId, mode: session.mode || 'mock' };
    } catch { return null; }
  },
  async clearSession(): Promise<void> {
    await AsyncStorage.removeItem(sessionKey());
  },
};
