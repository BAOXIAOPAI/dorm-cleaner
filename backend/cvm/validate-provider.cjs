const {createDirectNotificationWorker}=require('./worker.cjs');
createDirectNotificationWorker(key=>process.env[key],async()=>{throw Error('No database access for provider preflight');})('validate-provider')
  .then(result=>{console.log(JSON.stringify(result));if(!result.valid)process.exitCode=1;})
  .catch(()=>{console.error('{"event":"provider_preflight_failed"}');process.exitCode=1;});
