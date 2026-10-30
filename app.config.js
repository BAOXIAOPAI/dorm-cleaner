module.exports = ({ config }) => {
  const preview = process.env.DORM_ANDROID_PREVIEW === '1';
  return {
    ...config,
    plugins: [
      ...(config.plugins || []),
      ['./plugins/withJPush', {
        appKey: process.env.EXPO_PUBLIC_JPUSH_APP_KEY || '',
        channel: process.env.EXPO_PUBLIC_JPUSH_CHANNEL || 'susu-preview',
        ...(process.env.JPUSH_HUAWEI_AGCONNECT_FILE ? { huawei: { agconnectFile: process.env.JPUSH_HUAWEI_AGCONNECT_FILE } } : {}),
        ...(process.env.EXPO_PUBLIC_JPUSH_HONOR_APP_ID ? { honor: { appId: process.env.EXPO_PUBLIC_JPUSH_HONOR_APP_ID } } : {}),
        ...(process.env.EXPO_PUBLIC_JPUSH_VIVO_APP_ID ? { vivo: { appId: process.env.EXPO_PUBLIC_JPUSH_VIVO_APP_ID, appKey: process.env.EXPO_PUBLIC_JPUSH_VIVO_APP_KEY } } : {}),
      }],
    ],
    ...(preview ? { name: '苏宿' } : {}),
    android: {
      ...config.android,
      ...(preview ? { package: 'com.dorm.cleaner.preview' } : {}),
      softwareKeyboardLayoutMode: 'resize',
    },
  };
};
