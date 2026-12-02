const assert = require('node:assert/strict');
const { chooseBackendPort } = require('../desktop/backend-port.cjs');
(async () => {
  assert.equal(await chooseBackendPort(3210, '127.0.0.1', async () => 'OK'), 3210);
  const probed=[];
  assert.equal(await chooseBackendPort(3210, '127.0.0.1', async port => {
    probed.push(port); return port===3230?'OK':'EACCES';
  }), 3230);
  assert.deepEqual(probed,[3210,3220,3230]);
  await assert.rejects(chooseBackendPort(3210,'127.0.0.1',async()=> 'EADDRINUSE'), /EADDRINUSE/);
  await assert.rejects(chooseBackendPort(3210,'127.0.0.1',async()=> 'EACCES'), /alternatif/);
  await assert.rejects(chooseBackendPort(65536), /Geçersiz/);
  console.log('Backend port fallback checks passed');
})();
