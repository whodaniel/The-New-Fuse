#!/usr/bin/env node
/**
 * Regression gate for Voice Beam Default-OFF + Whisper Noise Suppression (D24).
 *
 * Prevents regressions where boot/CLI launchers flip VOICE_RESPONSE_AUDIO_DEFAULT_ON
 * back to '1', or where Whisper silence hallucinations bypass stream_watch.py /
 * voice_server.py and hijack live operator terminals.
 */

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const REPO = path.resolve(__dirname, '..', '..');
const { RULES } = require('./check-operator-terminal-inviolability.cjs');

test('D24 voice-beam-default-on rule blocks default-ON literals and allows default-OFF', () => {
  const rule = RULES.find((r) => r.id === 'voice-beam-default-on');
  assert.ok(rule, 'voice-beam-default-on rule must be registered in D24');

  const badJs = "VOICE_RESPONSE_AUDIO_DEFAULT_ON: process.env.VOICE_RESPONSE_AUDIO_DEFAULT_ON || '1',";
  const badSh = 'export VOICE_RESPONSE_AUDIO_DEFAULT_ON="${VOICE_RESPONSE_AUDIO_DEFAULT_ON:-1}"';
  const goodJs = "VOICE_RESPONSE_AUDIO_DEFAULT_ON: process.env.VOICE_RESPONSE_AUDIO_DEFAULT_ON || '0',";
  const goodSh = 'export VOICE_RESPONSE_AUDIO_DEFAULT_ON="${VOICE_RESPONSE_AUDIO_DEFAULT_ON:-0}"';
  const commentOnly = '# Set VOICE_RESPONSE_AUDIO_DEFAULT_ON=1 to opt in';

  assert.equal(rule.matches(badJs).length, 1);
  assert.equal(rule.matches(badSh).length, 1);
  assert.equal(rule.matches(goodJs).length, 0);
  assert.equal(rule.matches(goodSh).length, 0);
  assert.equal(rule.matches(commentOnly).length, 0);
});

test('all canonical boot and CLI voice launchers enforce VOICE_RESPONSE_AUDIO_DEFAULT_ON default 0', () => {
  const rule = RULES.find((r) => r.id === 'voice-beam-default-on');
  const files = [
    'packages/tnf-cli/src/boot/pipeline.ts',
    'packages/tnf-cli/src/cli.ts',
    'scripts/system/tnf-voice-kws-boot.sh',
    'scripts/system/voice-beam-watchdog.sh',
    'scripts/tnf-onboard.cjs',
  ];
  for (const rel of files) {
    const abs = path.join(REPO, rel);
    assert.ok(fs.existsSync(abs), `expected launcher to exist: ${rel}`);
    const content = fs.readFileSync(abs, 'utf8');
    const hits = rule.matches(content);
    assert.deepEqual(hits, [], `${rel} must default VOICE_RESPONSE_AUDIO_DEFAULT_ON to 0`);
  }
});

test('voice_user_tag.py single-source noise filter suppresses Whisper hallucinations, stage directions, and repeat loops', () => {
  const pyCode = [
    'import json, sys',
    `sys.path.insert(0, ${JSON.stringify(path.join(REPO, 'scripts', 'system'))})`,
    'import voice_user_tag as v',
    'v._RECENT_SHORT_PHRASES.clear()',
    'out = {',
    '  "other_one": v.is_noise_transcript("And the other one."),',
    '  "new_one": v.is_noise_transcript("And the new one."),',
    '  "stage_dir": v.is_noise_transcript("(clears throat)."),',
    '  "bracket_dir": v.is_noise_transcript("[Blank_Audio]"),',
    '  "stutter": v.is_noise_transcript("Oh, no, no, no, no, no, no, no, no!"),',
    '  "real_prompt": v.is_noise_transcript("Please check the codebase and run tests"),',
    '  "repeat_1": v.is_noise_transcript("check the build status", track_repeats=True),',
    '  "repeat_2": v.is_noise_transcript("check the build status", track_repeats=True),',
    '  "repeat_3": v.is_noise_transcript("check the build status", track_repeats=True),',
    '  "intervening": v.is_noise_transcript("deploy the updated relay now", track_repeats=True),',
    '  "repeat_reset": v.is_noise_transcript("check the build status", track_repeats=True),',
    '}',
    'print(json.dumps(out))',
  ].join('\n');

  const res = spawnSync('python3', ['-c', pyCode], { encoding: 'utf8' });
  assert.equal(res.status, 0, `python3 check failed: ${res.stderr}`);
  const out = JSON.parse(res.stdout);
  assert.equal(out.other_one, true);
  assert.equal(out.new_one, true);
  assert.equal(out.stage_dir, true);
  assert.equal(out.bracket_dir, true);
  assert.equal(out.stutter, true);
  assert.equal(out.real_prompt, false);
  assert.equal(out.repeat_1, false);
  assert.equal(out.repeat_2, false);
  assert.equal(out.repeat_3, true, '3rd consecutive identical short phrase must trip circuit breaker');
  assert.equal(out.intervening, false);
  assert.equal(out.repeat_reset, false, 'distinct intervening speech must reset repeat breaker');
});
