import AsyncStorage from '@react-native-async-storage/async-storage';
import { AppState, Platform } from 'react-native';
import { APP_CONFIG } from '../config';
import { CvmHttpClient } from './cvmHttpCore';
import { CloudBaseDataProvider } from './cloudbaseDataProvider';
import { createXhrFetch } from './xhrFetch';
import { subscribeCvmRealtime, RealtimeSocket } from './cvmRealtime';

let provider: CloudBaseDataProvider | undefined;
export function getCvmProvider(): CloudBaseDataProvider {
  if (!APP_CONFIG.CVM_TEST) throw new Error('CVM test mode is not enabled');
  if (!provider) provider = new CloudBaseDataProvider(new CvmHttpClient({
    baseUrl: APP_CONFIG.CVM_API_URL, storage: AsyncStorage,
    fetch: Platform.OS === 'web' ? fetch : (createXhrFetch({ timeoutMs: 15000 }) ?? fetch) as typeof fetch,
    realtime: (identity, changed, session) => subscribeCvmRealtime({
      connect: () => new WebSocket('wss://192.0.2.10/v1/realtime') as unknown as RealtimeSocket,
      session,
      active: () => AppState.currentState === 'active',
      onActivity: callback => {
        const subscription = AppState.addEventListener('change', state => callback(state === 'active'));
        return () => subscription.remove();
      },
    }, identity, changed),
  }));
  return provider;
}
