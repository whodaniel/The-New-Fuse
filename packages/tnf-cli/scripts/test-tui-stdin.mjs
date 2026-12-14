import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

assert.equal(process.platform, 'linux', 'Run in an isolated Linux network namespace');
const networkDevices = readFileSync('/proc/self/net/dev', 'utf8').split('\n').slice(2).filter(line => line.trim()).map(line => line.split(':')[0].trim());
assert.deepEqual(networkDevices.sort(), ['lo'], 'Refusing to run with external network interfaces');
assert.ok(os.networkInterfaces().lo?.some(({ address, internal }) => internal && address === '127.0.0.1'), 'Bring loopback up first');
assert.notEqual(process.getuid(), 0, 'Drop root before running fixture processes');

const packageDir = fileURLToPath(new URL('..', import.meta.url));
const repoRoot = path.resolve(packageDir, '../..');
const cli = path.join(packageDir, 'dist/cli.js');
assert.ok(existsSync(cli), 'Build the CLI before running the bundled TUI regression');
const home = mkdtempSync(path.join(os.tmpdir(), 'tnf-tui-stdin-'));
const bin = path.join(home, 'bin');
const env = {
  PATH: bin + path.delimiter + process.env.PATH,
  HOME: home, XDG_CACHE_HOME:home, XDG_CONFIG_HOME:home,
  TNF_SKIP_PREFLIGHT:'1', VOICE_KWS_ALWAYS_ON:'0', TNF_VOICE_AUTO_LOCK:'0',
  TNF_STALL_DEFENSE_TIMEOUT:'0', TNF_PALETTE_RECENTS:'0', TNF_SHOW_MODEL_IN_PROMPT:'0',
  COREPACK_ENABLE_NETWORK:'0', CI:'true', GITHUB_ACTIONS:'true',
};

try {
  mkdirSync(bin);
  writeFileSync(path.join(bin, 'pnpm'), '#!/bin/sh\n[ "$1" = run ] && [ "$2" = tnf:onboard ] || exit 87\nprintf "Synthetic canonical onboarding success\\n"\n', { mode: 0o700 });
  const profileServiceUrl = new URL('../dist/services/ProfileSessionService.js', import.meta.url);
  const profile = spawnSync(process.execPath, ['--input-type=module', '-e', `
    import assert from 'node:assert/strict';
    import { ProfileSessionService } from ${JSON.stringify(profileServiceUrl.href)};
    const sessions = new ProfileSessionService();
    const session = sessions.login({ profile: 'stdin-fixture', identityMode: 'local' });
    sessions.setActiveProfile('stdin-fixture');
    assert.equal(sessions.isAuthenticated('stdin-fixture'), true);
    assert.equal(session.identityMode, 'local');
  `], {env, cwd:repoRoot, encoding:'utf8'});
  assert.equal(profile.status, 0, profile.stderr);
  for (const scenario of ['early-open', 'early-eof-stream', 'late-open']) {
    let posted = 0;
    const server = http.createServer(async (req, res) => {
      assert.equal(req.method, 'POST');
      assert.equal(req.url, '/v1/chat/completions');
      assert.equal(req.headers.authorization, undefined);
      let body = '';
      for await (const chunk of req) body += chunk;
      const payload = JSON.parse(body);
      assert.equal(payload.model, 'fixture-local');
      assert.equal(Boolean(payload.stream), scenario === 'early-eof-stream');
      const users = payload.messages.filter(m => m.role === 'user');
      assert.deepEqual(users.map(m => m.content), Array(++posted).fill('fixture'));
      console.log(scenario, 'received request', posted, 'fixture user messages', users.length);
      if (payload.stream) {
        res.writeHead(200, {'Content-Type':'text/event-stream'});
        res.end('data: {"choices":[{"delta":{"content":"Loopback smoke passed"}}]}\n\ndata: [DONE]\n\n');
      } else {
        res.writeHead(200, {'Content-Type':'application/json'});
        res.end('{"choices":[{"message":{"content":"Loopback smoke passed"}}]}');
      }
    });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    try {
      const output = await new Promise((resolve, reject) => {
        const child = spawn(process.execPath, [cli,'tui','--mode','ask','--skip-voice-kws'], {
          env: {...env, TNF_USE_STREAMING:scenario === 'early-eof-stream'?'1':'0', TNF_LLM_BASE_URL:'http://127.0.0.1:' + server.address().port + '/v1', TNF_LLM_MODEL:'fixture-local'},
          cwd: repoRoot,
          stdio: ['pipe','pipe','pipe'],
        });
        let out = '', err = '', sent = false, ended = false;
        const timeout = setTimeout(() => child.kill(), 12000);
        child.on('error', reject);
        child.stdin.on('error', reject);
        child.stderr.on('data', data => { err += data; });
        child.stdout.on('data', data => {
          out += data;
          const marker = scenario === 'late-open' ? /❯ / : /model provider configured/;
          if (!sent && marker.test(out)) {
            sent = true;
            if (scenario === 'early-eof-stream') { ended = true; child.stdin.end('fixture\n'); }
            else child.stdin.write('fixture\n');
            console.log(scenario, 'wrote exactly one input line');
          }
          if (!ended && out.includes('Loopback smoke passed')) {
            ended = true;
            // Leave time for a wrongly queued second turn to be observed.
            setTimeout(() => child.stdin.end(), 200);
          }
        });
        child.on('close', (code, signal) => {
          clearTimeout(timeout);
          if (code !== 0) reject(new Error('TUI exited: ' + code + '/' + signal + '\n' + out + err));
          else resolve(out);
        });
      });
      assert.match(output, /Loopback smoke passed/);
      assert.equal(
        output.includes('Seeded initial prompt from stdin'),
        scenario !== 'late-open',
        'Fixture must exercise the intended phase of stdin handling'
      );
      assert.equal(posted, 1, scenario + ' should ship one completion');
      console.log(scenario, 'one input, one response, clean exit');
    } finally {
      server.close();
    }
  }
} finally {
  rmSync(home, {recursive:true, force:true});
}
