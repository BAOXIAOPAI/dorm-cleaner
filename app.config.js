module.exports = ({ config }) => {
  const preview = process.env.DORM_ANDROID_PREVIEW === '1';
  const cloudbaseVerify = process.env.EXPO_PUBLIC_CLOUDBASE_VERIFY === '1';
  const cloudbaseBusiness = process.env.EXPO_PUBLIC_CLOUDBASE_BUSINESS === '1';
  const cvmTest = process.env.EXPO_PUBLIC_CVM_TEST === '1';
  const cvmPush = require('./config/cvm-push.public.json');
  if (cvmTest && (preview || cloudbaseVerify || cloudbaseBusiness || process.env.EXPO_PUBLIC_SUPABASE_URL
    || process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY
    || process.env.EXPO_PUBLIC_JPUSH_APP_KEY && process.env.EXPO_PUBLIC_JPUSH_APP_KEY !== cvmPush.appKey)) throw new Error('CVM test build must have isolated backend and no existing push credentials');
  if (cvmTest && (cvmPush.packageName !== 'com.dorm.cleaner.cvmtest' || !/^[a-f0-9]{24}$/.test(cvmPush.appKey))) throw new Error('Invalid CVM push configuration');
  if (cvmTest && process.env.EXPO_PUBLIC_CVM_API_URL !== 'https://192.0.2.10') throw new Error('Unexpected CVM test endpoint');
  const huaweiFile = process.env.JPUSH_HUAWEI_AGCONNECT_FILE ||
    (cvmTest && process.env.EXPO_PUBLIC_JPUSH_APP_KEY ? './config/huawei-cvm.public.json'
      : preview && process.env.EXPO_PUBLIC_JPUSH_APP_KEY ? './config/huawei-push.public.json' : '');
  return {
    ...config,
    plugins: [
      ...(config.plugins || []),
      ...(cvmTest ? ['./plugins/withCvmTestTls'] : []),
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
    ...(cvmTest ? { name: '苏宿 CVM 测试', slug: 'susu-cvm-test', version: '0.3.8' } : {}),
    android: {
      ...config.android,
      ...(preview ? { package: 'com.dorm.cleaner.preview' } : {}),
      ...(cloudbaseVerify ? { package: 'com.dorm.cleaner.cloudbaseverify', versionCode: 1 } : {}),
      ...(cloudbaseBusiness ? { package: 'com.dorm.cleaner.cloudbaseverify', versionCode: 4 } : {}),
      ...(cvmTest ? { package: 'com.dorm.cleaner.cvmtest', versionCode: 2 } : {}),
      softwareKeyboardLayoutMode: 'resize',
    },
  };
};
