// ==============================================================================
// 宿舍清洁管理系统 (DormCleaner) - 数据提供者统一出口
// ==============================================================================

import { IDataProvider } from './dataProvider';
import { mockDataProvider } from './mockDataProvider';
import { supabaseDataProvider } from './supabaseDataProvider';
import { isSupabaseConfigured } from './supabaseClient';

export function getDataProvider(): IDataProvider {
  if (isSupabaseConfigured()) {
    return supabaseDataProvider;
  }
  // 未配置真实云端时，无缝使用内建 Mock 引擎，保证开箱即用
  return mockDataProvider;
}

export * from './dataProvider';
export * from './supabaseClient';
export * from './mockDataProvider';
export * from './supabaseDataProvider';
