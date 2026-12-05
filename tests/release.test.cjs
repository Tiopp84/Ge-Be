const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {execFileSync, spawn} = require('node:child_process');
const {once} = require('node:events');

test('two Nodaroo deployments keep a single startup file and serve the new revision', async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ge-release-'));
  t.after(() => fs.rmSync(root, {recursive:true, force:true}));
  const server = path.join(root, 'server');
  fs.mkdirSync(server);
  for (const name of ['dist','scripts','package.json','package-lock.json','node_modules']) {
    fs.symlinkSync(path.resolve(name), path.join(root,name));
  }
  fs.symlinkSync(path.resolve('node_modules'), path.join(server,'node_modules'));
  fs.writeFileSync(path.join(server,'.env'), '# preserved');
  // Simulate a connector without contacting Cloudflare or using a real token.
  fs.writeFileSync(path.join(server,'.tunnel-token'), 'fixture');
  const stub = path.join(root,'stub.cjs');
  fs.writeFileSync(stub, `
    const fs = require('node:fs');
    const original = fs.existsSync;
    fs.existsSync = p => String(p).includes('.cloudflared-') ? false : original(p);
    global.fetch = () => { throw Error('Network disabled for tunnel fixture'); };
    const listen = require('node:http').Server.prototype.listen;
    require('node:http').Server.prototype.listen = function (_port, host) {
      return listen.call(this, 0, host, () => process.send(this.address()));
    };
  `);
  for (const revision of ['a'.repeat(40),'b'.repeat(40)]) {
    execFileSync('bash',['scripts/package.sh'],{cwd:root,env:{...process.env,GITHUB_SHA:revision}});
    execFileSync('tar',['xzf',path.join(root,'ge-be.tar.gz')],{cwd:server});
    assert.deepEqual(fs.readdirSync(server).filter(f=>f.endsWith('.js')),['tunnel.js']);
    assert.equal(fs.readFileSync(path.join(server,'.env'),'utf8'),'# preserved');
    assert.equal(fs.readFileSync(path.join(server,'.tunnel-token'),'utf8'),'fixture');
    const child = spawn(process.execPath,['--require',stub,'tunnel.js'],{
      cwd:server,stdio:['ignore','ignore','inherit','ipc'],env:{PATH:process.env.PATH}
    });
    try {
      const [{port, address}] = await once(child,'message',{signal:AbortSignal.timeout(8000)});
      assert.equal(address, '127.0.0.1', 'Nodaroo must listen on loopback only');
      const res = await fetch('http://127.0.0.1:'+port+'/health',{signal:AbortSignal.timeout(3000)});
      assert.equal(res.status,200);
      assert.equal((await res.json()).revision,revision);
    } finally {
      if (child.exitCode === null && child.signalCode === null) {
        const done = once(child,'exit');
        child.kill();
        await done;
      }
    }
  }
});
