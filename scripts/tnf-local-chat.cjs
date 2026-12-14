#!/usr/bin/env node
'use strict';

const http = require('node:http');
const readline = require('node:readline');

const usage = 'Usage: node scripts/tnf-local-chat.cjs --model MODEL [--port 8081]';
const boundary = 'TNF downstream-local chat: inference only. No canonical onboarding, tools, cloud, or federation. .exit to quit.';
const cap = 256 * 1024;
const safeText = (text) => text.replace(/[\x00-\x08\x0b-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069]/g, '');

function parseArgs(args) {
  if (args.length === 1 && args[0] === '--help') return null;
  if (args.length !== 2 && args.length !== 4) throw new Error(usage);
  const pairs = new Map();
  for (let i = 0; i < args.length; i += 2) {
    if (!['--model', '--port'].includes(args[i]) || pairs.has(args[i])) throw new Error(usage);
    pairs.set(args[i], args[i + 1]);
  }
  const model = pairs.get('--model');
  const portText = pairs.get('--port') ?? '8081';
  const port = Number(portText);
  if (!model || !/^[A-Za-z0-9._:/-]{1,160}$/.test(model) || !/^\d{1,5}$/.test(portText) || port < 1 || port > 65535) throw new Error(usage);
  return { model, port };
}

function ask({ model, port }, messages) {
  return new Promise((resolve, reject) => {
    const payload = JSON.stringify({ model, messages, stream: false, max_tokens: 512 });
    const request = http.request({
      method: 'POST',
      hostname: '127.0.0.1',
      port,
      path: '/v1/chat/completions',
      agent: false,
      signal: AbortSignal.timeout(120000),
      headers: { 'content-type': 'application/json', 'content-length': Buffer.byteLength(payload) },
    }, (response) => {
      if (response.statusCode !== 200) {
        response.destroy();
        reject(new Error('Loopback model returned HTTP ' + response.statusCode + '. Redirects are not followed.'));
        return;
      }
      let size = 0;
      const chunks = [];
      response.on('error', reject);
      response.on('data', (chunk) => {
        size += chunk.length;
        if (size > cap) { response.destroy(new Error('Loopback response exceeded the limit.')); return; }
        chunks.push(chunk);
      });
      response.on('end', () => {
        try {
          const message = JSON.parse(Buffer.concat(chunks).toString('utf8')).choices?.[0]?.message;
          if (!message || typeof message.content !== 'string' || message.tool_calls?.length || message.function_call) throw new Error();
          resolve(safeText(message.content));
        } catch {
          reject(new Error('Loopback endpoint did not return a text-only completion.'));
        }
      });
    });
    request.on('error', reject);
    request.end(payload);
  });
}

async function main(args) {
  const config = parseArgs(args);
  if (!config) { console.log(usage); return; }
  console.log(boundary);
  const terminal = Boolean(process.stdin.isTTY && process.stdout.isTTY);
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal, prompt: '> ' });
  const history = [];
  if (terminal) rl.prompt();
  try {
    for await (const line of rl) {
      const prompt = line.trim();
      if (prompt === '.exit') break;
      if (prompt.startsWith('/')) {
        console.error('Slash actions are not available in downstream-local chat.');
      } else if (prompt) {
        if (prompt.length > 8000) throw new Error('Prompt exceeded the 8000-character limit.');
        history.push({ role: 'user', content: prompt });
        const text = await ask(config, history);
        console.log(text);
        history.push({ role: 'assistant', content: text.slice(0, 8000) });
        if (history.length > 10) history.splice(0, 2);
      }
      if (terminal) rl.prompt();
    }
  } finally {
    rl.close();
  }
}

module.exports = { runDownstreamLocalChat: main };

if (require.main === module) main(process.argv.slice(2)).catch((error) => {
  console.error('Local chat stopped: ' + safeText(error.message));
  process.exitCode = 1;
});
