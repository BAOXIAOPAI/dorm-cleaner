// ==============================================================================
// 宿舍清洁管理系统 (DormCleaner) - 运行配置
// ==============================================================================

export const APP_CONFIG = {
  CVM_TEST: process.env.EXPO_PUBLIC_CVM_TEST === '1',
  CVM_API_URL: process.env.EXPO_PUBLIC_CVM_API_URL || '',
  // Isolated migration acceptance build; never selects a business data provider.
  CLOUDBASE_VERIFY: process.env.EXPO_PUBLIC_CLOUDBASE_VERIFY === '1',
  CLOUDBASE_BUSINESS: process.env.EXPO_PUBLIC_CLOUDBASE_BUSINESS === '1',
  CLOUDBASE_ENV_ID: process.env.EXPO_PUBLIC_CLOUDBASE_ENV_ID || '',
  CLOUDBASE_PUBLISHABLE_KEY: process.env.EXPO_PUBLIC_CLOUDBASE_PUBLISHABLE_KEY || '',
  // Expo 会把 EXPO_PUBLIC_ 变量打包到客户端；这里只能使用公开的 publishable key。
  // 在 .env.local 配置，并先按 docs/DATABASE.md 初始化云端数据库与匿名登录。
  // 未配置时继续使用本机数据，不访问云端。
  SUPABASE_URL: process.env.EXPO_PUBLIC_SUPABASE_URL || '',
  SUPABASE_ANON_KEY: process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY || '',

  // 本地存储键名前缀
  STORAGE_KEYS: {
    AUTH_SESSION: '@dorm_cleaner_session',
    ACTIVE_DORM_ID: '@dorm_cleaner_active_dorm_id',
    MOCK_DB: '@dorm_cleaner_mock_db',
  },

  // 默认演示数据（离线 Mock 启动时提供）
  MOCK_INIT: {
    DORM_CODE: '60201',
    DORM_NAME: '602 神仙居',
  },
};
