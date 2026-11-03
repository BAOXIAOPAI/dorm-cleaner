import { APP_CONFIG } from '../config';
import { getCloudBaseProvider } from './cloudbaseClient';
import { getCvmProvider } from './cvmClient';

// Selection is fixed by the binary. A CVM failure never falls back to old data.
export const getBusinessProvider = () => APP_CONFIG.CVM_TEST ? getCvmProvider() : getCloudBaseProvider();
