// ==============================================================================
// 宿舍清洁管理系统 (DormCleaner) - 本地存储工具 (AsyncStorage 包装)
// ==============================================================================

import AsyncStorage from '@react-native-async-storage/async-storage';
import { APP_CONFIG } from '../config';
import { Member, DormGroup } from '../types';

export interface SavedSession {
  dormId: string;
  memberId: string;
  dormCode: string;
  memberName: string;
}

export const StorageService = {
  async saveSession(session: SavedSession): Promise<void> {
    try {
      await AsyncStorage.setItem(APP_CONFIG.STORAGE_KEYS.AUTH_SESSION, JSON.stringify(session));
    } catch (err) {
      console.error('保存登录态失败:', err);
    }
  },

  async getSession(): Promise<SavedSession | null> {
    try {
      const data = await AsyncStorage.getItem(APP_CONFIG.STORAGE_KEYS.AUTH_SESSION);
      if (data) {
        return JSON.parse(data) as SavedSession;
      }
      return null;
    } catch {
      return null;
    }
  },

  async clearSession(): Promise<void> {
    try {
      await AsyncStorage.removeItem(APP_CONFIG.STORAGE_KEYS.AUTH_SESSION);
    } catch (err) {
      console.error('清除登录态失败:', err);
    }
  },
};
