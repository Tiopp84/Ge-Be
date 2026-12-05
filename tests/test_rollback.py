"""Exercise the actual deployment script against an isolated panel and health endpoint."""
import os
import subprocess
import tempfile
import unittest
from pathlib import Path

OLD, NEW = 'a' * 40, 'b' * 40
FAKE = r'''#!/usr/bin/env python3
import json, os, sys, tarfile
from pathlib import Path
args = sys.argv[1:]
url = next(x for x in args if x.startswith('https://')).split('?')[0]
path = url.split('/')[-1]
case = os.environ['CASE']
old, new = 'a'*40, 'b'*40
live = Path('live')
stage = Path('stage')
def response(data):
    print(json.dumps(data))
def attr(**fields):
    response(dict(attributes=fields))
def body():
    return json.loads(args[args.index('-d')+1])
with open('events','a') as f:
    print(path, file=f)
if path == 'list':
    response({'data':[{'attributes':{'name':'index.js' if 'releases' in str(args) else 'tunnel.js'}}]})
elif path == 'contents':
    print(Path('ge-be.cjs').read_text())
elif path == 'health':
    rev = live.read_text()
    if case == 'unhealthy-before' or (case == 'offline' and rev == new):
        sys.exit(7)
    if case == 'wrong-sha' and rev == new:
        rev = old
    response(dict(ok=True,service='language-be',revision=rev))
elif path == 'compress':
    with tarfile.open('backup.tar.gz','w:gz') as t:
        for name in body()['files']:
            if case != 'incomplete' or name != 'package.json':
                t.add(name)
    attr(name='backup.tar.gz')
elif path in ('download','upload'):
    attr(url='https://signed.invalid/'+path+'-data')
elif path == 'download-data':
    sys.stdout.buffer.write(Path('backup.tar.gz').read_bytes())
elif path == 'upload-data':
    if case == 'upload-error': sys.exit(22)
elif path == 'decompress':
    if body()['file'] == 'backup.tar.gz':
        if case == 'restore-error': sys.exit(22)
        with tarfile.open('backup.tar.gz') as t:
            for member in t:
                Path(member.name).write_bytes(t.extractfile(member).read())
        stage.write_text(old)
    else:
        for name in ('ge-be.cjs','tunnel.js','package.json','package-lock.json'):
            Path(name).write_text(new)
        stage.write_text(new)
        if case in ('partial','restore-error'): sys.exit(22)
elif path == 'resources':
    attr(current_state='offline' if case == 'offline' and live.read_text()==new else 'running')
elif path == 'power':
    with open('events','a') as f: print(body()['signal'],file=f)
    if case == 'restart-error' and stage.read_text() == new: sys.exit(22)
    live.write_text(stage.read_text())
else:
    raise RuntimeError(path)
'''

class Rollback(unittest.TestCase):
    def test_deployment(self):
        script = Path(__file__).resolve().parents[1] / 'scripts/deploy.sh'
        for case, result, restarts, starts, summary in [
            ('success',0,1,0,'Deployment verified'),
            ('same',0,0,0,'Already serving'),
            ('unhealthy-before',1,0,0,'Production unchanged'),
            ('incomplete',1,0,0,'Incomplete recovery archive'),
            ('upload-error',1,0,0,'Upload failed'),
            ('restart-error',1,2,0,'Automatic rollback verified'),
            ('partial',1,1,0,'Automatic rollback verified'),
            ('offline',1,1,1,'Automatic rollback verified'),
            ('wrong-sha',1,2,0,'Automatic rollback verified'),
            ('restore-error',1,0,0,'Manual intervention required'),
        ]:
            with self.subTest(case=case), tempfile.TemporaryDirectory() as tmp:
                root = Path(tmp)
                for name, content in [('curl',FAKE),('sleep','#!/bin/sh\nexit 0\n')]:
                    (root/name).write_text(content)
                    (root/name).chmod(0o700)
                original = {'ge-be.cjs':f"GE_REVISION = '{OLD}'; require('./releases/{OLD}/dist/index.js')",
                            'package.json':'pkg','package-lock.json':'lock','tunnel.js':'launcher'}
                for name, content in {**original,'live':OLD,'.env':'private','.tunnel-token':'private'}.items():
                    (root/name).write_text(content)
                env = dict(PATH=tmp+':'+os.environ['PATH'],CASE=case,PANEL_KEY='fake',
                           SERVER_ID='12345678',HEALTH_URL='https://example.invalid/health',
                           GITHUB_SHA=OLD if case=='same' else NEW,GITHUB_RUN_ID='1',GITHUB_RUN_ATTEMPT='1',
                           GITHUB_STEP_SUMMARY=str(root/'summary'))
                run = subprocess.run(['bash',script],cwd=root,env=env,capture_output=True,text=True,timeout=45)
                log = run.stdout+run.stderr
                self.assertEqual(run.returncode,result,log)
                self.assertIn(summary,log)
                events = (root/'events').read_text().splitlines()
                self.assertEqual(events.count('restart'),restarts,log)
                self.assertEqual(events.count('start'),starts,log)
                self.assertEqual((root/'live').read_text(),NEW if case=='success' else OLD)
                if case not in ('success','restore-error'):
                    for name, content in original.items():
                        self.assertEqual((root/name).read_text(),content)
                for name in ('.env','.tunnel-token'):
                    self.assertEqual((root/name).read_text(),'private')

if __name__ == '__main__':
    unittest.main()
