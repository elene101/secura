const { setTimeout: wait } = require('node:timers/promises');

const DNS_ERRORS = new Set(['ENOTFOUND', 'EAI_AGAIN']);
const isDnsFailure = result => !result.up && DNS_ERRORS.has(result.reason);

// A DNS resolver can briefly fail even when the site is healthy. Spread
// retries over time rather than immediately querying the same resolver twice.
async function confirmFailure(initial, { probe, confirmPeer, isLive, sleep = wait }) {
  if (isDnsFailure(initial)) await sleep(5000);
  if (!isLive()) return null;

  let result = await probe();
  if (!isLive()) return null;
  if (result.up) return result;

  if (isDnsFailure(result)) {
    await sleep(10000);
    if (!isLive()) return null;
    result = await probe();
    if (!isLive()) return null;
    if (result.up) return result;
  }

  // Preserve the independent-region confirmation and normal outage behavior.
  const peer = await confirmPeer();
  if (!isLive()) return null;
  return peer?.up
    ? { ...result, reason: 'REGIONAL_DIFFERENCE', confirmation: 'regional' }
    : { ...result, confirmation: peer ? 'secondary' : 'primary' };
}

module.exports = { confirmFailure };
