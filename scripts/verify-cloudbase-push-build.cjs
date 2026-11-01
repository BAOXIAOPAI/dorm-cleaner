// Public configuration only. Fail before building a binary for the wrong route.
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const push = require('../config/cloudbase-push.public.json');
const { validateHuaweiClientConfiguration } = require('../plugins/withJPush');
function verify(env = process.env) {
  if (env.EXPO_PUBLIC_CLOUDBASE_BUSINESS !== '1' || env.EXPO_PUBLIC_CLOUDBASE_VERIFY === '1') throw new Error('Business push build required');
  if (env.EXPO_PUBLIC_CLOUDBASE_ENV_ID !== 'susu-example-project') throw new Error('Unexpected CloudBase environment');
  if (env.EXPO_PUBLIC_JPUSH_APP_KEY !== push.appKey || !/^[a-f0-9]{24}$/i.test(push.appKey)) throw new Error('Push application does not match this package');
  if (env.EXPO_PUBLIC_JPUSH_CHANNEL !== push.channel) throw new Error('Unexpected push channel');
  const input = env.JPUSH_HUAWEI_AGCONNECT_FILE;
  if (!input) throw new Error('Huawei client configuration required');
  const huawei = validateHuaweiClientConfiguration(JSON.parse(fs.readFileSync(path.resolve(root, input), 'utf8')), push.packageName);
  if (huawei.client.app_id !== '100000002') throw new Error('Unexpected Huawei application');
  return { packageName: push.packageName, huaweiAppId: huawei.client.app_id };
}
if (require.main === module) { verify(); console.log('Verified CloudBase package, push AppKey/channel and secret-free Huawei configuration.'); }
module.exports = { verify };
