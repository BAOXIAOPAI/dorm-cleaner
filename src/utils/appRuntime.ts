import Constants from 'expo-constants';
import { Platform } from 'react-native';
import { safeDiagnosticRuntime } from './diagnosticsCore';

// SDK 52 exposes the installed build in platform.*. nativeBuildVersion belongs
// to expo-application, not expo-constants. The embedded config is the fallback.
const buildVersion = Platform.OS === 'android'
  ? Constants.platform?.android?.versionCode ?? Constants.expoConfig?.android?.versionCode
  : Platform.OS === 'ios'
    ? Constants.platform?.ios?.buildNumber ?? Constants.expoConfig?.ios?.buildNumber
    : null;

export const appRuntime = safeDiagnosticRuntime({
  appVersion: Constants.expoConfig?.version,
  buildVersion: buildVersion == null ? null : String(buildVersion),
  platform: Platform.OS === 'android' || Platform.OS === 'ios' ? Platform.OS : 'web',
  osVersion: String(Platform.Version || 'unknown'),
});
