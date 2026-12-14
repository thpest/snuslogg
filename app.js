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
const datoKort = d => d.toLocaleDateString('nb-NO', { weekday: 'short', day: 'numeric', month: 'short' }).replace(/\.$/, '');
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
// start: startnivå (snus per dag) for spart-telleren, null = regnes ut fra de første 7 dagene.
// sol: tidspunktene for snus som ble tatt etter at ventetiden var ute (én sol hver).
// vent: vis ventetid mellom hver snus. vaken: timene du er våken (ventetiden fordeler kvoten over dem).
// porsjoner: snus per boks. plan: nedtrapping {fra, til, fraKvote, trinn: 'uke'|'mnd'} eller null.
function tom() { return { v: 1, snus: [], kjop: [], kvoter: {}, sett: null, start: null, porsjoner: 20, plan: null, vent: true, vaken: { fra: 7, til: 23 }, sol: [] }; }

const time = (v, std) => Number.isInteger(v) && v >= 0 && v <= 23 ? v : std;

function vaskPlan(p) {
  const dato = /^\d{4}-\d{2}-\d{2}$/;
  if (!p || !dato.test(p.fra) || !dato.test(p.til) || p.til <= p.fra || !Number.isFinite(p.fraKvote) || p.fraKvote < 1) return null;
  return { fra: p.fra, til: p.til, fraKvote: Math.round(p.fraKvote), trinn: p.trinn === 'mnd' ? 'mnd' : 'uke' };
}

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
    start: Number.isFinite(d.start) && d.start >= 0 ? d.start : null,
    porsjoner: Number.isFinite(d.porsjoner) && d.porsjoner >= 1 ? Math.round(d.porsjoner) : 20,
    plan: vaskPlan(d.plan),
    vent: d.vent !== false,
    vaken: { fra: time(d.vaken?.fra, 7), til: time(d.vaken?.til, 23) },
    sol: Array.isArray(d.sol) ? d.sol.filter(t => d.snus.includes(t)).sort((a, b) => a - b) : [],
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
let valgtDag = null; // dagen lista på forsiden viser (null = i dag)
let sisteLagtTil = null;
// Etter et trykk på snusknappen står den grønn («Snus registrert») så lenge.
const REG_MS = 30000;
let regTil = 0, regTimer;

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

const fraKey = k => { const [y, m, d] = k.split('-').map(Number); return new Date(y, m - 1, d); };
const datoLang = d => d.toLocaleDateString('nb-NO', { day: 'numeric', month: 'long', year: 'numeric' });
const kvTekst = k => k == null ? '–' : Number.isInteger(k) ? String(k) : tall(k);

// Nedtrappingsplan: kvoten går trinnvis fra fraKvote ned mot 0 på sluttdatoen.
// Ukestrinn regnes fra startdagen, månedstrinn følger kalendermånedene.
// Kvoten er minst 1 helt fram til sluttdatoen.
function planKvote(d) {
  const p = S.plan;
  if (!p) return null;
  const fra = fraKey(p.fra), til = fraKey(p.til), dag = dagStart(d);
  if (dag < fra) return null;
  if (dag >= til) return 0;
  const mnd = a => (a.getFullYear() - fra.getFullYear()) * 12 + a.getMonth() - fra.getMonth();
  const i = p.trinn === 'mnd' ? mnd(dag) : Math.floor((dagNr(dag) - dagNr(fra)) / 7);
  const n = p.trinn === 'mnd' ? mnd(til) + (til.getDate() > 1 ? 1 : 0) : Math.ceil((dagNr(til) - dagNr(fra)) / 7);
  return Math.max(1, Math.round(p.fraKvote * (1 - i / Math.max(1, n))));
}

// Kvoten som gjelder en bestemt dag: planen hvis den er i gang, ellers månedskvoten.
function kvoteDag(d) {
  return planKvote(d) ?? kvoteFor(mndKey(d));
}

function nesteTrinn() {
  if (!S.plan) return null;
  const idag = dagStart(new Date()), na = kvoteDag(idag), til = fraKey(S.plan.til);
  for (let d = plussDager(idag, 1); d <= til; d = plussDager(d, 1)) {
    const k = kvoteDag(d);
    if (k !== na) return { dato: d, kvote: k };
  }
  return null;
}

// Ventetid: dagskvoten fordelt jevnt over timene du er våken.
// Gir null når den er slått av, det ikke er noen kvote, eller kvoten alt er brukt opp.
// ved = tidspunktet det spørres for (nå, eller tidspunktet en snus registreres på).
function ventetid(ved = Date.now()) {
  const na = new Date(ved), kvote = kvoteDag(na), tidligere = S.snus.filter(t => t <= ved), siste = tidligere[tidligere.length - 1];
  if (!S.vent || !kvote || siste == null) return null;
  const start = dagStart(na).getTime();
  if (tidligere.filter(t => t >= start).length >= kvote) return null;
  const timer = ((S.vaken.til - S.vaken.fra + 24) % 24) || 24;
  const intervall = timer * 3600000 / kvote;
  let neste = siste + intervall;
  // Havner tidspunktet utenfor våkentiden, flyttes det til du står opp neste gang.
  const { fra, til } = S.vaken, d = new Date(neste), h = d.getHours();
  const vaken = timer === 24 || (fra < til ? h >= fra && h < til : h >= fra || h < til);
  if (!vaken) {
    const opp = new Date(d.getFullYear(), d.getMonth(), d.getDate(), fra);
    if (opp.getTime() <= neste) opp.setDate(opp.getDate() + 1);
    neste = opp.getTime();
  }
  return { intervall, neste };
}

// Fargenivå ut fra dagen i dag: 0 innenfor, 1 kvoten brukt opp, 2 over, 3 langt over.
function niva() {
  const na = new Date(), kvote = kvoteDag(na);
  if (kvote == null) return 0;
  const start = dagStart(na).getTime(), over = S.snus.filter(t => t >= start).length - kvote;
  if (over < 0 || (over === 0 && kvote === 0)) return 0;
  return over === 0 ? 1 : over <= 2 ? 2 : 3;
}

// Stemning ut over dagen i dag, regnet på hele dager:
// uke: 0–2 etter hvor mange av de siste 7 dagene som gikk over kvoten (3–4 = 1, 5+ = 2).
// gull: i går endte godt under kvoten (minst en firedel under, eller en snusfri dag).
function stemning(pd) {
  const idag = dagStart(new Date()), ut = { uke: 0, overDager: 0, gull: false, igaar: null };
  if (!S.snus.length) return ut;
  const forste = dagStart(new Date(S.snus[0]));
  for (let i = 1; i <= 7; i++) {
    const d = plussDager(idag, -i), k = kvoteDag(d);
    if (d < forste || k == null) continue;
    const v = pd.get(dagKey(d)) || 0;
    if (v > k) ut.overDager++;
    if (i === 1) {
      ut.igaar = { v, k };
      ut.gull = k === 0 ? v === 0 : v <= k - Math.max(1, Math.ceil(k * 0.25));
    }
  }
  ut.uke = ut.overDager >= 5 ? 2 : ut.overDager >= 3 ? 1 : 0;
  return ut;
}

// Soldager: hele dager (ikke i dag) der hver eneste snus ga sol, eller som var helt snusfrie.
// Snusfrie dager telles fra første registrerte dag.
function soldager() {
  const sol = new Set(S.sol), idag = dagKey(new Date()), dager = new Map();
  for (const t of S.snus) {
    const k = dagKey(new Date(t)), d = dager.get(k) || { n: 0, sol: 0 };
    d.n++; if (sol.has(t)) d.sol++;
    dager.set(k, d);
  }
  const ut = new Set([...dager].filter(([k, d]) => k !== idag && d.n === d.sol).map(([k]) => k));
  if (S.snus.length) {
    const slutt = dagStart(new Date());
    for (let d = dagStart(new Date(S.snus[0])); d < slutt; d = plussDager(d, 1)) if (!dager.has(dagKey(d))) ut.add(dagKey(d));
  }
  return ut;
}

// Spart mot startnivået, regnet over hele dager (ikke i dag).
function spart(pd) {
  if (!S.snus.length) return null;
  const idag = dagStart(new Date()), forste = dagStart(new Date(S.snus[0]));
  const dager = dagNr(idag) - dagNr(forste);
  if (dager < 1) return null;
  let start = S.start;
  const auto = start == null;
  if (auto) {
    const n = Math.min(7, dager);
    let sum = 0;
    for (let i = 0; i < n; i++) sum += pd.get(dagKey(plussDager(forste, i))) || 0;
    start = sum / n;
  }
  const snus = start * dager - S.snus.filter(t => t < idag).length;
  const totKr = S.kjop.reduce((s, k) => s + k.pris, 0), totBokser = S.kjop.reduce((s, k) => s + k.antall, 0);
  return { start, auto, dager, snus, kroner: totBokser ? snus * totKr / totBokser / S.porsjoner : null };
}

// Snitt regnes fra første registrerte dag, så en måned du begynte midt i blir ikke kunstig lav.
function mndStat(y, m) {
  const na = new Date();
  const start = new Date(y, m, 1), slutt = new Date(y, m + 1, 1);
  const sisteDag = na < slutt ? na : new Date(y, m + 1, 0);
  let dager = 0, kvote = null;
  if (S.snus.length && na >= start) {
    const forste = new Date(Math.max(start, S.snus[0]));
    dager = Math.max(0, dagNr(sisteDag) - dagNr(forste) + 1);
    // Snittkvoten over de samme dagene (med en plan endrer kvoten seg underveis).
    let sum = 0;
    for (let i = 0; i < dager && sum != null; i++) {
      const k = kvoteDag(plussDager(forste, i));
      sum = k == null ? null : sum + k;
    }
    if (dager && sum != null) kvote = sum / dager;
  }
  const antall = S.snus.filter(t => t >= start && t < slutt).length;
  const kjop = S.kjop.filter(k => k.t >= start && k.t < slutt);
  return {
    y, m, dager, antall,
    snitt: dager ? antall / dager : 0,
    kroner: kjop.reduce((s, k) => s + k.pris, 0),
    bokser: kjop.reduce((s, k) => s + k.antall, 0),
    kvote,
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
// data: [{v, k (kvoten den dagen, kan mangle), etikett (under aksen, kan være tom), tips (vises ved trykk)}]
function stolper(id, data, valgt = -1) {
  const B = 320, H = 130, V = 20, T = 8, N = 16;
  const maks = Math.max(1, ...data.map(d => Math.max(d.v, d.k || 0)));
  const ph = H - T - N, bw = (B - V) / data.length, w = Math.max(2, Math.min(14, bw - 2));
  const y = v => T + ph - (v / maks) * ph;
  data.forEach(d => { if (d.sol && !d.tips.endsWith('soldag')) d.tips += ' · ☀ soldag'; });
  let s = `<line class="grid" x1="${V}" x2="${B}" y1="${y(maks)}" y2="${y(maks)}"/>` +
    `<line class="grid" x1="${V}" x2="${B}" y1="${y(0)}" y2="${y(0)}"/>` +
    `<text x="${V - 4}" y="${y(maks) + 3}" text-anchor="end">${maks}</text>` +
    `<text x="${V - 4}" y="${y(0) + 3}" text-anchor="end">0</text>`;
  data.forEach((d, i) => {
    const x = V + i * bw + (bw - w) / 2, h = (d.v / maks) * ph, r = Math.min(3, w / 2, h);
    if (d.v > 0) {
      const topp = y(d.v);
      s += `<path class="stolpe${d.k != null && d.v > d.k ? ' over' : ''}${i === valgt ? ' valgt' : ''}" data-i="${i}" d="M${x},${y(0)}V${topp + r}q0,${-r} ${r},${-r}h${w - 2 * r}q${r},0 ${r},${r}V${y(0)}z"/>`;
    }
    if (d.sol) s += `<text class="solmerke" x="${x + w / 2}" y="${y(d.v) - 2}" text-anchor="middle">☀</text>`;
    if (d.etikett) s += `<text x="${x + w / 2}" y="${H - 3}" text-anchor="middle">${esc(d.etikett)}</text>`;
    s += `<rect class="treff" data-i="${i}" x="${V + i * bw}" y="0" width="${bw}" height="${H - N}"/>`;
  });
  // Kvoten som trappelinje, siden den kan endre seg fra dag til dag.
  let linje = '';
  data.forEach((d, i) => {
    if (d.k == null) return;
    const x0 = V + i * bw;
    linje += `${i && data[i - 1].k != null ? 'L' : 'M'}${x0},${y(d.k)}H${x0 + bw}`;
  });
  if (linje) s += `<path class="kvote" fill="none" d="${linje}"/>`;
  diagramData[id] = data;
  return `<div class="diagram" data-diagram="${id}"><svg viewBox="0 0 ${B} ${H}" role="img">${s}</svg>` +
    (valgt >= 0 ? `<p class="forklaring">${esc(data[valgt].tips)}</p></div>` : `<p class="forklaring dempet">${id === 'uke' ? 'Trykk på en stolpe for å se snusene den dagen.' : 'Trykk på en stolpe for å se tallet.'}</p></div>`);
}
const diagramData = {};

/* ---------- Visninger ---------- */
function visHjem() {
  const na = new Date(), pd = perDag();
  const idag = pd.get(dagKey(na)) || 0, kvote = kvoteDag(na), sd = soldager();
  const O = 2 * Math.PI * 54;

  let planLinje = '';
  if (S.plan) {
    const til = fraKey(S.plan.til), n = nesteTrinn();
    planLinje = na >= til ? `<p class="dempet liten">Planen er i mål: snusfri fra ${datoLang(til)}.</p>`
      : `<p class="dempet liten">Plan: snusfri ${datoLang(til)}${n ? ` · ned til ${n.kvote} ${datoKort(n.dato)}` : ''}</p>`;
  }
  const st = stemning(pd), over = kvote != null && idag > kvote;
  let stemningLinje = '';
  if (st.uke) stemningLinje = `<p class="dempet liten">Over kvoten ${st.overDager} av de siste 7 dagene</p>`;
  else if (st.gull && !over) stemningLinje = `<p class="gull liten">★ I går: ${st.igaar.v} av ${st.igaar.k}. Godt under kvoten!</p>`;
  const sp = spart(pd);
  const solIdag = S.sol.filter(t => t >= dagStart(na).getTime()).length;
  const solLinje = S.sol.length ? `<p class="sol liten">${solIdag ? `${'☀'.repeat(Math.min(solIdag, 12))} ${solIdag} i dag${solIdag === idag ? ' (bare soler så langt)' : ''} · ` : '☀ '}${S.sol.length} samlet${sd.size ? ` · ${sd.size} ${sd.size === 1 ? 'soldag' : 'soldager'}` : ''}</p>` : '';
  const igaarKey = dagKey(plussDager(na, -1));
  const soldagLinje = sd.has(igaarKey) ? `<p class="sol liten">☀ I går var en soldag: ${pd.get(igaarKey) ? 'du ventet hver gang!' : 'helt snusfri!'}</p>` : '';
  const spartLinje = sp && sp.snus >= 1
    ? `<p class="ned liten">Spart så langt: ${Math.round(sp.snus)} snus${sp.kroner != null ? ` · ${kr(sp.kroner)}` : ''}</p>` : '';
  const andel = kvote == null ? 0 : kvote === 0 ? (idag ? 1 : 0) : Math.min(1, idag / kvote);

  let status;
  if (kvote == null) status = `<button class="lenke" data-act="kvote">Sett en dagskvote</button>`;
  else if (over) status = `<p class="status over">${idag - kvote} over dagens kvote</p>`;
  else if (kvote === 0) status = `<p class="status">Snusfri dag – hold ut!</p>`;
  else if (idag === kvote) status = `<p class="status">Kvoten er brukt opp for i dag</p>`;
  else status = `<p class="status">${kvote - idag} igjen av dagens kvote</p>`;

  const uke = [];
  for (let i = 6; i >= 0; i--) {
    const d = plussDager(na, -i), v = pd.get(dagKey(d)) || 0;
    const k = kvoteDag(d);
    uke.push({ v, k, dag: dagKey(d), sol: sd.has(dagKey(d)), etikett: d.toLocaleDateString('nb-NO', { weekday: 'short' }).slice(0, 2), tips: `${datoKort(d)}: ${v} snus${k != null ? ` (kvote ${k})` : ''}` });
  }

  // Lista viser dagen som er valgt i diagrammet, ellers i dag.
  const valgtI = uke.findIndex(u => u.dag === valgtDag);
  const visD = valgtI >= 0 ? fraKey(valgtDag) : dagStart(na), erIdag = dagKey(visD) === dagKey(na);
  const start = visD.getTime(), slutt = plussDager(visD, 1).getTime();
  const dagens = S.snus.filter(t => t >= start && t < slutt).reverse();
  const visK = kvoteDag(visD);

  return `<div class="mellom"><h1>Snuslogg</h1><button class="lenke" style="margin-bottom:12px" data-act="om">Om appen</button></div>
  <section class="kort idag">
    <div class="ring${over ? ' over' : ''}">
      <svg viewBox="0 0 120 120" aria-hidden="true">
        <circle class="spor" cx="60" cy="60" r="54"/>
        <circle class="fyll" cx="60" cy="60" r="54" stroke-dasharray="${O}" stroke-dashoffset="${O * (1 - andel)}"${andel ? '' : ' style="visibility:hidden"'}/>
      </svg>
      <div class="midt"><span class="tall">${idag}</span><span class="av">${kvote == null ? 'i dag' : `av ${kvote} i dag`}</span></div>
    </div>
    ${status}
    ${stemningLinje}
    ${soldagLinje}
    ${planLinje}
    <p class="dempet liten" id="sidenSist"></p>
    <p class="liten" id="vent" hidden></p>
    <button class="stor" data-act="snus">+ Ta en snus</button>
    ${solLinje}
    ${spartLinje}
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
    ${stolper('uke', uke, erIdag ? -1 : valgtI)}
  </section>
  <section class="kort">
    <div class="mellom"><h2>${erIdag ? 'I dag' : visD.toLocaleDateString('nb-NO', { weekday: 'long', day: 'numeric', month: 'long' })}</h2>${erIdag ? '' : '<button class="lenke" style="padding:0 0 10px" data-act="vis-idag">Vis i dag</button>'}</div>
    ${erIdag ? '' : `<p class="dempet liten">${dagens.length} snus${visK != null ? ` · kvote ${visK}` : ''}${sd.has(dagKey(visD)) ? ' · <span class="sol">☀ soldag</span>' : ''}</p>`}
    ${dagens.length ? `<ul class="liste">${dagens.map(t => `<li><span>kl. ${kl(t)}${S.sol.includes(t) ? ' <span class="sol" title="Ventet ut tiden">☀</span>' : ''}</span><button class="x" data-act="slett-snus" data-t="${t}" aria-label="Slett snus kl. ${kl(t)}">✕</button></li>`).join('')}</ul>`
      : `<p class="dempet">Ingen snus registrert ${erIdag ? 'i dag' : 'denne dagen'}.</p>`}
  </section>`;
}

function oppdaterSidenSist() {
  const el = $('#sidenSist');
  if (!el) return;
  const siste = S.snus[S.snus.length - 1];
  el.textContent = siste ? `Siden sist: ${varighet(Date.now() - siste)}` : 'Trykk på knappen hver gang du tar en snus.';

  const v = ventetid(), linje = $('#vent'), knapp = $('.stor');
  const venter = v != null && Date.now() < v.neste;
  linje.hidden = !v;
  if (v) {
    linje.textContent = venter ? `Neste snus tidligst ${dagKey(new Date(v.neste)) !== dagKey(new Date()) ? 'i morgen ' : ''}kl. ${kl(v.neste)} · om ${varighet(v.neste - Date.now())}`
      : '☀ Ventetiden er over. Neste snus gir en sol.';
    linje.className = venter ? 'liten vent-aktiv' : 'liten sol';
  }
  const reg = Date.now() < regTil;
  knapp.classList.toggle('reg', reg);
  knapp.classList.toggle('vent', venter && !reg);
  knapp.disabled = reg;
  if (!reg) knapp.textContent = venter ? 'Ta en snus likevel' : '+ Ta en snus';
  else if (!$('.fyll', knapp)) {
    // Negativ forsinkelse: fyllet fortsetter der det var selv om siden tegnes på nytt.
    knapp.innerHTML = `<i class="fyll" style="animation-duration:${REG_MS}ms;animation-delay:${regTil - REG_MS - Date.now()}ms"></i><span>✓ Snus registrert</span>`;
  }
}

function visKjop() {
  const na = new Date(), mnd = mndStat(na.getFullYear(), na.getMonth());
  const steder = [...new Set(S.kjop.map(k => k.sted).filter(Boolean).reverse())];
  const liste = [...S.kjop].reverse().slice(0, 50);
  return `<h1>Kjøp</h1>
  <form class="kort" id="kjopSkjema">
    <h2>Registrer kjøp</h2>
    <div class="felt">Antall bokser
      <div class="teller">
        <button type="button" data-act="minus" aria-label="Færre">−</button>
        <output id="antall">1</output>
        <button type="button" data-act="pluss" aria-label="Flere">+</button>
      </div>
    </div>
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
  const kvoteNa = kvoteDag(na), sp = spart(pd), sd = soldager();
  let innenfor = 0, medKvote = 0;
  for (let i = 0; i < mnd.dager; i++) {
    const d = plussDager(na, -i), k = kvoteDag(d);
    if (k == null) continue;
    medKvote++;
    if ((pd.get(dagKey(d)) || 0) <= k) innenfor++;
  }
  const fortegn = n => (n < 0 ? '−' : '') + Math.abs(Math.round(n)).toLocaleString('nb-NO');

  // Lengste pause siste 30 dager
  const grense = Date.now() - 30 * DAG, nylig = S.snus.filter(t => t >= grense);
  let pause = 0;
  for (let i = 1; i < nylig.length; i++) pause = Math.max(pause, nylig[i] - nylig[i - 1]);
  if (nylig.length) pause = Math.max(pause, Date.now() - nylig[nylig.length - 1]);

  const totKr = S.kjop.reduce((s, k) => s + k.pris, 0), totBokser = S.kjop.reduce((s, k) => s + k.antall, 0);
  const aar = S.kjop.filter(k => new Date(k.t).getFullYear() === na.getFullYear()).reduce((s, k) => s + k.pris, 0);

  const flis = (navn, verdi, under = '') => `<div class="flis"><div class="navn">${navn}</div><div class="verdi">${verdi}</div>${under}</div>`;
  const fliser = [
    flis('Soler samlet', `<span class="sol">☀</span> ${S.sol.length.toLocaleString('nb-NO')}`, `<div class="under dempet">${S.sol.filter(t => t >= Date.now() - 7 * DAG).length} siste 7 dager · én per gang du venter ut tiden</div>`),
    flis('Soldager', `<span class="sol">☀</span> ${sd.size}`, `<div class="under dempet">hele dager der du ventet hver gang, eller var snusfri${S.sol.length ? ` · totalt ventet du ${Math.round(S.sol.length / S.snus.filter(t => t >= S.sol[0]).length * 100)} % av gangene` : ''}</div>`),
    flis('Spart snus', sp ? fortegn(sp.snus) : '–', `<div class="under dempet">${sp ? `mot ${tall(sp.start)} per dag ved start` : 'kommer etter første hele dag'}</div>`),
    flis('Spart kroner', sp && sp.kroner != null ? fortegn(sp.kroner) + ' kr' : '–', `<div class="under dempet">${sp && sp.kroner == null ? 'registrer et kjøp først' : `${S.porsjoner} snus per boks`}</div>`),
    flis('Snitt per dag, siste 7 dager', s7 == null ? '–' : tall(s7), trend),
    flis('Snitt per dag, siste 30 dager', s30 == null ? '–' : tall(s30)),
    flis(`Snitt per dag i ${mndNavn(mnd.y, mnd.m)}`, mnd.dager ? tall(mnd.snitt) : '–', kvoteNa != null ? `<div class="under dempet">kvote nå ${kvoteNa}</div>` : ''),
    flis('Dager innenfor kvoten', medKvote ? `${innenfor} av ${medKvote}` : '–', `<div class="under dempet">denne måneden</div>`),
    flis('Lengste pause', nylig.length ? varighet(pause) : '–', `<div class="under dempet">siste 30 dager</div>`),
    flis('Snus registrert totalt', S.snus.length.toLocaleString('nb-NO')),
    flis(`Brukt i ${na.getFullYear()}`, kr(aar), `<div class="under dempet">${kr(totKr)} totalt</div>`),
    flis('Snittpris per boks', totBokser ? kr(totKr / totBokser) : '–', `<div class="under dempet">${totBokser} bokser kjøpt</div>`),
  ].join('');

  // Siste 30 dager
  const d30 = [];
  for (let i = 29; i >= 0; i--) {
    const d = plussDager(na, -i), v = pd.get(dagKey(d)) || 0;
    const k = kvoteDag(d);
    d30.push({ v, k, sol: sd.has(dagKey(d)), etikett: i % 7 === 1 ? `${d.getDate()}.${d.getMonth() + 1}.` : '', tips: `${datoKort(d)}: ${v} snus${k != null ? ` (kvote ${k})` : ''}` });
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
    rader.push(`<tr><td>${mndNavn(m.y, m.m)} ${m.y}</td><td class="${m.kvote != null && m.dager && m.snitt > m.kvote ? 'over' : ''}">${m.dager ? tall(m.snitt) : '–'}</td><td>${kvTekst(m.kvote)}</td><td>${m.antall}</td><td>${kr(m.kroner)}</td></tr>`);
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
    ${stolper('d30', d30)}
    <div class="tegn"><span><i></i>innenfor kvoten</span><span><i class="over"></i>over kvoten</span><span><i class="linje"></i>kvote</span><span><span class="sol">☀</span> soldag</span></div>
  </section>
  <section class="kort">
    <h2>Når på døgnet</h2>
    ${stolper('dogn', dogn)}
  </section>
  <section class="kort">
    <h2>Måned for måned</h2>
    <table><thead><tr><th>Måned</th><th>Snitt/dag</th><th>Kvote</th><th>Snus</th><th>Kjøpt for</th></tr></thead><tbody>${rader.join('')}</tbody></table>
  </section>
  ${stedListe.length ? `<section class="kort"><h2>Hvor du handler</h2><ul class="liste">${stedListe.map(s =>
    `<li><span>${esc(s.navn)}<br><span class="dempet liten">${s.bokser} ${s.bokser === 1 ? 'boks' : 'bokser'} · ${kr(s.kroner / s.bokser)} per boks</span></span><span class="hoyre">${kr(s.kroner)}</span></li>`).join('')}</ul></section>` : ''}`;
}

function visMer() {
  const na = new Date(), kvote = kvoteDag(na), p = S.plan, sp = spart(perDag());
  let planTekst = 'Velg en dato du vil være snusfri, så senkes kvoten automatisk litt hver uke eller måned fram til da.';
  if (p) {
    const n = nesteTrinn();
    planTekst = `Fra ${p.fraKvote} om dagen ${datoLang(fraKey(p.fra))} til snusfri ${datoLang(fraKey(p.til))}, ett trinn ned hver ${p.trinn === 'mnd' ? 'måned' : 'uke'}.` +
      (n ? ` Neste trinn: ${n.kvote} om dagen fra ${datoKort(n.dato)}.` : '');
  }
  return `<h1>Mer</h1>
  <section class="kort">
    <h2>Om Snuslogg</h2>
    <p class="dempet liten">Hva appen er til for, hvor dataene dine ligger, og hvordan du kan sende den videre til noen som kan ha glede av den.</p>
    <button class="knapp" data-act="om">Om appen og deling</button>
  </section>
  <section class="kort">
    <div class="mellom"><h2>${p ? 'Dagskvote nå' : `Dagskvote i ${mndNavn(na.getFullYear(), na.getMonth())}`}</h2><strong>${kvote ?? 'ikke satt'}</strong></div>
    <p class="dempet liten">${p ? 'Kvoten styres av nedtrappingsplanen.' : 'Kvoten gjelder ut måneden. Ved månedsskiftet får du snittet for forrige måned og kan velge en lavere.'}</p>
    <div class="rad">
      ${p ? '' : '<button class="knapp" data-act="kvote">Endre kvote</button>'}
      <button class="knapp" data-act="oppsummering">Forrige måned</button>
    </div>
  </section>
  <section class="kort">
    <h2>Nedtrappingsplan</h2>
    <p class="dempet liten">${planTekst}</p>
    <button class="knapp" data-act="plan">${p ? 'Endre eller avslutt plan' : 'Lag en plan'}</button>
  </section>
  <section class="kort">
    <div class="mellom"><h2>Ventetid</h2><strong>${S.vent ? 'på' : 'av'}</strong></div>
    <p class="dempet liten">Fordeler dagskvoten jevnt over timene du er våken (kl. ${pad(S.vaken.fra)}–${pad(S.vaken.til)}) og viser når neste snus tidligst bør tas${S.vent && kvote ? `. Nå: ${varighet((((S.vaken.til - S.vaken.fra + 24) % 24) || 24) * 3600000 / kvote)} mellom hver` : ''}. Venter du ut tiden, får du en sol ☀. Knappen virker uansett.</p>
    <button class="knapp" data-act="vent">Endre ventetid</button>
  </section>
  <section class="kort">
    <h2>Spart-teller</h2>
    <p class="dempet liten">Sammenligner det du faktisk tar med startnivået ditt${sp ? `: ${tall(sp.start)} snus per dag${sp.auto ? ' (snittet de første 7 dagene)' : ''}` : ''}. Kroner regnes ut fra snittprisen på boksene du har kjøpt og ${S.porsjoner} snus per boks.</p>
    <button class="knapp" data-act="spart">Endre startnivå og boksstørrelse</button>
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
  // Dagens nivå går foran. Ukefargen demper nivå 0 og 1, gull gjelder bare en ren uke på nivå 0.
  const n = niva(), st = stemning(perDag()), rot = document.documentElement;
  rot.dataset.niva = n;
  rot.dataset.uke = n <= 1 ? st.uke : 0;
  rot.dataset.gull = n === 0 && !st.uke && st.gull ? 1 : 0;
  $('#tema').content = getComputedStyle(rot).getPropertyValue('--bg').trim();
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
function aapnePlan() {
  const na = new Date(), p = S.plan, dlg = $('#dlg');
  const s7 = snittDager(perDag(), 7, 1);
  const startKvote = p ? p.fraKvote : Math.max(1, kvoteDag(na) ?? (s7 != null ? Math.ceil(s7) : 10));
  const til = p ? p.til : dagKey(new Date(na.getFullYear(), na.getMonth() + 3, na.getDate()));
  dlg.innerHTML = `<form method="dialog">
    <h2>Nedtrappingsplan</h2>
    <p class="dempet liten">Kvoten starter på tallet under og går trinnvis ned til null på sluttdatoen.${p ? ' Lagrer du, starter planen på nytt fra i dag.' : ''}</p>
    <div class="felt">Dagskvote ved start${tellerHtml(startKvote, 1)}</div>
    <label>Snusfri fra
      <input type="date" id="planTil" value="${til}" min="${dagKey(plussDager(na, 7))}" required>
    </label>
    <div class="felt">Ett trinn ned hver
      <div class="rad" style="margin-top:6px">
        <label style="margin:0;color:var(--tekst)"><input type="radio" name="trinn" value="uke"${!p || p.trinn === 'uke' ? ' checked' : ''}> uke</label>
        <label style="margin:0;color:var(--tekst)"><input type="radio" name="trinn" value="mnd"${p && p.trinn === 'mnd' ? ' checked' : ''}> måned</label>
      </div>
    </div>
    <div class="rad"><button class="knapp" value="avbryt" formnovalidate>Avbryt</button><button class="knapp hoved" value="ok">${p ? 'Lagre' : 'Start plan'}</button></div>
    ${p ? '<button class="knapp fare full" style="margin-top:10px" value="slutt" formnovalidate>Avslutt planen</button>' : ''}
  </form>`;
  dlg.onclose = () => {
    if (dlg.returnValue === 'ok') {
      const ny = vaskPlan({ fra: dagKey(na), til: $('#planTil', dlg).value, fraKvote: +$('#antall', dlg).value, trinn: $('input[name=trinn]:checked', dlg).value });
      if (!ny) toast('Sluttdatoen må være fram i tid');
      else {
        S.plan = ny; S.sett = S.sett || mndKey(na); lagre();
        const n = nesteTrinn();
        toast(n ? `Plan startet. Ned til ${n.kvote} ${datoKort(n.dato)}` : 'Plan startet');
      }
    } else if (dlg.returnValue === 'slutt') {
      // Kvoten du står på nå blir månedskvoten videre.
      S.kvoter[mndKey(na)] = kvoteDag(na); S.plan = null; lagre(); toast('Planen er avsluttet');
    }
    tegn();
  };
  dlg.showModal();
}

// Adressen appen ligger på, og teksten som foreslås når den deles videre.
const appAdresse = () => new URL('./', location.href).href;
const deleTekst = () => `Jeg bruker Snuslogg for å få kontroll på snusen. Den er gratis, uten innlogging, og alt du registrerer blir liggende på din egen telefon. Prøv den her: ${appAdresse()}`;

function aapneOm() {
  const dlg = $('#dlg');
  dlg.innerHTML = `<form method="dialog" class="om">
    <h2 tabindex="-1" autofocus>Om Snuslogg</h2>
    <p>Snuslogg er laget for at du skal få oversikt og kontroll over snusbruken din. Du registrerer hver snus med ett trykk, og appen viser deg mønsteret: hvor mange, når på døgnet og hva det koster.</p>
    <p>Vil du trappe ned, kan du sette en dagskvote eller lage en plan fram mot en dato. Kanskje ender det med at du slutter, hvis det er et mål for deg. Tempoet bestemmer du selv.</p>
    <h3><span class="sol">☀</span> Soler</h3>
    <p>Hver gang du venter ut tiden til neste snus, får du en sol. En hel dag der du ventet hver gang, eller var helt snusfri, blir en soldag. Appen straffer ingenting. Den gir deg soler for det du får til.</p>
    <h3>Dataene er dine</h3>
    <p>Alt du registrerer blir liggende i nettleseren på denne enheten. Appen sender ingenting fra seg, og den har ingen innlogging, sporing eller reklame. Ingen andre kan se tallene dine, heller ikke den som har laget appen.</p>
    <p class="dempet liten">Det betyr også at loggen blir borte hvis du sletter nettleserdata eller bytter telefon. Ta en sikkerhetskopi under «Mer» innimellom.</p>
    <h3>Send appen videre</h3>
    <p>Kjenner du noen som kan ha glede av den? Send dem lenken. De får en helt tom app, og ingen av dine tall følger med.</p>
    <textarea id="deleTekst" rows="5" aria-label="Tekst du kan sende">${esc(deleTekst())}</textarea>
    <p class="dempet liten">Du kan endre teksten før du sender eller kopierer.</p>
    <div class="rad">
      ${navigator.share ? '<button type="button" class="knapp hoved" data-act="del">Del</button>' : ''}
      <button type="button" class="knapp${navigator.share ? '' : ' hoved'}" data-act="kopier">Kopier tekst</button>
    </div>
    <button class="knapp full" style="margin-top:10px">Lukk</button>
    ${lastetVersjon?.endret ? `<p class="dempet liten" style="margin:12px 0 0;text-align:center">Versjon: ${new Date(lastetVersjon.endret).toLocaleString('nb-NO', { dateStyle: 'medium', timeStyle: 'short' })}</p>` : ''}
  </form>`;
  dlg.onclose = null;
  dlg.showModal();
  // Uten dette gir nettleseren fokus til tekstfeltet nederst, og tastaturet spretter opp.
  $('h2', dlg).focus({ preventScroll: true });
  dlg.scrollTop = 0;
}

async function delApp() {
  try { await navigator.share({ title: 'Snuslogg', text: $('#deleTekst').value }); } catch { /* avbrutt av brukeren */ }
}

async function kopierDeleTekst(knapp) {
  const felt = $('#deleTekst');
  try { await navigator.clipboard.writeText(felt.value); }
  catch { felt.select(); document.execCommand('copy'); }
  knapp.textContent = 'Kopiert ✓';
  setTimeout(() => { knapp.textContent = 'Kopier tekst'; }, 2000);
}

function aapneVent() {
  const dlg = $('#dlg');
  dlg.innerHTML = `<form method="dialog">
    <h2>Ventetid</h2>
    <label style="color:var(--tekst);font-size:1rem"><input type="checkbox" id="ventPaa"${S.vent ? ' checked' : ''}> Vis ventetid mellom hver snus</label>
    <div class="felt">Står opp kl.${tellerHtml(S.vaken.fra, 0, 23)}</div>
    <div class="felt">Legger meg kl.${tellerHtml(S.vaken.til, 0, 23)}</div>
    <div class="rad"><button class="knapp" value="avbryt">Avbryt</button><button class="knapp hoved" value="ok">Lagre</button></div>
  </form>`;
  dlg.onclose = () => {
    if (dlg.returnValue === 'ok') {
      const [fra, til] = [...dlg.querySelectorAll('output')].map(o => +o.value);
      S.vent = $('#ventPaa', dlg).checked; S.vaken = { fra, til }; lagre(); toast('Lagret');
    }
    tegn();
  };
  dlg.showModal();
}

function aapneSpart() {
  const dlg = $('#dlg'), sp = spart(perDag());
  dlg.innerHTML = `<form method="dialog">
    <h2>Spart-teller</h2>
    <div class="felt">Startnivå: snus per dag før du begynte å trappe ned${tellerHtml(Math.round(S.start ?? sp?.start ?? 10), 1)}</div>
    <div class="felt">Snus per boks${tellerHtml(S.porsjoner, 1)}</div>
    <div class="rad"><button class="knapp" value="avbryt">Avbryt</button><button class="knapp hoved" value="ok">Lagre</button></div>
    <button class="knapp full" style="margin-top:10px" value="auto">Regn ut startnivået automatisk</button>
  </form>`;
  dlg.onclose = () => {
    const [start, porsjoner] = [...dlg.querySelectorAll('output')].map(o => +o.value);
    if (dlg.returnValue === 'ok') { S.start = start; S.porsjoner = porsjoner; lagre(); toast('Lagret'); }
    else if (dlg.returnValue === 'auto') { S.start = null; S.porsjoner = porsjoner; lagre(); toast('Startnivået regnes ut fra de første 7 dagene'); }
    tegn();
  };
  dlg.showModal();
}

function tellerHtml(verdi, min = 0, maks = 99) {
  return `<div class="teller" data-min="${min}" data-maks="${maks}"><button type="button" data-act="minus" aria-label="Lavere">−</button><output id="antall">${verdi}</output><button type="button" data-act="pluss" aria-label="Høyere">+</button></div>`;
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
  if (st.kvote != null) forslag = Math.min(forslag, Math.floor(st.kvote));
  if (tvunget && S.kvoter[mk] != null) forslag = S.kvoter[mk];

  let dom = '';
  if (st.kvote != null) {
    dom = st.snitt <= st.kvote
      ? `<p>Kvoten var ${kvTekst(st.kvote)} – du holdt deg innenfor i snitt. Bra jobba!</p>`
      : `<p>Kvoten var ${kvTekst(st.kvote)}, så snittet endte ${tall(st.snitt - st.kvote)} over.</p>`;
  }

  dlg.innerHTML = `<form method="dialog">
    <h2>${tvunget ? '' : 'Ny måned! '}Slik gikk ${navn}</h2>
    <div class="stortall">${tall(st.snitt)}</div>
    <p class="dempet">snus per dag i snitt · ${st.antall} snus på ${st.dager} ${st.dager === 1 ? 'dag' : 'dager'}${st.kroner ? ` · kjøpt for ${kr(st.kroner)}` : ''}</p>
    ${dom}
    ${S.plan ? `<p><strong>Du følger nedtrappingsplanen</strong><br><span class="dempet liten">Kvoten er nå ${kvoteDag(na)} om dagen og senkes automatisk.</span></p>
    <button class="knapp hoved full" value="behold">Videre</button>`
    : `<p><strong>Dagskvote i ${mndNavn(na.getFullYear(), na.getMonth())}</strong><br><span class="dempet liten">Forslaget er litt under snittet ditt. Små steg holder lenger enn store.</span></p>
    ${tellerHtml(forslag)}
    <div class="rad"><button class="knapp" value="behold">${gjeldende == null ? 'Ingen kvote' : `Behold ${gjeldende}`}</button><button class="knapp hoved" value="ok">Sett kvote</button></div>`}
  </form>`;
  dlg.onclose = () => {
    if (dlg.returnValue === 'ok') { S.kvoter[mk] = +$('#antall', dlg).value; toast(`Ny kvote: ${S.kvoter[mk]} om dagen`); }
    S.sett = mk; lagre(); tegn();
  };
  dlg.showModal();
}

// Spør om snusen kan vente litt når den tas før ventetiden er ute.
function aapneVentLitt(rest) {
  const dlg = $('#dlg'), kort = rest <= 10 * 60000;
  dlg.innerHTML = `<form method="dialog">
    <h2 tabindex="-1">${kort ? `Kan du vente ${varighet(rest)} til?` : 'Kan du vente 10 minutter?'}</h2>
    <p class="dempet">${kort ? 'Da er ventetiden ute, og neste snus gir en sol.' : 'Suget går ofte over av seg selv. Du kan alltid ta den om litt.'}</p>
    <button class="knapp hoved full" value="ja">Ja, jeg venter</button>
    <button class="knapp full" value="nei" style="margin-top:10px">Nei, ta en snus</button>
  </form>`;
  dlg.onclose = () => {
    if (dlg.returnValue === 'nei') leggTilSnus(Date.now(), true);
    else if (dlg.returnValue === 'ja') toast('Bra valgt. Du styrer, ikke snusen.');
  };
  dlg.returnValue = '';
  dlg.showModal();
  $('h2', dlg).focus({ preventScroll: true });
}

function sjekkNyMaaned() {
  const na = new Date(), mk = mndKey(na);
  if (S.sett === mk || $('#dlg').open) return;
  const harEldre = S.snus.length && S.snus[0] < new Date(na.getFullYear(), na.getMonth(), 1);
  if (!harEldre) { if (S.snus.length || S.sett) { S.sett = mk; lagre(); } return; }
  aapneOppsummering(false);
}

/* ---------- Handlinger ---------- */
const SOLTEKST = ['☀ Du ventet ut tiden. Bra jobba!', '☀ Tålmodig! En sol til samlingen.', '☀ Der holdt du ut. Sol fortjent.', '☀ Du styrer, ikke snusen.'];

// Fjerner én snus og solen den eventuelt ga.
function fjernSnus(i) {
  const [t] = S.snus.splice(i, 1), j = S.sol.indexOf(t);
  if (t === sisteLagtTil) regTil = 0;
  if (j >= 0 && !S.snus.includes(t)) S.sol.splice(j, 1);
}

function leggTilSnus(t, fraKnapp = false) {
  // Sol hvis ventetiden var ute da snusen ble tatt (og kvoten ikke var brukt opp).
  const v = ventetid(t), fikkSol = v != null && t >= v.neste;
  if (fikkSol) { S.sol.push(t); S.sol.sort((a, b) => a - b); }
  S.snus.push(t); S.snus.sort((a, b) => a - b);
  if (!S.sett) S.sett = mndKey(new Date());
  if (fraKnapp) {
    regTil = Date.now() + REG_MS;
    clearTimeout(regTimer);
    regTimer = setTimeout(oppdaterSidenSist, REG_MS + 50);
  }
  sisteLagtTil = t; valgtDag = dagKey(new Date(t)); lagre(); tegn();
  toast(fikkSol ? SOLTEKST[S.sol.length % SOLTEKST.length] : `Registrert kl. ${kl(t)}`, true);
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
  if (faneKnapp) { fane = faneKnapp.dataset.fane; valgtDag = null; tegn(); window.scrollTo(0, 0); return; }

  const treff = e.target.closest('.diagram [data-i]');
  if (treff) {
    const boks = treff.closest('.diagram'), d = diagramData[boks.dataset.diagram][+treff.dataset.i];
    if (d.dag) { valgtDag = d.dag; tegn(); return; }
    boks.querySelectorAll('.stolpe').forEach(s => s.classList.toggle('valgt', s.dataset.i === treff.dataset.i));
    const f = $('.forklaring', boks); f.textContent = d.tips; f.classList.remove('dempet');
    return;
  }

  const el = e.target.closest('[data-act]');
  if (!el) return;
  const act = el.dataset.act;

  if (act === 'snus') {
    const v = ventetid();
    if (v && Date.now() < v.neste) aapneVentLitt(v.neste - Date.now());
    else leggTilSnus(Date.now(), true);
  }
  else if (act === 'snus-tid') {
    const t = new Date($('#tidligere').value).getTime();
    if (!Number.isFinite(t)) return toast('Velg et tidspunkt først');
    if (t > Date.now() + 60000) return toast('Tidspunktet kan ikke være fram i tid');
    leggTilSnus(t);
  }
  else if (act === 'angre') {
    const i = S.snus.lastIndexOf(sisteLagtTil);
    if (i >= 0) { fjernSnus(i); lagre(); tegn(); }
    sisteLagtTil = null; toast('Angret');
  }
  else if (act === 'slett-snus') {
    const i = S.snus.indexOf(+el.dataset.t);
    if (i >= 0) { fjernSnus(i); lagre(); tegn(); }
  }
  else if (act === 'slett-kjop') {
    if (!confirm('Slette dette kjøpet?')) return;
    S.kjop = S.kjop.filter(k => k.id !== el.dataset.id); lagre(); tegn();
  }
  else if (act === 'pluss' || act === 'minus') {
    const boks = el.closest('.teller'), ut = $('output', boks), min = +(boks.dataset.min ?? 1);
    ut.value = Math.min(+(boks.dataset.maks ?? 99), Math.max(min, +ut.value + (act === 'pluss' ? 1 : -1)));
  }
  else if (act === 'kvote') aapneKvote();
  else if (act === 'oppsummering') aapneOppsummering(true);
  else if (act === 'plan') aapnePlan();
  else if (act === 'spart') aapneSpart();
  else if (act === 'vent') aapneVent();
  else if (act === 'om') aapneOm();
  else if (act === 'oppdater') location.reload();
  else if (act === 'del') delApp();
  else if (act === 'kopier') kopierDeleTekst(el);
  else if (act === 'vis-idag') { valgtDag = null; tegn(); }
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
  if (idag !== visDag) { visDag = idag; valgtDag = null; if (!$('#dlg').open) tegn(); }
  oppdaterSidenSist();
  sjekkNyMaaned();
}
setInterval(friskOpp, 30000);
document.addEventListener('visibilitychange', () => { if (!document.hidden) { friskOpp(); sjekkOppdatering(); } });

/* ---------- Oppdateringer ---------- */
// En app på hjemskjermen blir ofte bare vekket, ikke lastet på nytt. Derfor sjekker vi selv
// om app.js på nettet er nyere enn den som kjører, og tilbyr å laste inn på nytt.
let lastetVersjon = null;

async function hentVersjon() {
  try {
    const r = await fetch('app.js', { method: 'HEAD', cache: 'no-store' });
    if (!r.ok) return null;
    const endret = r.headers.get('Last-Modified'), merke = r.headers.get('ETag') || endret;
    return merke ? { merke, endret } : null;
  } catch { return null; }
}

async function sjekkOppdatering() {
  if (!location.protocol.startsWith('http')) return;
  const v = await hentVersjon();
  if (!v) return;
  if (!lastetVersjon) { lastetVersjon = v; return; }
  if (v.merke === lastetVersjon.merke) return;
  navigator.serviceWorker?.getRegistration().then(r => r?.update()).catch(() => {});
  const el = $('#toast');
  clearTimeout(toastTimer);
  el.innerHTML = '<span>Ny versjon er klar</span><button data-act="oppdater">Oppdater</button>';
  el.classList.add('vis');
}

tegn();
sjekkNyMaaned();
sjekkOppdatering();

if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}
