// Bottisimulaatio: node sim.js [pelejä per pelaajamäärä] [siemen]
// Tulostaa pelaajamäärittäin vuorot per peli, hörpyt per pelaaja per vuoro ja Aarnivalkeat per peli.
import * as E from './engine.js';
import { bottiToiminto } from './botit.js';

const PELEJA = Number(process.argv[2]) || 1000;
const SIEMEN = Number(process.argv[3]) || 12345;
const MAX_VUOROJA = 500;

// Toistettava satunnaislukugeneraattori (mulberry32).
function mulberry32(a) {
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------- Simulaatio ----------

function pelaaPeli(n, rng) {
  const pelaajat = Array.from({ length: n }, (_, i) => ({ id: 'p' + (i + 1), tonttu: 't' + (i + 1) }));
  let tila = E.uusiPeli({ pelaajat }, rng);
  while (tila.vaihe !== 'loppu' && tila.tilasto.vuoroja <= MAX_VUOROJA) {
    const id = E.odotetaan(tila)[0];
    tila = E.toiminto(tila, id, bottiToiminto(tila, id, rng), rng).tila;
  }
  const valmis = tila.vaihe === 'loppu';
  const vuoroja = valmis ? tila.tilasto.vuoroja : MAX_VUOROJA;
  const horpyt = Object.values(tila.tilasto.horpyt).reduce((a, b) => a + b, 0);
  return { valmis, vuoroja, horpyt, aarnivalkeat: tila.tilasto.aarnivalkeat, voittajia: tila.voittajat.length };
}

const mediaani = (t) => { const s = [...t].sort((a, b) => a - b); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const persentiili = (t, p) => [...t].sort((a, b) => a - b)[Math.min(t.length - 1, Math.floor(p * t.length))];
const f = (x, d = 2) => x.toFixed(d).replace('.', ',');

const rng = mulberry32(SIEMEN);
console.log(`Kännitonttu – bottisimulaatio: ${PELEJA} peliä per pelaajamäärä, siemen ${SIEMEN}, hörppykerroin 1\n`);
console.log('Pelaajia | Vuoroja mediaani (10–90 %) | Hörppyjä/pelaaja/vuoro | Aarnivalkeita/peli | Kesken (> ' + MAX_VUOROJA + ' vuoroa) | Jaettu voitto');
console.log('---------|---------------------------|------------------------|--------------------|---------------------|--------------');
for (let n = 3; n <= 8; n++) {
  const tulokset = [];
  for (let i = 0; i < PELEJA; i++) tulokset.push(pelaaPeli(n, rng));
  const vuorot = tulokset.map((r) => r.vuoroja);
  const kaikkiVuorot = vuorot.reduce((a, b) => a + b, 0);
  const horpyt = tulokset.reduce((s, r) => s + r.horpyt, 0);
  const aarni = tulokset.reduce((s, r) => s + r.aarnivalkeat, 0) / PELEJA;
  const kesken = tulokset.filter((r) => !r.valmis).length;
  const jaettu = tulokset.filter((r) => r.voittajia > 1).length;
  console.log(`${String(n).padStart(8)} | ${String(mediaani(vuorot)).padStart(6)} (${persentiili(vuorot, 0.1)}–${persentiili(vuorot, 0.9)})`.padEnd(37) +
    ` | ${f(horpyt / (n * kaikkiVuorot)).padStart(22)} | ${f(aarni).padStart(18)} | ${String(kesken).padStart(19)} | ${String(jaettu).padStart(12)}`);
}
