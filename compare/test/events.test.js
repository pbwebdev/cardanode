import test from 'node:test';
import assert from 'node:assert/strict';
import { detectEvents } from '../src/lib/events.js';

const s = (ts, uptime_s, version) => ({ ts, uptime_s, version });

test('uptime drop is a restart, version change is an upgrade', () => {
  const ev = detectEvents('amaru', { uptime_s: 500, version: '1.0' }, [
    s(10, 800, '1.0'), s(20, 100, '1.0'), s(30, 400, '1.1'), s(40, 700, '1.1'),
  ]);
  assert.deepEqual(ev, [
    { label: 'amaru', ts: 20, kind: 'restart', version: null },
    { label: 'amaru', ts: 30, kind: 'upgrade', version: '1.1' },
  ]);
});

test('restart across a batch boundary uses the context before the window', () => {
  const ev = detectEvents('classic', { uptime_s: 9000, version: '10.5.1' }, [s(100, 50, '10.5.1')]);
  assert.equal(ev.length, 1);
  assert.equal(ev[0].kind, 'restart');
});

test('upgrade across a batch boundary', () => {
  const ev = detectEvents('classic', { uptime_s: 100, version: '10.5.1' }, [s(100, 400, '10.6.0')]);
  assert.deepEqual(ev, [{ label: 'classic', ts: 100, kind: 'upgrade', version: '10.6.0' }]);
});

test('no context means no events for the first sample', () => {
  assert.deepEqual(detectEvents('amaru', { uptime_s: null, version: null }, [s(1, 5, '1.0')]), []);
});

test('null uptime or version is skipped and keeps the last known value', () => {
  const ev = detectEvents('amaru', { uptime_s: 500, version: '1.0' }, [s(1, null, null), s(2, 600, null), s(3, 20, '1.0')]);
  assert.deepEqual(ev, [{ label: 'amaru', ts: 3, kind: 'restart', version: null }]);
});

test('equal uptime is not a restart; unordered input is sorted', () => {
  assert.deepEqual(detectEvents('amaru', { uptime_s: 500, version: null }, [s(1, 500, null)]), []);
  const ev = detectEvents('amaru', { uptime_s: 0, version: null }, [s(20, 10, null), s(10, 500, null)]);
  assert.deepEqual(ev.map((e) => e.ts), [20]);
});
