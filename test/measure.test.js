'use strict';
// Ajetaan: node --test test/
const test = require('node:test');
const assert = require('node:assert');
const { Detector, lengthMm, calibrate } = require('../www/measure.js');

// Toistettava satunnaisluku (mulberry32)
function rng(seed) {
  return () => {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function gauss(r) {
  return Math.sqrt(-2 * Math.log(r() + 1e-12)) * Math.cos(2 * Math.PI * r());
}

// Minimi-nykäysprofiilin kiihtyvyys: siirtymä D ajassa T
function minJerkAcc(D, T, t) {
  const s = t / T;
  return (D / (T * T)) * (60 * s - 180 * s * s + 120 * s * s * s);
}

// Simuloi: lepo, liike, lepo. Palauttaa näytteet.
function simulate({ D = 0.30, T = 1.0, hz = 60, noise = 0.03, bias = 0.12, biasDrift = 0.02,
  rest1 = 1.2, rest2 = 1.0, jitter = 0.002, seed = 1, sideD = 0.0 } = {}) {
  const r = rng(seed);
  const out = [];
  const total = rest1 + T + rest2;
  let t = 0;
  while (t < total) {
    const tm = t - rest1;
    let a = 0;
    let ay = 0;
    if (tm >= 0 && tm <= T) {
      a = minJerkAcc(D, T, tm);
      ay = minJerkAcc(sideD, T, tm);
    }
    const b = bias + biasDrift * (t / total);
    out.push({ t, ax: a + b + noise * gauss(r), ay: ay - 0.05 + noise * gauss(r) });
    t += 1 / hz + jitter * (r() - 0.5);
  }
  return out;
}

function run(samples, opts) {
  const d = new Detector(opts);
  const results = [];
  for (const s of samples) {
    const r = d.push(s);
    if (r) results.push(r);
  }
  return results;
}

test('mittaa 30 cm siirtymän 60 Hz:llä alle 5 mm virheellä', () => {
  const [r] = run(simulate({ D: 0.30 }));
  assert.ok(r && !r.error, 'tulos puuttuu');
  assert.ok(Math.abs(Math.abs(r.dx) - 0.30) < 0.005, `dx=${r.dx}`);
});

test('toimii molempiin suuntiin ja eri pituuksilla', () => {
  for (const D of [-0.25, 0.12, 0.5]) {
    const [r] = run(simulate({ D, T: 0.8 + Math.abs(D), seed: 7 }));
    assert.ok(r && !r.error);
    assert.ok(Math.abs(r.dx - D) < 0.008, `D=${D} dx=${r.dx}`);
  }
});

test('useampi mittaus peräkkäin', () => {
  const a = simulate({ D: 0.2, seed: 3 });
  const b = simulate({ D: 0.35, seed: 4 }).map((s) => ({ ...s, t: s.t + a[a.length - 1].t + 1 / 60 }));
  const rs = run(a.concat(b));
  assert.strictEqual(rs.length, 2);
  assert.ok(Math.abs(rs[0].dx - 0.2) < 0.006);
  assert.ok(Math.abs(rs[1].dx - 0.35) < 0.006);
});

test('virhetaso kohinaisella datalla (raportti)', () => {
  const errs = [];
  for (let seed = 1; seed <= 40; seed++) {
    const D = 0.1 + (seed % 5) * 0.1;
    const [r] = run(simulate({ D, T: 0.7 + D, seed, noise: 0.05, biasDrift: 0.05 }));
    assert.ok(r && !r.error, `seed ${seed}`);
    errs.push(Math.abs(r.dx - D) * 1000);
  }
  errs.sort((x, y) => x - y);
  const p95 = errs[Math.floor(errs.length * 0.95)];
  console.log(`  simuloitu virhe: mediaani ${errs[20].toFixed(1)} mm, p95 ${p95.toFixed(1)} mm`);
  assert.ok(p95 < 10);
});

test('pituus = siirtymä - leveys, kalibrointi', () => {
  assert.strictEqual(Math.round(lengthMm(0.375, 75)), 300);
  const k = calibrate(0.36, 75, 300); // mittari näyttää 15 mm liian vähän
  assert.ok(Math.abs(lengthMm(0.36, 75, k) - 300) < 1e-9);
});

test('liian pitkä liike hylätään', () => {
  const s = simulate({ D: 0, T: 7 }).map((x) => (x.t > 1.2 && x.t < 8.2
    ? { ...x, ax: x.ax + Math.sin(2 * Math.PI * 2 * x.t) } : x));
  const rs = run(s);
  assert.ok(rs[0] && rs[0].error);
});

test('natiivi 400 Hz: tarkempi ja riittävän nopea', () => {
  const errs = [];
  const t0 = Date.now();
  for (let seed = 1; seed <= 20; seed++) {
    const D = 0.1 + (seed % 5) * 0.1;
    const [r] = run(simulate({ D, T: 0.7 + D, hz: 400, seed, noise: 0.05, biasDrift: 0.05, jitter: 0.0002 }));
    assert.ok(r && !r.error, `seed ${seed}`);
    errs.push(Math.abs(r.dx - D) * 1000);
  }
  const ms = Date.now() - t0;
  errs.sort((x, y) => x - y);
  console.log(`  400 Hz: mediaani ${errs[10].toFixed(1)} mm, max ${errs[19].toFixed(1)} mm, ${ms} ms / 20 mittausta`);
  assert.ok(errs[19] < 8);
  assert.ok(ms < 5000);
});
