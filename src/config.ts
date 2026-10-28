// ==============================================================================
// 宿舍清洁管理系统 (DormCleaner) - 运行配置
// ==============================================================================

export const APP_CONFIG = {
  // 如果尚未配置真实 Supabase，系统自动启用高保真 MockDataProvider 离线模式
  // 填写后即可一键无缝切换到云端多端实时同步
  SUPABASE_URL: '', // 例如: 'https://xxxxxxxx.supabase.co'
  SUPABASE_ANON_KEY: '', // 例如: 'YOUR_PUBLIC_ANON_KEY'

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
