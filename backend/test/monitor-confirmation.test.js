const assert = require('node:assert/strict');
const { test } = require('node:test');
const { confirmFailure } = require('../src/services/monitor-confirmation');

const up = { up: true, reason: null, status: 200 };
const dns = { up: false, reason: 'ENOTFOUND', status: 0 };
const temporaryDns = { up: false, reason: 'EAI_AGAIN', status: 0 };
const http = { up: false, reason: 'HTTP 503', status: 503 };

function fixture(results, { peer = null, live = () => true } = {}) {
  const events = [];
  return {
    events,
    options: {
      sleep: async ms => { events.push(ms); },
      probe: async () => {
        events.push('probe');
        assert.ok(results.length, 'unexpected extra probe');
        return results.shift();
      },
      confirmPeer: async () => { events.push('peer'); return peer; },
      isLive: live
    }
  };
}

test('a transient DNS failure recovers without confirming an outage', async () => {
  const { events, options } = fixture([up]);
  assert.equal(await confirmFailure(dns, options), up);
  assert.deepEqual(events, [5000, 'probe']);
});

test('a second DNS failure receives another delayed retry', async () => {
  const { events, options } = fixture([dns, up]);
  assert.equal(await confirmFailure(temporaryDns, options), up);
  assert.deepEqual(events, [5000, 'probe', 10000, 'probe']);
});

test('persistent DNS failure still confirms a genuine outage', async () => {
  const { events, options } = fixture([temporaryDns, dns]);
  assert.deepEqual(await confirmFailure(dns, options), { ...dns, confirmation: 'primary' });
  assert.deepEqual(events, [5000, 'probe', 10000, 'probe', 'peer']);
});

test('an independent healthy region prevents a global outage alert', async () => {
  const { options } = fixture([dns, dns], { peer: up });
  assert.deepEqual(await confirmFailure(dns, options), { ...dns, reason: 'REGIONAL_DIFFERENCE', confirmation: 'regional' });
});

test('an independent failing region confirms an outage', async () => {
  const { options } = fixture([dns, dns], { peer: dns });
  assert.deepEqual(await confirmFailure(dns, options), { ...dns, confirmation: 'secondary' });
});

test('HTTP-only failures retain the immediate confirmation behavior', async () => {
  const { events, options } = fixture([http]);
  assert.deepEqual(await confirmFailure(http, options), { ...http, confirmation: 'primary' });
  assert.deepEqual(events, ['probe', 'peer']);
});

test('DNS errors that first occur during the normal retry are also delayed', async () => {
  const { events, options } = fixture([dns, up]);
  assert.equal(await confirmFailure(http, options), up);
  assert.deepEqual(events, ['probe', 10000, 'probe']);
});

test('pausing or removing a monitor during DNS backoff cancels remaining probes', async () => {
  let active = true;
  const { events, options } = fixture([], { live: () => active });
  options.sleep = async ms => { events.push(ms); active = false; };
  assert.equal(await confirmFailure(dns, options), null);
  assert.deepEqual(events, [5000]);
});
