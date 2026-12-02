'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { LockManager, lockPathFor, STALE_MS } = require('../src/main/lock');

function tmpFile() {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'lock-'));
  const f = path.join(d, 'project.ontruiming');
  fs.writeFileSync(f, '{}');
  return f;
}

test('tweede gebruiker krijgt "locked" en kan alleen-lezen openen', () => {
  const f = tmpFile();
  const a = new LockManager({ userName: 'anna', computerName: 'PC1' });
  const b = new LockManager({ userName: 'bert', computerName: 'PC2' });
  assert.equal(a.acquire(f).status, 'ok');
  const r = b.acquire(f);
  assert.equal(r.status, 'locked');
  assert.equal(r.info.user, 'anna');
  a.release(f);
  assert.equal(fs.existsSync(lockPathFor(f)), false);
  assert.equal(b.acquire(f).status, 'ok');
  b.releaseAll();
});

test('verlaten lock wordt als "stale" gemeld en kan worden overgenomen', () => {
  const f = tmpFile();
  const a = new LockManager({ userName: 'anna', computerName: 'PC1' });
  a.acquire(f);
  const info = JSON.parse(fs.readFileSync(lockPathFor(f)));
  info.heartbeat = Date.now() - STALE_MS - 1000;
  fs.writeFileSync(lockPathFor(f), JSON.stringify(info));
  const b = new LockManager({ userName: 'bert', computerName: 'PC2' });
  assert.equal(b.acquire(f).status, 'stale');
  assert.equal(b.acquire(f, { force: true }).status, 'ok');
  // anna merkt dat de lock kwijt is
  let lost = null;
  a.onLost = (file, i) => { lost = i; };
  a.heartbeat();
  assert.equal(lost.user, 'bert');
  assert.equal(a.stillHeld(f), false);
  // anna's release mag bert's lock niet verwijderen
  a.release(f);
  assert.equal(fs.existsSync(lockPathFor(f)), true);
  b.releaseAll();
});

test('eigen lock (na crash) wordt stil overgenomen', () => {
  const f = tmpFile();
  const a1 = new LockManager({ userName: 'anna', computerName: 'PC1' });
  a1.acquire(f);
  const a2 = new LockManager({ userName: 'anna', computerName: 'PC1' });
  assert.equal(a2.acquire(f).status, 'ok');
  a2.releaseAll();
});
