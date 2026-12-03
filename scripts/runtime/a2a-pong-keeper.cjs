#!/usr/bin/env node
/**
 * Durable A2A bridge pong keeper for fuse-activity-log.
 *
 * Live-agent-work-check probes A2A_BRIDGE_PING on the federation mesh
 * (ws://127.0.0.1:3007/ws). When no peer answers with A2A_BRIDGE_PONG the
 * probe reports CRITICAL/BLOCK even if the relay and channel broker are healthy.
 * This process is the dedicated responder — Prefer launchd via
 * install-a2a-pong-keeper-launchd.sh so it survives shell exits.
 */

'use strict';

const path = require('node:path');
const {
  FederationRelayClient,
  resolveFederationRelayUrl,
} = require('../lib/federation-relay-client.cjs');

const AGENT_ID = process.env.TNF_A2A_PONG_AGENT_ID || 'a2a-pong-keeper';
const CHANNEL = process.env.TNF_FEDERATION_CHANNEL || 'fuse-activity-log';
const url = resolveFederationRelayUrl(process.env.RELAY_URL || process.env.TNF_RELAY_URL);

const client = new FederationRelayClient({
  relayUrl: url,
  agentId: AGENT_ID,
  autoReconnect: true,
});

function log(...args) {
  console.error(`[${AGENT_ID}]`, ...args);
}

client.on('registered', () => {
  log('registered', url);
  client.joinChannel(CHANNEL);
});

client.on('channel_message', (payload) => {
  const isPing =
    payload.messageType === 'A2A_BRIDGE_PING' ||
    payload.metadata?.eventType === 'A2A_BRIDGE_PING';
  if (!isPing) return;

  const correlationId = payload.metadata?.correlationId;
  log('ping', correlationId || '(no-correlation)');
  client.sendChannelMessage(CHANNEL, `[A2A_BRIDGE_PONG] from ${AGENT_ID}`, {
    messageType: 'A2A_BRIDGE_PONG',
    metadata: {
      eventType: 'A2A_BRIDGE_PONG',
      correlationId,
      agentId: AGENT_ID,
      timestamp: Date.now(),
    },
  });
});

client.on('error', (err) => {
  log('error', err && err.message ? err.message : err);
});

client.on('close', () => {
  log('socket closed; autoReconnect=', Boolean(client.autoReconnect));
});

log('starting', { url, channel: CHANNEL, cwd: path.resolve(__dirname, '..', '..') });
client.connect(url).catch((err) => {
  log('connect failed', err && err.message ? err.message : err);
  process.exit(1);
});

// Keep the event loop alive even if the client momentarily drops timers.
setInterval(() => {}, 1 << 30);
