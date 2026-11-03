import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';
import { APP_CONFIG } from '../config';
import { CvmHttpClient } from './cvmHttpCore';
import { CloudBaseDataProvider } from './cloudbaseDataProvider';
import { createXhrFetch } from './xhrFetch';

let provider: CloudBaseDataProvider | undefined;
export function getCvmProvider(): CloudBaseDataProvider {
  if (!APP_CONFIG.CVM_TEST) throw new Error('CVM test mode is not enabled');
  if (!provider) provider = new CloudBaseDataProvider(new CvmHttpClient({
    baseUrl: APP_CONFIG.CVM_API_URL, storage: AsyncStorage,
    fetch: Platform.OS === 'web' ? fetch : (createXhrFetch({ timeoutMs: 15000 }) ?? fetch) as typeof fetch,
  }));
  return provider;
}
