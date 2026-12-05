// Yksinkertaiset botit: bottisimulaatio (sim.js) ja paikallinen testaus käyttävät näitä.
import * as E from './engine.js';

const valitse = (taulu, rng) => taulu[Math.floor(rng() * taulu.length)];
const muut = (tila, id) => tila.pelaajat.map((p) => p.id).filter((x) => x !== id);

// Ennustusryhmien painot (mitä tavallinen pelaaja todennäköisesti veikkaa).
const PAINOT = { paivayo: 0.30, latvajuuret: 0.35, seitseman: 0.10, kaksoskapy: 0.08, jaljet: 0.10, kyy: 0.035, karhu: 0.035 };
const RYHMAN_TYYPIT = { paivayo: ['paiva', 'yo'], latvajuuret: ['latvat', 'juuret'], seitseman: ['seitseman'], kaksoskapy: ['kaksoskapy'], jaljet: ['jaljet'], kyy: ['kyy'], karhu: ['karhu'] };

function arvoEnnustus(sallitut, rng) {
  const yht = sallitut.reduce((s, r) => s + PAINOT[r], 0);
  let x = rng() * yht;
  let ryhma = sallitut[sallitut.length - 1];
  for (const r of sallitut) { x -= PAINOT[r]; if (x < 0) { ryhma = r; break; } }
  const tyyppi = valitse(RYHMAN_TYYPIT[ryhma], rng);
  return tyyppi === 'jaljet' ? { tyyppi, arvo: valitse(E.JALKIEN_ARVOT, rng) } : { tyyppi };
}

// Kortti on "tarpeellinen", jos sen maa on kädessä vain siinä kortissa (botti säästää sen voittoa varten).
function tarpeellinen(kasi, kortti) {
  const maa = E.PAKKA[kortti].maa;
  if (!maa) return false;
  return kasi.filter((k) => E.PAKKA[k].maa === maa).length <= 1;
}
const vapaaKortti = (kasi, efekti) =>
  kasi.find((k) => E.PAKKA[k].efekti === efekti && !tarpeellinen(kasi, k));

function lukitus(tila, id, rng) {
  const sallitut = E.sallitutRyhmat(tila, id);
  const t = { tyyppi: 'lukitse', ennustukset: [], kyvyt: {}, kortit: {} };
  if (!sallitut.length) return t;
  const kasi = [...tila.p[id].kasi];
  t.ennustukset.push(arvoEnnustus(sallitut, rng));
  const orava = vapaaKortti(kasi, 'oravan_katko');
  if (orava && rng() < 0.5) {
    t.kortit.orava = orava;
    kasi.splice(kasi.indexOf(orava), 1);
    t.ennustukset.push(arvoEnnustus(sallitut, rng));
  }
  const riski = t.ennustukset.some((e) => E.ENNUSTUKSET[e.tyyppi].riski);
  const mesi = vapaaKortti(kasi, 'mesimarja');
  if (mesi && riski) { t.kortit.mesimarja = mesi; kasi.splice(kasi.indexOf(mesi), 1); }
  const kartta = vapaaKortti(kasi, 'aarnikartta');
  if (kartta && rng() < 0.5) { t.kortit.aarnikartta = kartta; kasi.splice(kasi.indexOf(kartta), 1); }

  const karhu = tila.p[id].karhu;
  const ennustajat = E.muutPelaajat(tila).filter((x) => x !== id);
  if (karhu >= 10 && rng() < 0.5) t.kyvyt.kuningas = valitse(E.RYHMAT, rng);
  else if (karhu >= 7 && rng() < 0.25) t.kyvyt.haaste = true;
  else if (karhu >= 5 && rng() < 0.3) t.kyvyt.kaato = true;
  else if (karhu >= 3 && ennustajat.length && rng() < 0.25) t.kyvyt.vasta = valitse(ennustajat, rng);
  return t;
}

const osuuko = (tila, id, nopat) =>
  (tila.valinnat[id]?.ennustukset || []).filter((e) => E.ENNUSTUKSET[e.tyyppi].osuu(nopat[0], nopat[1], e.arvo)).length;

function haltijanPaatos(tila, rng) {
  if (!tila.nopat) return { tyyppi: 'heita' };
  const [a, b] = tila.nopat;
  const aarnivalkea = a === b && (a === 1 || a === 6 || tila.aarnikartta);
  if (!aarnivalkea && osuuko(tila, tila.saalis, tila.nopat) > 0 && rng() < 0.5) {
    return { tyyppi: 'uudelleen', noppa: rng() < 0.5 ? 0 : 1 };
  }
  return { tyyppi: 'hyvaksy' };
}

function revontuletPaatos(tila, id) {
  const kasi = tila.p[id].kasi;
  const kortti = kasi.find((k) => E.PAKKA[k].efekti === 'revontulet');
  if (tarpeellinen(kasi, kortti)) return { tyyppi: 'revontulet', ohita: true };
  const nyt = osuuko(tila, id, tila.nopat);
  for (const noppa of [0, 1]) for (const muutos of [1, -1]) {
    const n = [...tila.nopat];
    n[noppa] += muutos;
    if (n[noppa] < 1 || n[noppa] > 6) continue;
    if (osuuko(tila, id, n) > nyt) return { tyyppi: 'revontulet', noppa, muutos };
  }
  return { tyyppi: 'revontulet', ohita: true };
}

function jako(tila, v, rng) {
  const kohteet = muut(tila, v.kuka);
  const jako = {};
  for (let jaljella = v.maara; jaljella > 0;) {
    const id = valitse(kohteet, rng);
    if (!v.katot || (jako[id] || 0) < E.KATTO_PELAAJA) { jako[id] = (jako[id] || 0) + 1; jaljella--; }
  }
  return { tyyppi: 'jaa', velvoite: v.id, jako };
}

function reaktio(tila, id, rng) {
  const maara = tila.juomat.filter((j) => j.kuka === id && j.reagoitava).reduce((s, j) => s + j.maara, 0);
  if (maara >= 2) {
    for (const efekti of ['tervaskanto', 'peilijarvi', 'kuusen_suoja', 'metsan_kaiku']) {
      const kortti = vapaaKortti(tila.p[id].kasi, efekti);
      if (kortti) return { tyyppi: 'reagoi', kortti, kohde: valitse(muut(tila, id), rng) };
    }
  }
  return { tyyppi: 'reagoi', ohita: true };
}

export function bottiToiminto(tila, id, rng) {
  switch (tila.vaihe) {
    case 'valinta':
      if (id === tila.haltija) return { tyyppi: 'saalis', kohde: valitse(E.muutPelaajat(tila), rng) };
      return lukitus(tila, id, rng);
    case 'heitto': return haltijanPaatos(tila, rng);
    case 'revontulet': return revontuletPaatos(tila, id);
    case 'jako': {
      const v = tila.velvoitteet.find((x) => !x.tehty && x.kuka === id);
      if (v.laji === 'hiisi') return { tyyppi: 'annaHiisi', velvoite: v.id, kohde: valitse(muut(tila, id), rng) };
      return jako(tila, v, rng);
    }
    case 'reaktio': return reaktio(tila, id, rng);
  }
  throw new Error('Tuntematon vaihe ' + tila.vaihe);
}
