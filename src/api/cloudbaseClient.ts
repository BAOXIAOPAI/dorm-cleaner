import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Crypto from 'expo-crypto';
import { Platform } from 'react-native';
import { APP_CONFIG } from '../config';
import { CloudBaseHttpClient } from './cloudbaseHttpCore';
import { CloudBaseDataProvider } from './cloudbaseDataProvider';
import { createXhrFetch } from './xhrFetch';

let provider: CloudBaseDataProvider | undefined;
export function getCloudBaseProvider(): CloudBaseDataProvider {
  if (!APP_CONFIG.CLOUDBASE_BUSINESS) throw new Error('CloudBase business mode is not enabled');
  if (!provider) provider = new CloudBaseDataProvider(new CloudBaseHttpClient({
    envId: APP_CONFIG.CLOUDBASE_ENV_ID, publishableKey: APP_CONFIG.CLOUDBASE_PUBLISHABLE_KEY,
    storage: AsyncStorage, randomUUID: Crypto.randomUUID, storageNamespace: 'cloudbase_business',
    fetch: Platform.OS === 'web' ? fetch : (createXhrFetch({ timeoutMs: 15000 }) ?? fetch) as typeof fetch,
  }));
  return provider;
}
