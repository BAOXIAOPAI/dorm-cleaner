import AsyncStorage from '@react-native-async-storage/async-storage';
import { APP_CONFIG } from '../config';
import { MockDataProvider } from './mockDataProviderCore';

export { MockDataProvider } from './mockDataProviderCore';
export type { MockStorage } from './mockDataProviderCore';

export const mockDataProvider = new MockDataProvider({
  storage: AsyncStorage,
  storageKey: APP_CONFIG.STORAGE_KEYS.MOCK_DB,
});
