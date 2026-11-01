const { createNotificationWorker } = require('./worker.js');
const run = createNotificationWorker(key => process.env[key]);
exports.main = async (event) => {
  const action = event?.action || 'dispatch';
  if (action !== 'dispatch' && action !== 'validate-provider') return { code: 'INVALID_ACTION' };
  try { return await run(action); }
  catch {
    // Platform logs only a fixed code, never headers, message content or secrets.
    throw new Error('NOTIFICATION_WORKER_FAILED');
  }
};
