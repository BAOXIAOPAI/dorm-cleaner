// ==============================================================================
// 宿舍清洁管理系统 (DormCleaner) - Supabase 客户端配置
// ==============================================================================

import 'react-native-url-polyfill/auto';
import { createClient, SupabaseClient } from '@supabase/supabase-js';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { AppState, Platform } from 'react-native';
import { APP_CONFIG } from '../config';

let supabaseInstance: SupabaseClient | null = null;

export const isSupabaseConfigured = (): boolean => {
  return (
    Boolean(APP_CONFIG.SUPABASE_URL) &&
    APP_CONFIG.SUPABASE_URL.startsWith('http') &&
    Boolean(APP_CONFIG.SUPABASE_ANON_KEY) &&
    APP_CONFIG.SUPABASE_ANON_KEY.length > 20
  );
};

export const getSupabaseClient = (): SupabaseClient | null => {
  if (!isSupabaseConfigured()) {
    return null;
  }

  if (!supabaseInstance) {
    supabaseInstance = createClient(APP_CONFIG.SUPABASE_URL, APP_CONFIG.SUPABASE_ANON_KEY, {
      auth: {
        storage: AsyncStorage,
        autoRefreshToken: true,
        persistSession: true,
        detectSessionInUrl: false,
      },
    });
    if (Platform.OS !== 'web') {
      // 原生应用只在前台刷新匿名 Auth token；单例只注册一次监听。
      AppState.addEventListener('change', (state) => {
        if (state === 'active') supabaseInstance?.auth.startAutoRefresh();
        else supabaseInstance?.auth.stopAutoRefresh();
      });
      if (AppState.currentState === 'active') supabaseInstance.auth.startAutoRefresh();
    }
  }

  return supabaseInstance;
};
