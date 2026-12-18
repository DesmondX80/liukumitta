'use strict';
// Liukumitta: mittauslogiikka ilman selainriippuvuuksia (ajetaan myös Nodessa testeissä).
//
// Idea: puhelin makaa pinnalla. Oikea reuna asetetaan mitattavan välin vasempaan päähän,
// puhelin liu'utetaan oikealle, kunnes vasen reuna on välin oikeassa päässä.
//   puhelimen siirtymä = pituus + puhelimen leveys  =>  pituus = siirtymä - leveys
//
// Siirtymä lasketaan integroimalla x-akselin kiihtyvyys kahdesti. Drifti pidetään kurissa:
//  1. bias (nollataso) mitataan lepovaiheista ennen ja jälkeen liikkeen, ja sitä
//     interpoloidaan lineaarisesti liikkeen yli
//  2. nollanopeuskorjaus (ZUPT): nopeus on nolla lopussa, joten jäljelle jäänyt nopeus
//     on virhettä, ja se poistetaan lineaarisesti koko liikkeen ajalta.

(function (root) {
  const DEFAULTS = {
    restWindow: 0.30,   // s, lepoikkuna (keskihajonta lasketaan tästä)
    restStd: 0.10,      // m/s², alle tämän hajonnan puhelin on levossa
    restMin: 0.50,      // s, näin pitkä lepo ennen liikettä vaaditaan
    startThresh: 0.35,  // m/s², näin suuri poikkeama biasista käynnistää liikkeen
    preRoll: 0.15,      // s, liikkeen alusta otetaan mukaan näin paljon ennen kynnystä
    endRest: 0.35,      // s, näin pitkä lepo lopettaa liikkeen
    maxMove: 6.0,       // s, pidempi liike hylätään (drifti kasvaa liikaa)
  };

  function mean(arr, key) {
    let s = 0;
    for (const o of arr) s += o[key];
    return arr.length ? s / arr.length : 0;
  }

  function std(arr, key) {
    if (arr.length < 2) return Infinity;
    const m = mean(arr, key);
    let s = 0;
    for (const o of arr) s += (o[key] - m) ** 2;
    return Math.sqrt(s / (arr.length - 1));
  }

  // Laskee siirtymän liikejaksosta.
  // samples: [{t (s), ax, ay}] koko jakso, alku- ja loppulepo mukaan lukien
  // i0, i1: liikkeen alku- ja loppuindeksi; biasA/biasB: lepotasot ennen ja jälkeen.
  function integrate(samples, i0, i1, biasA, biasB) {
    const seg = samples.slice(i0, i1 + 1);
    const n = seg.length;
    if (n < 3) return null;
    const t0 = seg[0].t;
    const T = seg[n - 1].t - t0;
    if (T <= 0) return null;

    const ax = new Float64Array(n);
    const ay = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      const f = (seg[i].t - t0) / T;
      ax[i] = seg[i].ax - (biasA.ax + (biasB.ax - biasA.ax) * f);
      ay[i] = seg[i].ay - (biasA.ay + (biasB.ay - biasA.ay) * f);
    }

    // Nopeus (puolisuunnikassääntö)
    const vx = new Float64Array(n);
    const vy = new Float64Array(n);
    for (let i = 1; i < n; i++) {
      const dt = seg[i].t - seg[i - 1].t;
      vx[i] = vx[i - 1] + 0.5 * (ax[i] + ax[i - 1]) * dt;
      vy[i] = vy[i - 1] + 0.5 * (ay[i] + ay[i - 1]) * dt;
    }
    // ZUPT: loppunopeuden pitää olla nolla
    const vxEnd = vx[n - 1];
    const vyEnd = vy[n - 1];
    for (let i = 0; i < n; i++) {
      const f = (seg[i].t - t0) / T;
      vx[i] -= vxEnd * f;
      vy[i] -= vyEnd * f;
    }
    // Siirtymä
    let dx = 0;
    let dy = 0;
    let vmax = 0;
    for (let i = 1; i < n; i++) {
      const dt = seg[i].t - seg[i - 1].t;
      dx += 0.5 * (vx[i] + vx[i - 1]) * dt;
      dy += 0.5 * (vy[i] + vy[i - 1]) * dt;
      vmax = Math.max(vmax, Math.abs(vx[i]));
    }
    return {
      dx, dy, duration: T, vmax,
      residualV: vxEnd,           // ZUPT-korjauksen koko: iso arvo = epävarma mittaus
      rate: (n - 1) / T,
      trace: seg.map((s, i) => ({ t: s.t - t0, a: ax[i], v: vx[i] })),
    };
  }

  // Reaaliaikainen tunnistin: syötä näytteitä push()-metodilla.
  // Tilat: 'waiting' (odottaa lepoa) -> 'ready' (levossa) -> 'moving' -> 'ready' + tulos
  class Detector {
    constructor(opts = {}) {
      this.o = Object.assign({}, DEFAULTS, opts);
      this.reset();
    }

    reset() {
      this.state = 'waiting';
      this.buf = [];        // kaikki näytteet nykyisestä jaksosta
      this.restSince = null;
      this.biasA = null;
      this.moveStart = -1;
    }

    _window(dur) {
      const tEnd = this.buf[this.buf.length - 1].t;
      let i = this.buf.length - 1;
      while (i > 0 && tEnd - this.buf[i - 1].t <= dur) i--;
      return { i, w: this.buf.slice(i) };
    }

    _isRest(w) {
      return w.length >= 5 && std(w, 'ax') < this.o.restStd && std(w, 'ay') < this.o.restStd;
    }

    // Palauttaa tuloksen ({dx, ...}) kun liike päättyy, muuten null.
    // Virhetilanteessa palauttaa {error: '...'}.
    push(s) {
      const o = this.o;
      this.buf.push(s);
      const { w } = this._window(o.restWindow);
      const covered = w.length && (w[w.length - 1].t - w[0].t) >= o.restWindow * 0.8;
      const rest = covered && this._isRest(w);

      if (this.state === 'waiting' || this.state === 'ready') {
        if (rest) {
          if (this.restSince === null) this.restSince = w[0].t;
          if (s.t - this.restSince >= o.restMin) this.state = 'ready';
        } else if (this.state === 'waiting') {
          this.restSince = null;
        }

        if (this.state === 'ready') {
          // Bias = keskiarvo lepojaksosta ennen liikettä (ilman viimeisimpiä näytteitä).
          const restPart = this.buf.filter((x) => x.t >= this.restSince && x.t <= s.t - 0.05);
          if (restPart.length >= 5) {
            const b = { ax: mean(restPart, 'ax'), ay: mean(restPart, 'ay') };
            if (Math.abs(s.ax - b.ax) > o.startThresh || Math.abs(s.ay - b.ay) > o.startThresh) {
              this.biasA = b;
              this.state = 'moving';
              let k = this.buf.length - 1;
              while (k > 0 && s.t - this.buf[k - 1].t <= o.preRoll) k--;
              this.moveStart = k;
              return null;
            }
          }
          // Pidetään puskuri kohtuullisena levossa ollessa
          const keepFrom = s.t - Math.max(3, o.restMin + 1);
          if (this.buf[0].t < keepFrom) {
            const cut = this.buf.findIndex((x) => x.t >= keepFrom);
            this.buf = this.buf.slice(cut);
            if (this.restSince < this.buf[0].t) this.restSince = this.buf[0].t;
          }
        } else if (this.buf.length > 600) {
          this.buf = this.buf.slice(-300);
        }
        return null;
      }

      // state === 'moving'
      const moveT = s.t - this.buf[this.moveStart].t;
      if (moveT > o.maxMove) {
        this.reset();
        return { error: 'Liike kesti liian kauan. Liu\'uta yhdellä nopealla vedolla.' };
      }
      // Liike päättyy, kun loppulepo on kestänyt endRest sekuntia
      const { i: ei, w: ew } = this._window(o.endRest);
      const endCovered = ew.length && (ew[ew.length - 1].t - ew[0].t) >= o.endRest * 0.8;
      if (endCovered && ei > this.moveStart + 3 && this._isRest(ew)) {
        // Loppubias ikkunan jälkimmäisestä puoliskosta: alkupuolella voi olla vielä
        // liikkeen hiipuvaa jarrutusta, joka vääristäisi nollatasoa.
        const tail = ew.slice(Math.floor(ew.length / 2));
        const biasB = { ax: mean(tail, 'ax'), ay: mean(tail, 'ay') };
        // Integroidaan loppulevon loppuun asti: liikkeen hiipuva häntä jää mukaan,
        // ja levon osuus ei biasin poiston jälkeen lisää siirtymää.
        const res = integrate(this.buf, this.moveStart, this.buf.length - 1, this.biasA, biasB);
        const after = this.buf.slice(ei);
        this.buf = after;
        this.state = 'ready';
        this.restSince = after[0].t;
        this.moveStart = -1;
        return res || { error: 'Liian vähän näytteitä.' };
      }
      return null;
    }
  }

  // Muuntaa raakasiirtymän mitaksi.
  // dispM: siirtymä metreinä, widthMm: puhelimen leveys, scale: kalibrointikerroin
  function lengthMm(dispM, widthMm, scale = 1) {
    return Math.abs(dispM) * 1000 * scale - widthMm;
  }

  // Kalibrointi: tunnettu pituus trueMm, mitattu raakasiirtymä dispM -> uusi kerroin
  function calibrate(dispM, widthMm, trueMm) {
    return (trueMm + widthMm) / (Math.abs(dispM) * 1000);
  }

  const api = { DEFAULTS, Detector, integrate, lengthMm, calibrate, mean, std };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Liukumitta = api;
})(typeof self !== 'undefined' ? self : this);
