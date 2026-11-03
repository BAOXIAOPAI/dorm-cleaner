const fs = require('node:fs');
const path = require('node:path');
const { X509Certificate } = require('node:crypto');
const { withAndroidManifest, withDangerousMod } = require('expo/config-plugins');
const HOST = '192.0.2.10';
const PACKAGE = 'com.dorm.cleaner.cvmtest';
function networkConfig() {
  return `<?xml version="1.0" encoding="utf-8"?>
<network-security-config>
  <base-config cleartextTrafficPermitted="false"><trust-anchors><certificates src="system" /></trust-anchors></base-config>
  <domain-config cleartextTrafficPermitted="false">
    <domain includeSubdomains="false">${HOST}</domain>
    <trust-anchors><certificates src="@raw/susu_cvm_ca" /></trust-anchors>
  </domain-config>
</network-security-config>
`;
}
function validate(config, pem) {
  if (config.android?.package !== PACKAGE) throw Error('CVM test TLS must not modify an existing app package');
  const cert = new X509Certificate(pem);
  if (!cert.ca || Date.parse(cert.validTo) <= Date.now() + 86400000) throw Error('CVM test CA is invalid or expired');
  return cert.fingerprint256;
}
function withCvmTestTls(config) {
  if (config.android?.package !== PACKAGE) throw Error('CVM TLS is restricted to the standalone test package');
  config = withAndroidManifest(config, mod => {
    const app = mod.modResults.manifest.application?.[0];
    if (!app) throw Error('Missing Android application');
    app.$ = { ...app.$, 'android:networkSecurityConfig': '@xml/susu_cvm_network_security', 'android:usesCleartextTraffic': 'false' };
    return mod;
  });
  return withDangerousMod(config, ['android', async mod => {
    const pem = fs.readFileSync(path.join(mod.modRequest.projectRoot, 'config/cvm-test-ca.pem'), 'utf8');
    validate(mod, pem);
    const res = path.join(mod.modRequest.platformProjectRoot, 'app/src/main/res');
    fs.mkdirSync(path.join(res, 'raw'), { recursive: true });fs.mkdirSync(path.join(res, 'xml'), { recursive: true });
    fs.writeFileSync(path.join(res, 'raw/susu_cvm_ca.pem'), pem);
    fs.writeFileSync(path.join(res, 'xml/susu_cvm_network_security.xml'), networkConfig());
    return mod;
  }]);
}
module.exports = withCvmTestTls;
Object.assign(module.exports, { networkConfig, validate, HOST, PACKAGE });
