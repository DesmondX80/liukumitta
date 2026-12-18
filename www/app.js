'use strict';
/* global Liukumitta */
(function () {
  const $ = (id) => document.getElementById(id);
  const { Detector, lengthMm, calibrate } = Liukumitta;

  // --- Asetukset (localStorage voi puuttua tai heittää virheen) ---
  const DEFAULT_SETTINGS = { width: 75, scale: 1, axis: 'x', beep: true };
  function loadSettings() {
    try {
      return Object.assign({}, DEFAULT_SETTINGS, JSON.parse(localStorage.getItem('liukumitta') || '{}'));
    } catch (e) { return Object.assign({}, DEFAULT_SETTINGS); }
  }
  function saveSettings() {
    try { localStorage.setItem('liukumitta', JSON.stringify(settings)); } catch (e) { /* ei tallennusta */ }
  }
  let settings = loadSettings();

  let detector = new Detector();
  let last = null;          // viimeisin onnistunut mittaus
  let sampleCount = 0;
  let wakeLock = null;
  let audio = null;

  // --- Anturi ---
  // Sovelluksessa (Android) natiivi Accel-plugin suurella taajuudella, selaimessa devicemotion.
  const Cap = window.Capacitor;
  const isNative = !!(Cap && Cap.isNativePlatform && Cap.isNativePlatform());
  const Accel = isNative ? Cap.registerPlugin('Accel') : null;
  let sensorInfo = '';

  function feed(t, x, y) {
    const main = settings.axis === 'y' ? y : x;
    const side = settings.axis === 'y' ? x : y;
    const res = detector.push({ t, ax: main, ay: side });
    sampleCount++;
    if (res) onResult(res);
  }

  function onMotion(e) {
    // Raaka kiihtyvyys painovoiman kanssa: tasaisella pinnalla painovoima on vakio-offset,
    // jonka bias-korjaus poistaa. Varalla painovoimaton kiihtyvyys.
    const a = e.accelerationIncludingGravity && e.accelerationIncludingGravity.x != null
      ? e.accelerationIncludingGravity : e.acceleration;
    if (!a || a.x == null) return;
    feed(e.timeStamp / 1000, a.x, a.y);
    updateStatus();
  }

  function onNativeSamples(d) {
    for (let i = 0; i < d.t.length; i++) feed(d.t[i], d.x[i], d.y[i]);
    updateStatus();
  }

  async function startNative() {
    const info = await Accel.info();
    if (!info.available) throw new Error('Laitteessa ei ole kiihtyvyysanturia.');
    sensorInfo = `${info.name}, max ${Math.round(info.maxRateHz)} Hz`;
    await Accel.addListener('samples', onNativeSamples);
    await Accel.addListener('paused', () => { detector.reset(); });
    await Accel.start();
    // Paluu taustalta: anturi käyntiin uudelleen
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') { detector.reset(); Accel.start(); }
    });
  }

  let shownState = '';
  function updateStatus() {
    const st = detector.state;
    if (st === shownState) return;
    shownState = st;
    const el = $('status');
    el.className = 'status ' + st;
    el.textContent = { waiting: 'Pidä paikallaan…', ready: 'Liu\'uta →', moving: 'Mitataan…' }[st];
    if (st === 'ready' && settings.beep) beep(880, 0.06);
  }

  function onResult(res) {
    if (res.error) {
      showError(res.error);
      return;
    }
    const mm = lengthMm(res.dx, settings.width, settings.scale);
    const sideMm = Math.abs(res.dy) * 1000;
    last = res;
    renderResult(mm);
    const warns = [];
    if (mm < 0) warns.push('Siirtymä on pienempi kuin puhelimen leveys.');
    if (sideMm > 15) warns.push(`Sivuttaisliikettä ${sideMm.toFixed(0)} mm – liu'uta suoremmin.`);
    if (Math.abs(res.residualV) > 0.05) warns.push('Epävarma mittaus (drifti suuri).');
    $('details').innerHTML =
      `siirtymä ${(Math.abs(res.dx) * 1000).toFixed(0)} mm · ${res.duration.toFixed(1)} s · ` +
      `${res.rate.toFixed(0)} Hz` + (sensorInfo ? `<br>${sensorInfo}` : '') + warns.map((w) => `<br><span class="warn">${w}</span>`).join('');
    addHistory(mm, warns.length > 0);
    plot(res.trace);
    if (settings.beep) beep(1320, 0.12);
  }

  function renderResult(mm) {
    const cm = mm / 10;
    $('result').innerHTML = `${cm.toFixed(1)} <small>cm</small>`;
  }

  function showError(msg) {
    const el = $('status');
    el.className = 'status error';
    el.textContent = msg;
    shownState = 'error';
    setTimeout(() => { shownState = ''; updateStatus(); }, 2500);
  }

  function addHistory(mm, uncertain) {
    const li = document.createElement('li');
    const time = new Date().toLocaleTimeString('fi-FI', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
    li.innerHTML = `<span>${(mm / 10).toFixed(1)} cm${uncertain ? ' ⚠︎' : ''}</span><span>${time}</span>`;
    $('history').prepend(li);
    while ($('history').children.length > 20) $('history').lastChild.remove();
  }

  // --- Kuvaaja: kiihtyvyys (keltainen) ja nopeus (vihreä) ---
  function plot(trace) {
    const c = $('plot');
    const ctx = c.getContext('2d');
    const W = c.width; const H = c.height;
    ctx.clearRect(0, 0, W, H);
    if (!trace || trace.length < 2) return;
    const T = trace[trace.length - 1].t || 1;
    const amax = Math.max(0.5, ...trace.map((p) => Math.abs(p.a)));
    const vmax = Math.max(0.05, ...trace.map((p) => Math.abs(p.v)));
    ctx.strokeStyle = '#333a45';
    ctx.beginPath(); ctx.moveTo(0, H / 2); ctx.lineTo(W, H / 2); ctx.stroke();
    const line = (key, max, color) => {
      ctx.strokeStyle = color; ctx.lineWidth = 2; ctx.beginPath();
      trace.forEach((p, i) => {
        const x = (p.t / T) * W;
        const y = H / 2 - (p[key] / max) * (H / 2 - 6);
        if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y);
      });
      ctx.stroke();
    };
    line('a', amax, '#f5c518');
    line('v', vmax, '#3ccf7a');
  }

  // --- Ääni ---
  function beep(freq, dur) {
    try {
      audio = audio || new (window.AudioContext || window.webkitAudioContext)();
      const o = audio.createOscillator(); const g = audio.createGain();
      o.frequency.value = freq; g.gain.value = 0.08;
      o.connect(g); g.connect(audio.destination);
      o.start(); o.stop(audio.currentTime + dur);
    } catch (e) { /* ei ääntä */ }
  }

  // --- Käynnistys ---
  async function start() {
    try {
      if (isNative) {
        await startNative();
      } else {
        if (typeof DeviceMotionEvent === 'undefined') throw new Error('Laitteessa ei ole liikeanturia.');
        if (typeof DeviceMotionEvent.requestPermission === 'function') {
          const p = await DeviceMotionEvent.requestPermission(); // iOS
          if (p !== 'granted') throw new Error('Liikeanturin lupa evättiin.');
        }
        window.addEventListener('devicemotion', onMotion);
      }
    } catch (e) {
      alert(e.message || e);
      return;
    }
    beep(0, 0.01); // avaa äänikontekstin käyttäjän painalluksella
    $('intro').hidden = true;
    $('live').hidden = false;
    if (!isNative) {
      try { wakeLock = await navigator.wakeLock.request('screen'); } catch (e) { /* ei tukea */ }
    }
    setTimeout(() => {
      if (!sampleCount) showError('Anturidataa ei tule. Avaa sivu HTTPS-osoitteesta puhelimella.');
    }, 2000);
  }

  document.addEventListener('visibilitychange', async () => {
    if (document.visibilityState === 'visible' && wakeLock !== null) {
      try { wakeLock = await navigator.wakeLock.request('screen'); } catch (e) { /* */ }
    }
  });

  // --- Asetusdialogi ---
  $('settingsBtn').addEventListener('click', () => {
    $('width').value = settings.width;
    $('scale').value = settings.scale;
    $('axis').value = settings.axis;
    $('beep').checked = settings.beep;
    $('settings').showModal();
  });
  $('saveSettings').addEventListener('click', () => {
    const w = parseFloat($('width').value);
    const s = parseFloat($('scale').value);
    if (w > 0) settings.width = w;
    if (s > 0) settings.scale = s;
    if (settings.axis !== $('axis').value) { settings.axis = $('axis').value; detector = new Detector(); }
    settings.beep = $('beep').checked;
    saveSettings();
  });

  // --- Kalibrointi ---
  $('calibBtn').addEventListener('click', () => {
    if (!last) { showError('Tee ensin mittaus tunnetulla pituudella.'); return; }
    $('trueLen').value = '';
    $('calib').showModal();
  });
  $('doCalib').addEventListener('click', () => {
    const trueMm = parseFloat($('trueLen').value);
    if (!(trueMm > 0) || !last) return;
    settings.scale = calibrate(last.dx, settings.width, trueMm);
    saveSettings();
    renderResult(lengthMm(last.dx, settings.width, settings.scale));
    $('details').textContent = `Kalibrointikerroin nyt ${settings.scale.toFixed(3)}`;
  });

  $('startBtn').addEventListener('click', start);

  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }
})();
