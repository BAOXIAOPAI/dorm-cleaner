module.exports = ({ config }) => {
  const preview = process.env.DORM_ANDROID_PREVIEW === '1';
  return {
    ...config,
    ...(preview ? { name: '合住体验版' } : {}),
    android: {
      ...config.android,
      ...(preview ? { package: 'com.dorm.cleaner.preview' } : {}),
      softwareKeyboardLayoutMode: 'resize',
    },
  };
};
