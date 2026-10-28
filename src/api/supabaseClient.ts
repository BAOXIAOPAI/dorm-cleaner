// ==============================================================================
// 宿舍清洁管理系统 (DormCleaner) - Supabase 客户端配置
// ==============================================================================

import { createClient, SupabaseClient } from '@supabase/supabase-js';
import AsyncStorage from '@react-native-async-storage/async-storage';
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
  }

  return supabaseInstance;
};
