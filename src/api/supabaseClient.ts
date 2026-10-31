// ==============================================================================
// 宿舍清洁管理系统 (DormCleaner) - Supabase 客户端配置
// ==============================================================================

import 'react-native-url-polyfill/auto';
import { createClient, SupabaseClient } from '@supabase/supabase-js';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { AppState, Platform } from 'react-native';
import { APP_CONFIG } from '../config';
import { createXhrFetch } from './xhrFetch';

let supabaseInstance: SupabaseClient | null = null;

// 主数据与认证链路的统一超时。此前这里没有任何超时，网络层挂起时
// 只能等底层 TCP 超时（移动网络下可达 30–75 秒），界面表现为长时间转圈。
const REQUEST_TIMEOUT_MS = 15000;

/**
 * 选择请求实现。
 *
 * 原生端使用基于 XMLHttpRequest 的实现：部分 Android 设备上全局 fetch 会
 * 挂起后报 `Network request failed`，而同一 URL 在浏览器中可正常访问。
 * XHR 在 RN 中走另一条原生代码路径，用于绕开该问题。
 *
 * Web 端保持全局 fetch，避免改变已验证的浏览器行为。
 * 若运行环境没有 XMLHttpRequest，自动回退到全局 fetch。
 */
const resolveFetch = (): typeof fetch => {
  if (Platform.OS === 'web') return fetch;
  const xhrFetch = createXhrFetch({ timeoutMs: REQUEST_TIMEOUT_MS });
  return (xhrFetch ?? fetch) as typeof fetch;
};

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
      global: {
        // auth、REST、RPC 全部经由该实现，避免单点行为差异。
        fetch: resolveFetch(),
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
