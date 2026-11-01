module.exports = ({ config }) => {
  const preview = process.env.DORM_ANDROID_PREVIEW === '1';
  const cloudbaseVerify = process.env.EXPO_PUBLIC_CLOUDBASE_VERIFY === '1';
  const cloudbaseBusiness = process.env.EXPO_PUBLIC_CLOUDBASE_BUSINESS === '1';
  const huaweiFile = process.env.JPUSH_HUAWEI_AGCONNECT_FILE ||
    (preview && process.env.EXPO_PUBLIC_JPUSH_APP_KEY ? './config/huawei-push.public.json' : '');
  return {
    ...config,
    plugins: [
      ...(config.plugins || []),
      ['./plugins/withJPush', {
        appKey: process.env.EXPO_PUBLIC_JPUSH_APP_KEY || '',
        channel: process.env.EXPO_PUBLIC_JPUSH_CHANNEL || 'susu-preview',
        ...(huaweiFile ? { huawei: { agconnectFile: huaweiFile } } : {}),
        ...(process.env.EXPO_PUBLIC_JPUSH_HONOR_APP_ID ? { honor: { appId: process.env.EXPO_PUBLIC_JPUSH_HONOR_APP_ID } } : {}),
        ...(process.env.EXPO_PUBLIC_JPUSH_VIVO_APP_ID ? { vivo: { appId: process.env.EXPO_PUBLIC_JPUSH_VIVO_APP_ID, appKey: process.env.EXPO_PUBLIC_JPUSH_VIVO_APP_KEY } } : {}),
      }],
    ],
    ...(preview ? { name: '苏宿' } : {}),
    ...(cloudbaseVerify ? { name: '苏宿连接验证' } : {}),
    ...(cloudbaseBusiness ? { name: '苏宿云端体验' } : {}),
    android: {
      ...config.android,
      ...(preview ? { package: 'com.dorm.cleaner.preview' } : {}),
      ...(cloudbaseVerify ? { package: 'com.dorm.cleaner.cloudbaseverify', versionCode: 1 } : {}),
      ...(cloudbaseBusiness ? { package: 'com.dorm.cleaner.cloudbaseverify', versionCode: 4 } : {}),
      softwareKeyboardLayoutMode: 'resize',
    },
  };
};
