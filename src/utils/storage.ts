import AsyncStorage from '@react-native-async-storage/async-storage';
import { APP_CONFIG } from '../config';

export interface SavedSession {
  dormId: string;
  memberId: string;
  mode: 'mock' | 'cloud';
}

export const StorageService = {
  async saveSession(session: SavedSession): Promise<void> {
    await AsyncStorage.setItem(APP_CONFIG.STORAGE_KEYS.AUTH_SESSION, JSON.stringify(session));
  },
  async getSession(): Promise<SavedSession | null> {
    const data = await AsyncStorage.getItem(APP_CONFIG.STORAGE_KEYS.AUTH_SESSION);
    if (!data) return null;
    try {
      const session = JSON.parse(data);
      if (typeof session.dormId !== 'string' || typeof session.memberId !== 'string') return null;
      // 旧版本只有本机身份记录，不能拿它恢复云端身份。
      return { dormId: session.dormId, memberId: session.memberId, mode: session.mode || 'mock' };
    } catch { return null; }
  },
  async clearSession(): Promise<void> {
    await AsyncStorage.removeItem(APP_CONFIG.STORAGE_KEYS.AUTH_SESSION);
  },
};
