// Nodaroo Main File. Keep ge-be.cjs managed by GitHub Actions.
const fs = require('node:fs');
const { spawn } = require('node:child_process');
const { createHash } = require('node:crypto');
const path = require('node:path');
const version = '2026.12.0';
const digest = '55a73f40dfac9bee4a3bde83d8e8ff9364ba35816c4921adca949dc4fb9ba3ef';
const bin = path.join(__dirname, '.cloudflared-' + version);
const token = path.join(__dirname, '.tunnel-token');
const valid = data => createHash('sha256').update(data).digest('hex') === digest;

async function connect() {
  if (process.platform !== 'linux' || process.arch !== 'x64') throw Error('This launcher requires Linux x64');
  fs.chmodSync(token, 0o600);
  if (!fs.existsSync(bin) || !valid(fs.readFileSync(bin))) {
    const res = await fetch('https://github.com/cloudflare/cloudflared/releases/download/' + version + '/cloudflared-linux-amd64', {signal: AbortSignal.timeout(90000)});
    if (!res.ok) throw Error('Download HTTP ' + res.status);
    const bytes = Buffer.from(await res.arrayBuffer());
    if (!valid(bytes)) throw Error('cloudflared checksum mismatch');
    fs.writeFileSync(bin + '.tmp', bytes, {mode: 0o700});
    fs.renameSync(bin + '.tmp', bin);
  }
  fs.chmodSync(bin, 0o700);
  const child = spawn(bin, ['tunnel', '--no-autoupdate', 'run', '--token-file', token], {
    stdio: ['ignore','inherit','inherit'],
    env: {PATH: process.env.PATH, HOME: __dirname}
  });
  child.on('error', err => console.error('Tunnel:', err.message));
  child.once('close', () => {
    console.warn('Tunnel stopped. Retrying in 15 seconds.');
    setTimeout(start, 15000).unref();
  });
  process.once('exit', stop);
  function stop() { child.kill('SIGTERM'); }
  child.once('close', () => process.off('exit', stop));
}
function start() {
  connect().catch(err => {
    console.error('Tunnel:', err.message);
    setTimeout(start, 60000).unref();
  });
}
// Only the tunnel in this container should reach Express directly.
process.env.BIND_HOST = '127.0.0.1';
require('./ge-be.cjs');
start();
