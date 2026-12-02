'use strict';
// Bestandsvergrendeling voor projecten op een gedeelde (NAS-)map.
// Naast "project.ontruiming" komt een "project.ontruiming.lock" met daarin wie
// het project open heeft. De lock wordt met een exclusieve create aangemaakt
// (werkt ook over SMB) en elke minuut ververst ("hartslag"). Een lock waarvan
// de hartslag ouder is dan STALE_MS geldt als verlaten (pc gecrasht of in slaap).

const fs = require('fs');
const os = require('os');
const crypto = require('crypto');

const HEARTBEAT_MS = 60 * 1000;
const STALE_MS = 10 * 60 * 1000;

function lockPathFor(file) {
  return file + '.lock';
}

function readLock(file) {
  try {
    const txt = fs.readFileSync(lockPathFor(file), 'utf8');
    return JSON.parse(txt);
  } catch (e) {
    if (e.code === 'ENOENT') return null;
    // Onleesbare/halve lock: behandel als verlaten lock.
    return { user: '?', computer: '?', since: 0, heartbeat: 0, token: 'corrupt' };
  }
}

function isStale(info, now = Date.now()) {
  return !info || !info.heartbeat || now - info.heartbeat > STALE_MS;
}

class LockManager {
  constructor({ userName, computerName } = {}) {
    this.userName = userName || os.userInfo().username;
    this.computerName = computerName || os.hostname();
    this.held = new Map(); // file -> token
    this.timer = null;
    this.onLost = null; // callback(file, info)
  }

  _payload(token, since) {
    const now = Date.now();
    return JSON.stringify({
      user: this.userName,
      computer: this.computerName,
      since: since || now,
      heartbeat: now,
      token,
      app: 'ontruimingsplattegrond',
    });
  }

  /**
   * Probeert een project te vergrendelen.
   * @returns {{status:'ok'}|{status:'locked'|'stale', info}}
   */
  acquire(file, { force = false } = {}) {
    const lp = lockPathFor(file);
    const token = crypto.randomUUID();
    if (!force) {
      try {
        fs.writeFileSync(lp, this._payload(token), { flag: 'wx' });
        this.held.set(file, { token, since: Date.now() });
        this._ensureTimer();
        return { status: 'ok' };
      } catch (e) {
        if (e.code !== 'EEXIST') throw e;
      }
      const info = readLock(file);
      if (info && info.user === this.userName && info.computer === this.computerName) {
        // Eigen lock (bijv. na een crash): gewoon overnemen.
        return this.acquire(file, { force: true });
      }
      if (!info) return this.acquire(file); // net vrijgegeven
      return { status: isStale(info) ? 'stale' : 'locked', info };
    }
    fs.writeFileSync(lp, this._payload(token));
    this.held.set(file, { token, since: Date.now() });
    this._ensureTimer();
    return { status: 'ok' };
  }

  /** Controleert of wij de lock nog hebben (iemand kan hem hebben overgenomen). */
  stillHeld(file) {
    const h = this.held.get(file);
    if (!h) return false;
    const info = readLock(file);
    return !!info && info.token === h.token;
  }

  heartbeat() {
    for (const [file, h] of this.held) {
      try {
        if (!this.stillHeld(file)) {
          this.held.delete(file);
          if (this.onLost) this.onLost(file, readLock(file));
          continue;
        }
        fs.writeFileSync(lockPathFor(file), this._payload(h.token, h.since));
      } catch (e) {
        // NAS tijdelijk onbereikbaar: volgende keer opnieuw proberen.
      }
    }
    if (this.held.size === 0) this._stopTimer();
  }

  release(file) {
    const h = this.held.get(file);
    if (!h) return;
    this.held.delete(file);
    try {
      const info = readLock(file);
      if (info && info.token === h.token) fs.unlinkSync(lockPathFor(file));
    } catch (e) { /* negeren */ }
    if (this.held.size === 0) this._stopTimer();
  }

  releaseAll() {
    for (const file of [...this.held.keys()]) this.release(file);
  }

  _ensureTimer() {
    if (!this.timer) {
      this.timer = setInterval(() => this.heartbeat(), HEARTBEAT_MS);
      if (this.timer.unref) this.timer.unref();
    }
  }

  _stopTimer() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }
}

module.exports = { LockManager, readLock, isStale, lockPathFor, STALE_MS, HEARTBEAT_MS };
