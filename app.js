'use strict';

/* ---------- Hjelpere ---------- */
const NOKKEL = 'snuslogg.v1';
const DAG = 864e5;
const $ = (s, r = document) => r.querySelector(s);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pad = n => String(n).padStart(2, '0');
const dagKey = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const mndKey = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
const dagNr = d => Math.round(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / DAG);
const dagStart = d => new Date(d.getFullYear(), d.getMonth(), d.getDate());
const plussDager = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
const tall = (n, des = 1) => n.toLocaleString('nb-NO', { minimumFractionDigits: des, maximumFractionDigits: des });
const kr = n => Math.round(n).toLocaleString('nb-NO') + ' kr';
const kl = t => new Date(t).toLocaleTimeString('nb-NO', { hour: '2-digit', minute: '2-digit' });
const mndNavn = (y, m) => new Date(y, m, 1).toLocaleDateString('nb-NO', { month: 'long' });
const datoKort = d => d.toLocaleDateString('nb-NO', { weekday: 'short', day: 'numeric', month: 'short' });
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const lokalDatoTid = d => `${dagKey(d)}T${pad(d.getHours())}:${pad(d.getMinutes())}`;

function varighet(ms) {
  const min = Math.floor(ms / 60000);
  if (min < 1) return 'under 1 min';
  if (min < 60) return `${min} min`;
  const t = Math.floor(min / 60);
  if (t < 24) return `${t} t ${min % 60} min`;
  return `${Math.floor(t / 24)} d ${t % 24} t`;
}

/* ---------- Data (localStorage) ---------- */
// snus: tidspunkter (ms), sortert. kjop: {id, t, antall, pris (totalt), sted}.
// kvoter: dagskvote per måned ("2026-12": 8). sett: siste måned det er gjort opp for.
function tom() { return { v: 1, snus: [], kjop: [], kvoter: {}, sett: null }; }

function vask(d) {
  if (!d || d.v !== 1 || !Array.isArray(d.snus) || !Array.isArray(d.kjop)) return null;
  const kvoter = {};
  for (const [k, v] of Object.entries(d.kvoter || {})) {
    if (/^\d{4}-\d{2}$/.test(k) && Number.isFinite(v) && v >= 0) kvoter[k] = Math.round(v);
  }
  return {
    v: 1,
    snus: d.snus.filter(Number.isFinite).sort((a, b) => a - b),
    kjop: d.kjop.filter(k => k && Number.isFinite(k.t)).map(k => ({
      id: String(k.id || uid()), t: k.t,
      antall: Math.max(1, Math.round(+k.antall || 1)),
      pris: Math.max(0, +k.pris || 0),
      sted: String(k.sted || '').slice(0, 80),
    })).sort((a, b) => a.t - b.t),
    kvoter,
    sett: /^\d{4}-\d{2}$/.test(d.sett) ? d.sett : null,
  };
}

function les() {
  try { return vask(JSON.parse(localStorage.getItem(NOKKEL))) || tom(); } catch { return tom(); }
}
function lagre() {
  try { localStorage.setItem(NOKKEL, JSON.stringify(S)); }
  catch { toast('Klarte ikke å lagre – er lagringen full eller slått av?'); }
}

let S = les();
let fane = 'hjem';
let sisteLagtTil = null;

/* ---------- Beregninger ---------- */
function perDag() {
  const m = new Map();
  for (const t of S.snus) { const k = dagKey(new Date(t)); m.set(k, (m.get(k) || 0) + 1); }
  return m;
}

function kvoteFor(mk) {
  let funnet = null;
  for (const k of Object.keys(S.kvoter).sort()) if (k <= mk) funnet = S.kvoter[k];
  return funnet;
}

// Snitt regnes fra første registrerte dag, så en måned du begynte midt i blir ikke kunstig lav.
function mndStat(y, m) {
  const na = new Date();
  const start = new Date(y, m, 1), slutt = new Date(y, m + 1, 1);
  const sisteDag = na < slutt ? na : new Date(y, m + 1, 0);
  let dager = 0;
  if (S.snus.length && na >= start) {
    const forste = new Date(Math.max(start, S.snus[0]));
    dager = Math.max(0, dagNr(sisteDag) - dagNr(forste) + 1);
  }
  const antall = S.snus.filter(t => t >= start && t < slutt).length;
  const kjop = S.kjop.filter(k => k.t >= start && k.t < slutt);
  return {
    y, m, dager, antall,
    snitt: dager ? antall / dager : 0,
    kroner: kjop.reduce((s, k) => s + k.pris, 0),
    bokser: kjop.reduce((s, k) => s + k.antall, 0),
    kvote: kvoteFor(mndKey(start)),
  };
}

// Snitt over hele dager: fra `fra` dager siden til `til` dager siden (i går = 1).
function snittDager(pd, fra, til) {
  if (!S.snus.length) return null;
  const idag = dagStart(new Date()), forste = dagStart(new Date(S.snus[0]));
  let sum = 0, n = 0;
  for (let i = fra; i >= til; i--) {
    const d = plussDager(idag, -i);
    if (d < forste) continue;
    sum += pd.get(dagKey(d)) || 0; n++;
  }
  return n ? sum / n : null;
}

/* ---------- Diagram ---------- */
// data: [{v, etikett (under aksen, kan være tom), tips (vises ved trykk)}]
function stolper(id, data, kvote) {
  const B = 320, H = 130, V = 20, T = 8, N = 16;
  const maks = Math.max(1, kvote || 0, ...data.map(d => d.v));
  const ph = H - T - N, bw = (B - V) / data.length, w = Math.max(2, Math.min(14, bw - 2));
  const y = v => T + ph - (v / maks) * ph;
  let s = `<line class="grid" x1="${V}" x2="${B}" y1="${y(maks)}" y2="${y(maks)}"/>` +
    `<line class="grid" x1="${V}" x2="${B}" y1="${y(0)}" y2="${y(0)}"/>` +
    `<text x="${V - 4}" y="${y(maks) + 3}" text-anchor="end">${maks}</text>` +
    `<text x="${V - 4}" y="${y(0) + 3}" text-anchor="end">0</text>`;
  data.forEach((d, i) => {
    const x = V + i * bw + (bw - w) / 2, h = (d.v / maks) * ph, r = Math.min(3, w / 2, h);
    if (d.v > 0) {
      const topp = y(d.v);
      s += `<path class="stolpe${kvote != null && d.v > kvote ? ' over' : ''}" data-i="${i}" d="M${x},${y(0)}V${topp + r}q0,${-r} ${r},${-r}h${w - 2 * r}q${r},0 ${r},${r}V${y(0)}z"/>`;
    }
    if (d.etikett) s += `<text x="${x + w / 2}" y="${H - 3}" text-anchor="middle">${esc(d.etikett)}</text>`;
    s += `<rect class="treff" data-i="${i}" x="${V + i * bw}" y="0" width="${bw}" height="${H - N}"/>`;
  });
  if (kvote != null && kvote > 0) s += `<line class="kvote" x1="${V}" x2="${B}" y1="${y(kvote)}" y2="${y(kvote)}"/>`;
  diagramData[id] = data;
  return `<div class="diagram" data-diagram="${id}"><svg viewBox="0 0 ${B} ${H}" role="img">${s}</svg>` +
    `<p class="forklaring dempet">Trykk på en stolpe for å se tallet.</p></div>`;
}
const diagramData = {};

/* ---------- Visninger ---------- */
function visHjem() {
  const na = new Date(), pd = perDag();
  const idag = pd.get(dagKey(na)) || 0, kvote = kvoteFor(mndKey(na));
  const O = 2 * Math.PI * 54;
  const andel = kvote == null ? 0 : kvote === 0 ? (idag ? 1 : 0) : Math.min(1, idag / kvote);
  const over = kvote != null && idag > kvote;

  let status;
  if (kvote == null) status = `<button class="lenke" data-act="kvote">Sett en dagskvote</button>`;
  else if (over) status = `<p class="status over">${idag - kvote} over dagens kvote</p>`;
  else if (idag === kvote) status = `<p class="status">Kvoten er brukt opp for i dag</p>`;
  else status = `<p class="status">${kvote - idag} igjen av dagens kvote</p>`;

  const uke = [];
  for (let i = 6; i >= 0; i--) {
    const d = plussDager(na, -i), v = pd.get(dagKey(d)) || 0;
    uke.push({ v, etikett: d.toLocaleDateString('nb-NO', { weekday: 'short' }).slice(0, 2), tips: `${datoKort(d)}: ${v} snus` });
  }

  const start = dagStart(na).getTime();
  const dagens = S.snus.filter(t => t >= start).reverse();

  return `<h1>Snuslogg</h1>
  <section class="kort idag">
    <div class="ring${over ? ' over' : ''}">
      <svg viewBox="0 0 120 120" aria-hidden="true">
        <circle class="spor" cx="60" cy="60" r="54"/>
        <circle class="fyll" cx="60" cy="60" r="54" stroke-dasharray="${O}" stroke-dashoffset="${O * (1 - andel)}"${andel ? '' : ' style="visibility:hidden"'}/>
      </svg>
      <div class="midt"><span class="tall">${idag}</span><span class="av">${kvote == null ? 'i dag' : `av ${kvote} i dag`}</span></div>
    </div>
    ${status}
    <p class="dempet liten" id="sidenSist"></p>
    <button class="stor" data-act="snus">+ Ta en snus</button>
    <details>
      <summary>Glemte du å registrere?</summary>
      <div class="rad">
        <input type="datetime-local" id="tidligere" value="${lokalDatoTid(na)}" max="${lokalDatoTid(na)}" aria-label="Tidspunkt">
        <button class="knapp" style="flex:none" data-act="snus-tid">Legg til</button>
      </div>
    </details>
  </section>
  <section class="kort">
    <h2>Siste 7 dager</h2>
    ${stolper('uke', uke, kvote)}
  </section>
  <section class="kort">
    <h2>I dag</h2>
    ${dagens.length ? `<ul class="liste">${dagens.map(t => `<li><span>kl. ${kl(t)}</span><button class="x" data-act="slett-snus" data-t="${t}" aria-label="Slett snus kl. ${kl(t)}">✕</button></li>`).join('')}</ul>`
      : `<p class="dempet">Ingen snus registrert i dag.</p>`}
  </section>`;
}

function oppdaterSidenSist() {
  const el = $('#sidenSist');
  if (!el) return;
  const siste = S.snus[S.snus.length - 1];
  el.textContent = siste ? `Siden sist: ${varighet(Date.now() - siste)}` : 'Trykk på knappen hver gang du tar en snus.';
}

function visKjop() {
  const na = new Date(), mnd = mndStat(na.getFullYear(), na.getMonth());
  const steder = [...new Set(S.kjop.map(k => k.sted).filter(Boolean).reverse())];
  const liste = [...S.kjop].reverse().slice(0, 50);
  return `<h1>Kjøp</h1>
  <form class="kort" id="kjopSkjema">
    <h2>Registrer kjøp</h2>
    <label>Antall bokser
      <div class="teller">
        <button type="button" data-act="minus" aria-label="Færre">−</button>
        <output id="antall">1</output>
        <button type="button" data-act="pluss" aria-label="Flere">+</button>
      </div>
    </label>
    <label>Pris totalt (kr)
      <input type="number" id="pris" inputmode="decimal" min="0" step="0.01" placeholder="f.eks. 119" required>
    </label>
    <label>Hvor
      <input type="text" id="sted" list="steder" maxlength="80" placeholder="f.eks. Rema 1000" autocomplete="off">
      <datalist id="steder">${steder.map(s => `<option value="${esc(s)}">`).join('')}</datalist>
    </label>
    <label>Dato
      <input type="date" id="dato" value="${dagKey(na)}" max="${dagKey(na)}" required>
    </label>
    <button class="knapp hoved full">Lagre kjøp</button>
  </form>
  <section class="kort">
    <div class="mellom"><h2>Denne måneden</h2><strong>${kr(mnd.kroner)} · ${mnd.bokser} ${mnd.bokser === 1 ? 'boks' : 'bokser'}</strong></div>
    ${liste.length ? `<ul class="liste">${liste.map(k => `<li>
        <span>${esc(k.sted || 'Ukjent sted')}<br><span class="dempet liten">${datoKort(new Date(k.t))} · ${k.antall} ${k.antall === 1 ? 'boks' : 'bokser'}</span></span>
        <span class="hoyre">${kr(k.pris)}</span>
        <button class="x" data-act="slett-kjop" data-id="${esc(k.id)}" aria-label="Slett kjøp">✕</button></li>`).join('')}</ul>`
      : `<p class="dempet">Ingen kjøp registrert ennå.</p>`}
  </section>`;
}

function visStat() {
  if (!S.snus.length && !S.kjop.length) {
    return `<h1>Statistikk</h1><section class="kort"><p class="dempet">Her kommer tallene så snart du har registrert noe.</p></section>`;
  }
  const na = new Date(), pd = perDag();
  const mnd = mndStat(na.getFullYear(), na.getMonth());
  const s7 = snittDager(pd, 7, 1), f7 = snittDager(pd, 14, 8), s30 = snittDager(pd, 30, 1);

  let trend = '';
  if (s7 != null && f7 != null && f7 > 0) {
    const p = Math.round((s7 - f7) / f7 * 100);
    trend = p === 0 ? `<div class="under dempet">som uka før</div>`
      : `<div class="under ${p < 0 ? 'ned' : 'opp'}">${p < 0 ? '↓' : '↑'} ${Math.abs(p)} % fra uka før</div>`;
  }

  // Dager innenfor kvoten denne måneden
  let innenfor = null;
  if (mnd.kvote != null && mnd.dager) {
    innenfor = 0;
    for (let i = 0; i < mnd.dager; i++) if ((pd.get(dagKey(plussDager(na, -i))) || 0) <= mnd.kvote) innenfor++;
  }

  // Lengste pause siste 30 dager
  const grense = Date.now() - 30 * DAG, nylig = S.snus.filter(t => t >= grense);
  let pause = 0;
  for (let i = 1; i < nylig.length; i++) pause = Math.max(pause, nylig[i] - nylig[i - 1]);
  if (nylig.length) pause = Math.max(pause, Date.now() - nylig[nylig.length - 1]);

  const totKr = S.kjop.reduce((s, k) => s + k.pris, 0), totBokser = S.kjop.reduce((s, k) => s + k.antall, 0);
  const aar = S.kjop.filter(k => new Date(k.t).getFullYear() === na.getFullYear()).reduce((s, k) => s + k.pris, 0);

  const flis = (navn, verdi, under = '') => `<div class="flis"><div class="navn">${navn}</div><div class="verdi">${verdi}</div>${under}</div>`;
  const fliser = [
    flis('Snitt per dag, siste 7 dager', s7 == null ? '–' : tall(s7), trend),
    flis('Snitt per dag, siste 30 dager', s30 == null ? '–' : tall(s30)),
    flis(`Snitt per dag i ${mndNavn(mnd.y, mnd.m)}`, mnd.dager ? tall(mnd.snitt) : '–', mnd.kvote != null ? `<div class="under dempet">kvote ${mnd.kvote}</div>` : ''),
    flis('Dager innenfor kvoten', innenfor == null ? '–' : `${innenfor} av ${mnd.dager}`, `<div class="under dempet">denne måneden</div>`),
    flis('Lengste pause', nylig.length ? varighet(pause) : '–', `<div class="under dempet">siste 30 dager</div>`),
    flis('Snus registrert totalt', S.snus.length.toLocaleString('nb-NO')),
    flis(`Brukt i ${na.getFullYear()}`, kr(aar), `<div class="under dempet">${kr(totKr)} totalt</div>`),
    flis('Snittpris per boks', totBokser ? kr(totKr / totBokser) : '–', `<div class="under dempet">${totBokser} bokser kjøpt</div>`),
  ].join('');

  // Siste 30 dager
  const d30 = [];
  for (let i = 29; i >= 0; i--) {
    const d = plussDager(na, -i), v = pd.get(dagKey(d)) || 0;
    d30.push({ v, etikett: i % 7 === 1 ? `${d.getDate()}.${d.getMonth() + 1}.` : '', tips: `${datoKort(d)}: ${v} snus` });
  }

  // Tid på døgnet
  const timer = Array(24).fill(0);
  for (const t of S.snus) timer[new Date(t).getHours()]++;
  const dogn = timer.map((v, h) => ({ v, etikett: h % 6 === 0 ? pad(h) : '', tips: `kl. ${pad(h)}–${pad((h + 1) % 24)}: ${v} snus totalt` }));

  // Måneder, nyeste først
  const forsteT = Math.min(S.snus[0] ?? Infinity, S.kjop[0]?.t ?? Infinity);
  const rader = [];
  for (let d = new Date(na.getFullYear(), na.getMonth(), 1), n = 0; n < 12 && d >= new Date(new Date(forsteT).getFullYear(), new Date(forsteT).getMonth(), 1); d = new Date(d.getFullYear(), d.getMonth() - 1, 1), n++) {
    const m = mndStat(d.getFullYear(), d.getMonth());
    rader.push(`<tr><td>${mndNavn(m.y, m.m)} ${m.y}</td><td class="${m.kvote != null && m.dager && m.snitt > m.kvote ? 'over' : ''}">${m.dager ? tall(m.snitt) : '–'}</td><td>${m.kvote ?? '–'}</td><td>${m.antall}</td><td>${kr(m.kroner)}</td></tr>`);
  }

  // Butikker
  const steder = new Map();
  for (const k of S.kjop) {
    const navn = k.sted.trim() || 'Ukjent sted', n = navn.toLowerCase();
    const s = steder.get(n) || { navn, kroner: 0, bokser: 0 };
    s.kroner += k.pris; s.bokser += k.antall; steder.set(n, s);
  }
  const stedListe = [...steder.values()].sort((a, b) => b.kroner - a.kroner);

  return `<h1>Statistikk</h1>
  <div class="fliser">${fliser}</div>
  <section class="kort">
    <h2>Snus per dag, siste 30 dager</h2>
    ${stolper('d30', d30, mnd.kvote)}
    <div class="tegn"><span><i></i>innenfor kvoten</span><span><i class="over"></i>over kvoten</span><span><i class="linje"></i>kvote</span></div>
  </section>
  <section class="kort">
    <h2>Når på døgnet</h2>
    ${stolper('dogn', dogn, null)}
  </section>
  <section class="kort">
    <h2>Måned for måned</h2>
    <table><thead><tr><th>Måned</th><th>Snitt/dag</th><th>Kvote</th><th>Snus</th><th>Kjøpt for</th></tr></thead><tbody>${rader.join('')}</tbody></table>
  </section>
  ${stedListe.length ? `<section class="kort"><h2>Hvor du handler</h2><ul class="liste">${stedListe.map(s =>
    `<li><span>${esc(s.navn)}<br><span class="dempet liten">${s.bokser} ${s.bokser === 1 ? 'boks' : 'bokser'} · ${kr(s.kroner / s.bokser)} per boks</span></span><span class="hoyre">${kr(s.kroner)}</span></li>`).join('')}</ul></section>` : ''}`;
}

function visMer() {
  const na = new Date(), kvote = kvoteFor(mndKey(na));
  return `<h1>Mer</h1>
  <section class="kort">
    <div class="mellom"><h2>Dagskvote i ${mndNavn(na.getFullYear(), na.getMonth())}</h2><strong>${kvote ?? 'ikke satt'}</strong></div>
    <p class="dempet liten">Kvoten gjelder ut måneden. Ved månedsskiftet får du snittet for forrige måned og kan velge en lavere.</p>
    <div class="rad">
      <button class="knapp" data-act="kvote">Endre kvote</button>
      <button class="knapp" data-act="oppsummering">Forrige måned</button>
    </div>
  </section>
  <section class="kort">
    <h2>Sikkerhetskopi</h2>
    <p class="dempet liten">Alt lagres bare i nettleseren på denne enheten. Tømmer du nettleserdata, eller bytter telefon, er det borte – ta en kopi innimellom.</p>
    <div class="rad">
      <button class="knapp" data-act="eksport">Last ned kopi</button>
      <button class="knapp" data-act="import">Hent inn kopi</button>
    </div>
    <input type="file" id="fil" accept="application/json,.json" hidden>
  </section>
  <section class="kort">
    <h2>Slett alt</h2>
    <p class="dempet liten">Fjerner all snus, alle kjøp og kvoter fra denne enheten.</p>
    <button class="knapp fare" data-act="slett-alt">Slett alle data</button>
  </section>`;
}

function tegn() {
  $('#vis').innerHTML = { hjem: visHjem, kjop: visKjop, stat: visStat, mer: visMer }[fane]();
  document.querySelectorAll('.faner button').forEach(b => b.classList.toggle('aktiv', b.dataset.fane === fane));
  oppdaterSidenSist();
}

/* ---------- Toast ---------- */
let toastTimer;
function toast(tekst, angre) {
  const el = $('#toast');
  el.innerHTML = `<span>${esc(tekst)}</span>${angre ? '<button data-act="angre">Angre</button>' : ''}`;
  el.classList.add('vis');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('vis'), angre ? 6000 : 3000);
}

/* ---------- Dialoger ---------- */
function tellerHtml(verdi) {
  return `<div class="teller"><button type="button" data-act="minus" aria-label="Lavere">−</button><output id="antall">${verdi}</output><button type="button" data-act="pluss" aria-label="Høyere">+</button></div>`;
}

function aapneKvote() {
  const na = new Date(), mk = mndKey(na), kvote = kvoteFor(mk);
  const dlg = $('#dlg');
  dlg.innerHTML = `<form method="dialog">
    <h2>Dagskvote i ${mndNavn(na.getFullYear(), na.getMonth())}</h2>
    <p class="dempet">Hvor mange snus om dagen skal du holde deg til?</p>
    ${tellerHtml(kvote ?? 10)}
    <div class="rad"><button class="knapp" value="avbryt">Avbryt</button><button class="knapp hoved" value="ok">Lagre</button></div>
  </form>`;
  dlg.dataset.min = 0;
  dlg.onclose = () => {
    if (dlg.returnValue === 'ok') { S.kvoter[mk] = +$('#antall', dlg).value; S.sett = S.sett || mk; lagre(); toast('Kvoten er lagret'); }
    tegn();
  };
  dlg.showModal();
}

// Oppgjør for forrige måned. tvunget = åpnet fra «Mer», ellers automatisk ved ny måned.
function aapneOppsummering(tvunget) {
  const na = new Date(), mk = mndKey(na);
  const f = new Date(na.getFullYear(), na.getMonth() - 1, 1);
  const st = mndStat(f.getFullYear(), f.getMonth());
  const navn = mndNavn(st.y, st.m);
  const dlg = $('#dlg');

  if (!st.dager) {
    if (!tvunget) return;
    dlg.innerHTML = `<form method="dialog"><h2>Forrige måned</h2><p class="dempet">Det er ingenting registrert for ${navn} ennå.</p><button class="knapp full">Lukk</button></form>`;
    dlg.onclose = null;
    dlg.showModal();
    return;
  }

  const gjeldende = kvoteFor(mk);
  let forslag = Math.max(0, Math.floor(st.snitt * 0.9));
  if (st.kvote != null) forslag = Math.min(forslag, st.kvote);
  if (tvunget && S.kvoter[mk] != null) forslag = S.kvoter[mk];

  let dom = '';
  if (st.kvote != null) {
    dom = st.snitt <= st.kvote
      ? `<p>Kvoten var ${st.kvote} – du holdt deg innenfor i snitt. Bra jobba!</p>`
      : `<p>Kvoten var ${st.kvote}, så snittet endte ${tall(st.snitt - st.kvote)} over.</p>`;
  }

  dlg.innerHTML = `<form method="dialog">
    <h2>${tvunget ? '' : 'Ny måned! '}Slik gikk ${navn}</h2>
    <div class="stortall">${tall(st.snitt)}</div>
    <p class="dempet">snus per dag i snitt · ${st.antall} snus på ${st.dager} ${st.dager === 1 ? 'dag' : 'dager'}${st.kroner ? ` · kjøpt for ${kr(st.kroner)}` : ''}</p>
    ${dom}
    <p><strong>Dagskvote i ${mndNavn(na.getFullYear(), na.getMonth())}</strong><br><span class="dempet liten">Forslaget er litt under snittet ditt. Små steg holder lenger enn store.</span></p>
    ${tellerHtml(forslag)}
    <div class="rad"><button class="knapp" value="behold">${gjeldende == null ? 'Ingen kvote' : `Behold ${gjeldende}`}</button><button class="knapp hoved" value="ok">Sett kvote</button></div>
  </form>`;
  dlg.onclose = () => {
    if (dlg.returnValue === 'ok') { S.kvoter[mk] = +$('#antall', dlg).value; toast(`Ny kvote: ${S.kvoter[mk]} om dagen`); }
    S.sett = mk; lagre(); tegn();
  };
  dlg.showModal();
}

function sjekkNyMaaned() {
  const na = new Date(), mk = mndKey(na);
  if (S.sett === mk || $('#dlg').open) return;
  const harEldre = S.snus.length && S.snus[0] < new Date(na.getFullYear(), na.getMonth(), 1);
  if (!harEldre) { if (S.snus.length || S.sett) { S.sett = mk; lagre(); } return; }
  aapneOppsummering(false);
}

/* ---------- Handlinger ---------- */
function leggTilSnus(t) {
  S.snus.push(t); S.snus.sort((a, b) => a - b);
  if (!S.sett) S.sett = mndKey(new Date());
  sisteLagtTil = t; lagre(); tegn();
  toast(`Registrert kl. ${kl(t)}`, true);
  if (S.snus.length === 1 && navigator.storage?.persist) navigator.storage.persist().catch(() => {});
}

function eksporter() {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([JSON.stringify(S, null, 1)], { type: 'application/json' }));
  a.download = `snuslogg-${dagKey(new Date())}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

async function importer(fil) {
  let d = null;
  try { d = vask(JSON.parse(await fil.text())); } catch { /* ugyldig fil */ }
  if (!d) return toast('Fila er ikke en gyldig Snuslogg-kopi');
  if ((S.snus.length || S.kjop.length) &&
    !confirm(`Kopien inneholder ${d.snus.length} snus og ${d.kjop.length} kjøp.\nDen erstatter alt som ligger her nå. Fortsette?`)) return;
  S = d; lagre(); tegn(); toast('Kopien er hentet inn');
}

document.addEventListener('click', e => {
  const faneKnapp = e.target.closest('[data-fane]');
  if (faneKnapp) { fane = faneKnapp.dataset.fane; tegn(); window.scrollTo(0, 0); return; }

  const treff = e.target.closest('.diagram [data-i]');
  if (treff) {
    const boks = treff.closest('.diagram'), d = diagramData[boks.dataset.diagram][+treff.dataset.i];
    boks.querySelectorAll('.stolpe').forEach(s => s.classList.toggle('valgt', s.dataset.i === treff.dataset.i));
    const f = $('.forklaring', boks); f.textContent = d.tips; f.classList.remove('dempet');
    return;
  }

  const el = e.target.closest('[data-act]');
  if (!el) return;
  const act = el.dataset.act;

  if (act === 'snus') leggTilSnus(Date.now());
  else if (act === 'snus-tid') {
    const t = new Date($('#tidligere').value).getTime();
    if (!Number.isFinite(t)) return toast('Velg et tidspunkt først');
    if (t > Date.now() + 60000) return toast('Tidspunktet kan ikke være fram i tid');
    leggTilSnus(t);
  }
  else if (act === 'angre') {
    const i = S.snus.lastIndexOf(sisteLagtTil);
    if (i >= 0) { S.snus.splice(i, 1); lagre(); tegn(); }
    sisteLagtTil = null; toast('Angret');
  }
  else if (act === 'slett-snus') {
    const i = S.snus.indexOf(+el.dataset.t);
    if (i >= 0) { S.snus.splice(i, 1); lagre(); tegn(); }
  }
  else if (act === 'slett-kjop') {
    if (!confirm('Slette dette kjøpet?')) return;
    S.kjop = S.kjop.filter(k => k.id !== el.dataset.id); lagre(); tegn();
  }
  else if (act === 'pluss' || act === 'minus') {
    const ut = $('#antall', el.closest('.teller')), min = el.closest('dialog') ? 0 : 1;
    ut.value = Math.min(99, Math.max(min, +ut.value + (act === 'pluss' ? 1 : -1)));
  }
  else if (act === 'kvote') aapneKvote();
  else if (act === 'oppsummering') aapneOppsummering(true);
  else if (act === 'eksport') eksporter();
  else if (act === 'import') $('#fil').click();
  else if (act === 'slett-alt') {
    if (!confirm('Slette ALLE data? Dette kan ikke angres.')) return;
    S = tom(); lagre(); tegn(); toast('Alt er slettet');
  }
});

document.addEventListener('submit', e => {
  if (e.target.id !== 'kjopSkjema') return;
  e.preventDefault();
  const pris = parseFloat($('#pris').value.replace(',', '.'));
  const [y, m, d] = $('#dato').value.split('-').map(Number);
  if (!Number.isFinite(pris) || pris < 0 || !y) return toast('Fyll inn pris og dato');
  const na = new Date(), erIdag = dagKey(na) === $('#dato').value;
  // Kjøp i dag får klokkeslettet nå; eldre kjøp legges midt på dagen.
  const t = erIdag ? na.getTime() : new Date(y, m - 1, d, 12).getTime();
  S.kjop.push({ id: uid(), t, antall: +$('#antall').value, pris, sted: $('#sted').value.trim() });
  S.kjop.sort((a, b) => a.t - b.t);
  lagre(); tegn(); toast('Kjøpet er lagret');
});

document.addEventListener('change', e => {
  if (e.target.id === 'fil' && e.target.files[0]) importer(e.target.files[0]);
});

/* ---------- Oppstart ---------- */
let visDag = dagKey(new Date());
function friskOpp() {
  const idag = dagKey(new Date());
  if (idag !== visDag) { visDag = idag; if (!$('#dlg').open) tegn(); }
  oppdaterSidenSist();
  sjekkNyMaaned();
}
setInterval(friskOpp, 30000);
document.addEventListener('visibilitychange', () => { if (!document.hidden) friskOpp(); });

tegn();
sjekkNyMaaned();

if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}
