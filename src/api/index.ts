// ==============================================================================
// 宿舍清洁管理系统 (DormCleaner) - 数据提供者统一出口
// ==============================================================================

import { IDataProvider } from './dataProvider';
import { mockDataProvider } from './mockDataProvider';
import { supabaseDataProvider } from './supabaseDataProvider';
import { isSupabaseConfigured } from './supabaseClient';
import { APP_CONFIG } from '../config';
import { getCloudBaseProvider } from './cloudbaseClient';
import { getCvmProvider } from './cvmClient';

export function getDataProvider(): IDataProvider {
  if (APP_CONFIG.CVM_TEST) return getCvmProvider();
  if (APP_CONFIG.CLOUDBASE_BUSINESS) return getCloudBaseProvider();
  if (isSupabaseConfigured()) {
    return supabaseDataProvider;
  }
  // 未配置真实云端时，无缝使用内建 Mock 引擎，保证开箱即用
  return mockDataProvider;
}
export const isCloudConfigured = (): boolean => APP_CONFIG.CVM_TEST || APP_CONFIG.CLOUDBASE_BUSINESS || isSupabaseConfigured();

export * from './dataProvider';
export * from './supabaseClient';
export * from './mockDataProvider';
export * from './supabaseDataProvider';
