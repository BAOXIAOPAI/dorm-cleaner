const { createNotificationWorker } = require('./worker.js');
const run = createNotificationWorker(key => process.env[key]);
exports.main = async () => {
  try { return await run(); }
  catch {
    // Platform logs only a fixed code, never headers, message content or secrets.
    throw new Error('NOTIFICATION_WORKER_FAILED');
  }
};
