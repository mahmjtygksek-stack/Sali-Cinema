const net = require('node:net');

const probePort = (port, host) => new Promise(resolve => {
  const server = net.createServer();
  server.unref();
  server.once('error', error => resolve(error.code || 'UNKNOWN'));
  server.listen({ host, port, exclusive: true }, () => server.close(() => resolve('OK')));
});

async function chooseBackendPort(preferred, host = '127.0.0.1', probe = probePort) {
  if (!Number.isInteger(preferred) || preferred < 1 || preferred > 65535) throw new Error('Geçersiz masaüstü portu.');
  const status = await probe(preferred, host);
  if (status === 'OK') return preferred;
  // Windows/Hyper-V can reserve a formerly usable port without a listening process.
  // A genuine address-in-use conflict is still reported instead of hiding it.
  if (status !== 'EACCES') throw new Error(`${preferred} portu açılamadı (${status}). Açık kalan Sali Cinema sürecini kontrol edin.`);
  for (let offset = 1; offset <= 20; offset++) {
    const candidate = preferred + offset * 10;
    if (candidate > 65535) break;
    if (await probe(candidate, host) === 'OK') return candidate;
  }
  throw new Error(`${preferred} portu Windows tarafından ayrılmış; uygun alternatif port bulunamadı.`);
}

module.exports = { chooseBackendPort };
