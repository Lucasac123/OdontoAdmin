import test from 'node:test';
import assert from 'node:assert/strict';
import {
  shouldAutoReloadForSwUpdate,
  shouldCheckForSwUpdate,
  createControllerChangeHandler,
} from './pwaUpdater';

test('shouldAutoReloadForSwUpdate allows first reload and enforces cooldown', () => {
  assert.equal(shouldAutoReloadForSwUpdate(100_000, 0), true);
  assert.equal(shouldAutoReloadForSwUpdate(105_000, 100_000, 15_000), false);
  assert.equal(shouldAutoReloadForSwUpdate(115_000, 100_000, 15_000), true);
});

test('shouldCheckForSwUpdate skips when offline and throttles rapid foreground checks', () => {
  assert.equal(shouldCheckForSwUpdate(100_000, 0, false), false);
  assert.equal(shouldCheckForSwUpdate(100_000, 0, true), true);
  assert.equal(shouldCheckForSwUpdate(110_000, 100_000, true, 30_000), false);
  assert.equal(shouldCheckForSwUpdate(130_000, 100_000, true, 30_000), true);
});

test('createControllerChangeHandler skips first-ever SW install without reloading', () => {
  let reloads = 0;
  const handler = createControllerChangeHandler({
    hadInitialController: false,
    reload: () => {
      reloads++;
    },
  });

  handler();
  assert.equal(reloads, 0);
});

test('createControllerChangeHandler reloads once when replacing an older SW', () => {
  let reloads = 0;
  let storedTs = 0;
  const handler = createControllerChangeHandler({
    hadInitialController: true,
    getNow: () => 200_000,
    getLastReloadMs: () => storedTs,
    setLastReloadMs: (ts) => {
      storedTs = ts;
    },
    reload: () => {
      reloads++;
    },
  });

  handler();
  handler();
  assert.equal(reloads, 1);
  assert.equal(storedTs, 200_000);
});
