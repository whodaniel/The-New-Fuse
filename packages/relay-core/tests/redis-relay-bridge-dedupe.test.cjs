const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');

const { RedisRelayBridge } = require('../dist/redis-relay-bridge.js');
const { createTNFEnvelope } = require('../dist/protocol/tnf-envelope.js');

test('RedisRelayBridge.subscribeToAgent delivers each egress message once across reconnects without leaking listeners', async () => {
  const bridge = new RedisRelayBridge({ redisUrl: 'redis://127.0.0.1:6379' });
  const fakeSubscriber = new EventEmitter();
  const subscribeCalls = [];
  const unsubscribeCalls = [];
  fakeSubscriber.subscribe = async (channel) => {
    subscribeCalls.push(channel);
  };
  fakeSubscriber.unsubscribe = async (channel) => {
    unsubscribeCalls.push(channel);
  };
  fakeSubscriber.quit = async () => {};

  bridge.redisSubscriber = fakeSubscriber;
  bridge.subscriberListenerAttached = false;
  bridge.agentSubscriptions.clear();
  bridge.ensureSubscriberListener();

  const deliveredA = [];
  const deliveredB = [];

  await bridge.subscribeToAgent('agent-1', (env) => deliveredA.push(env.id));
  await bridge.subscribeToAgent('agent-1', (env) => deliveredB.push(env.id));
  await bridge.subscribeToAgent('agent-1', (env) => deliveredB.push(env.id));

  assert.equal(fakeSubscriber.listenerCount('message'), 1);
  assert.deepEqual(subscribeCalls, ['tnf:bus:egress:agent-1']);

  const env1 = createTNFEnvelope(
    'event',
    { agentId: 'sender-1', role: 'worker' },
    { agentId: 'agent-1' },
    { content: 'hello once' }
  );
  fakeSubscriber.emit('message', 'tnf:bus:egress:agent-1', JSON.stringify(env1));

  assert.equal(deliveredA.length, 0);
  assert.deepEqual(deliveredB, [env1.id]);

  await bridge.unsubscribeFromAgent('agent-1');
  assert.deepEqual(unsubscribeCalls, ['tnf:bus:egress:agent-1']);
  fakeSubscriber.emit('message', 'tnf:bus:egress:agent-1', JSON.stringify(env1));
  assert.deepEqual(deliveredB, [env1.id]);

  await bridge.subscribeToAgent('agent-1', (env) => deliveredA.push(env.id));
  assert.equal(fakeSubscriber.listenerCount('message'), 1);
  assert.deepEqual(subscribeCalls, ['tnf:bus:egress:agent-1', 'tnf:bus:egress:agent-1']);
});
