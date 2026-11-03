export const DOWNLOAD_PAGE_URL = 'https://baoxiaopai.github.io/susu-downloads';
export const CVM_DOWNLOAD_PAGE_URL = `${DOWNLOAD_PAGE_URL}/cvm/`;
export const RELEASE_MANIFEST_URL = `${DOWNLOAD_PAGE_URL}/latest.json`;

export interface AndroidRelease {
  schemaVersion: 1; channel: 'android-preview'; packageName: string;
  versionName: string; versionCode: number; apkUrl: string; sha256: string;
  sizeBytes: number; minSdk: number; notes: string[]; revoked: boolean;
}

// Treat remote metadata as untrusted. Only the dedicated release repository may supply APKs.
const previewPackages = ['com.dorm.cleaner.preview', 'com.dorm.cleaner.cloudbaseverify', 'com.dorm.cleaner.cvmtest'];
export function parseAndroidRelease(value: unknown, expectedPackage = 'com.dorm.cleaner.preview'): AndroidRelease {
  const r = value as Partial<AndroidRelease> | null;
  if (!r || r.schemaVersion !== 1 || r.channel !== 'android-preview'
    || !previewPackages.includes(expectedPackage) || r.packageName !== expectedPackage
    || typeof r.versionName !== 'string' || !/^\d+\.\d+\.\d+$/.test(r.versionName)
    || !Number.isSafeInteger(r.versionCode) || r.versionCode! < 1
    || typeof r.apkUrl !== 'string'
    || !/^https:\/\/github\.com\/BAOXIAOPAI\/susu-downloads\/releases\/download\/[A-Za-z0-9._-]+\/[A-Za-z0-9._-]+\.apk$/.test(r.apkUrl)
    || typeof r.sha256 !== 'string' || !/^[a-f0-9]{64}$/.test(r.sha256)
    || !Number.isSafeInteger(r.sizeBytes) || r.sizeBytes! < 1
    || !Number.isSafeInteger(r.minSdk) || r.minSdk! < 1
    || typeof r.revoked !== 'boolean' || !Array.isArray(r.notes)
    || r.notes.length > 20 || r.notes.some(n => typeof n !== 'string' || n.length > 500)) {
    throw new Error('版本信息暂不可用，请稍后重试');
  }
  return r as AndroidRelease;
}

export function canUpgrade(release: AndroidRelease, installed: { packageName: string; versionCode: number; sdk: number }): boolean {
  return !release.revoked && installed.packageName === release.packageName
    && Number.isSafeInteger(installed.versionCode) && installed.versionCode > 0
    && installed.sdk >= release.minSdk && release.versionCode > installed.versionCode;
}

export async function fetchAndroidRelease(packageName = 'com.dorm.cleaner.preview'): Promise<AndroidRelease> {
  if (!previewPackages.includes(packageName)) throw new Error('当前安装包暂无对应更新渠道');
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8000);
  try {
    const manifest = packageName === 'com.dorm.cleaner.cvmtest' ? `${CVM_DOWNLOAD_PAGE_URL}latest.json`
      : packageName === 'com.dorm.cleaner.cloudbaseverify' ? `${DOWNLOAD_PAGE_URL}/cloudbase/latest.json` : RELEASE_MANIFEST_URL;
    const response = await fetch(manifest, { signal: controller.signal, headers: { Accept: 'application/json' } });
    if (!response.ok) throw new Error('暂时无法检查更新，请稍后重试');
    return parseAndroidRelease(await response.json(), packageName);
  } finally { clearTimeout(timeout); }
}
