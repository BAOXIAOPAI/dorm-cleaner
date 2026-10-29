// Expo SDK 52's autolinker can miss Expo's own config through pnpm's symlinks
// and infer the obsolete expo.core namespace from its Android manifest.
// Keep this aligned with expo/android/src/main/java/expo/modules/ExpoModulesPackage.kt.
module.exports = {
  dependencies: {
    expo: {
      platforms: {
        android: { packageImportPath: 'import expo.modules.ExpoModulesPackage;' },
      },
    },
  },
};
