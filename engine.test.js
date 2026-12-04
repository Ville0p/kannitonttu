// Sääntömoottorin yksikkötestit: node --test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as E from './engine.js';

// ---------- Apuvälineet ----------

// rng, joka palauttaa annetut arvot ja sen jälkeen 0.5. N(v) = arvo, josta noppa antaa v.
const N = (v) => (v - 1) / 6 + 0.001;
const jono = (...arvot) => { let i = 0; return () => (i < arvot.length ? arvot[i++] : 0.5); };

// Peli, jossa Haltija on p1 ja pata 1.
function peli(n = 3, asetukset = {}) {
  const pelaajat = Array.from({ length: n }, (_, i) => ({ id: 'p' + (i + 1), tonttu: 't' + (i + 1) }));
  return E.uusiPeli({ pelaajat, ...asetukset }, () => 0);
}
const teko = (t, kuka, toiminto, rng) => E.toiminto(t, kuka, toiminto, rng).tila;
const e = (tyyppi, arvo) => ({ ennustukset: [{ tyyppi, arvo }] });

// Antaa pelaajalle kortin pakasta (efekti ja haluttaessa maa). Palauttaa kortin tunnuksen.
function anna(t, id, efekti, maa) {
  const k = t.pakka.find((x) => E.PAKKA[x].efekti === efekti && (maa === undefined || E.PAKKA[x].maa === maa));
  t.pakka.splice(t.pakka.indexOf(k), 1);
  t.p[id].kasi.push(k);
  return k;
}

// Pelaa vuoron jakoon asti: Saalis, lukitukset, heitto ja valinnainen uudelleenheitto.
function kierros(t, { saalis = 'p2', lukot, nopat, uudelleen, revontulet }) {
  const rng = jono(N(nopat[0]), N(nopat[1]), ...(uudelleen ? [N(uudelleen.arvo)] : []));
  const h = t.haltija;
  t = teko(t, h, { tyyppi: 'saalis', kohde: saalis });
  for (const [id, valinta] of Object.entries(lukot)) t = teko(t, id, { tyyppi: 'lukitse', ...valinta });
  assert.equal(t.vaihe, 'heitto');
  t = teko(t, h, { tyyppi: 'heita' }, rng);
  t = uudelleen ? teko(t, h, { tyyppi: 'uudelleen', noppa: uudelleen.noppa }, rng) : teko(t, h, { tyyppi: 'hyvaksy' }, rng);
  if (t.vaihe === 'revontulet') t = teko(t, t.revontuletOdottaa, revontulet || { tyyppi: 'revontulet', ohita: true }, rng);
  return t;
}

// Jakaa avoimet hörpyt tasaisesti muille ja ohittaa reaktiot.
function autoJako(t) {
  while (t.vaihe === 'jako') {
    const v = t.velvoitteet.find((x) => !x.tehty);
    const muut = t.pelaajat.map((p) => p.id).filter((id) => id !== v.kuka);
    if (v.laji === 'hiisi') { t = teko(t, v.kuka, { tyyppi: 'annaHiisi', velvoite: v.id, kohde: muut[0] }); continue; }
    const jako = {};
    for (let jaljella = v.maara, i = 0; jaljella > 0; i++) {
      const id = muut[i % muut.length];
      if (!v.katot || (jako[id] || 0) < 3) { jako[id] = (jako[id] || 0) + 1; jaljella--; }
    }
    t = teko(t, v.kuka, { tyyppi: 'jaa', velvoite: v.id, jako });
  }
  while (t.vaihe === 'reaktio') t = teko(t, E.odotetaan(t)[0], { tyyppi: 'reagoi', ohita: true });
  return t;
}
// Vuoron juomat: kesken olevan vuoron tai, jos vuoro jo päättyi, edellisen vuoron.
const vuoronJuomat = (t) => (['jako', 'reaktio'].includes(t.vaihe) ? t.juomat : t.edellinen.juomat);
const juotu = (t, id) => vuoronJuomat(t).filter((j) => j.kuka === id).reduce((s, j) => s + j.maara, 0);
const velvoitteet = (t, id) => t.velvoitteet.filter((v) => v.kuka === id && v.laji === 'jako');

// ---------- Aloitus, pakka ja tontut ----------

test('pelaajia 3–8 ja kerroin ½, 1 tai 2', () => {
  assert.throws(() => peli(2), E.SaantoVirhe);
  assert.throws(() => peli(9), E.SaantoVirhe);
  assert.throws(() => peli(3, { kerroin: 3 }), E.SaantoVirhe);
  assert.doesNotThrow(() => peli(8, { kerroin: 0.5 }));
});

test('tontut: kaikille eri tonttu, uudelleenarvonta antaa vapaan tontun', () => {
  const kaikki = ['a', 'b', 'c', 'd', 'e'];
  const arvotut = E.arvoTontut(4, kaikki, Math.random);
  assert.equal(new Set(arvotut).size, 4);
  for (let i = 0; i < 50; i++) assert.ok(!arvotut.includes(E.arvoUusiTonttu(arvotut, kaikki, Math.random)));
  assert.throws(() => E.uusiPeli({ pelaajat: [{ id: 'a', tonttu: 'x' }, { id: 'b', tonttu: 'x' }, { id: 'c', tonttu: 'y' }] }), E.SaantoVirhe);
});

test('pakka: 36 korttia, 33 maallista (9/8/8/8) ja 3 Hiittä, kappalemäärät oikein', () => {
  const kortit = Object.values(E.PAKKA);
  assert.equal(kortit.length, 36);
  const maat = {};
  const efektit = {};
  for (const k of kortit) { maat[k.maa] = (maat[k.maa] || 0) + 1; efektit[k.efekti] = (efektit[k.efekti] || 0) + 1; }
  assert.deepEqual(maat, { kuusi: 9, sammal: 8, mustikka: 8, sieni: 8, null: 3 });
  assert.deepEqual(efektit, { metsan_kaiku: 6, kuusen_suoja: 6, mesimarja: 5, oravan_katko: 5, pollon_silma: 5, peilijarvi: 2, tervaskanto: 2, revontulet: 1, aarnikartta: 1, hiisi: 3 });
  for (const [efekti, kpl] of Object.entries(efektit)) {
    if (efekti === 'hiisi') continue;
    const maaMaarat = E.MAAT.map((m) => kortit.filter((k) => k.efekti === efekti && k.maa === m).length);
    assert.ok(Math.max(...maaMaarat) - Math.min(...maaMaarat) <= 1, efekti + ' maat tasan');
    assert.equal(maaMaarat.reduce((a, b) => a + b), kpl);
  }
});

test('pakka loppuu: poistopakka sekoitetaan uudeksi pakaksi', () => {
  let t = peli();
  t.poisto = [...t.pakka];
  t.pakka = [];
  t = kierros(t, { saalis: 'p2', lukot: { p2: e('seitseman'), p3: e('paiva') }, nopat: [3, 4] });
  assert.equal(t.p.p2.kasi.length, 1);
  assert.equal(t.poisto.length, 0);
  assert.equal(t.pakka.length, 35);
});

// ---------- Vuoron kulku ----------

test('vuoron alussa pataan lisätään 1, enintään 15', () => {
  let t = peli();
  assert.equal(t.pata, 1);
  t = autoJako(kierros(t, { lukot: { p2: e('paiva'), p3: e('paiva') }, nopat: [2, 4] }));
  assert.equal(t.pata, 2);
  t.pata = 15;
  t = autoJako(kierros(t, { saalis: 'p3', lukot: { p1: e('paiva'), p3: e('paiva') }, nopat: [2, 4] }));
  assert.equal(t.pata, 15);
});

test('Saalis on joku muu kuin Haltija; Haltija ei ennusta; heitto vasta kun kaikki ovat lukinneet', () => {
  let t = peli();
  assert.throws(() => teko(t, 'p1', { tyyppi: 'saalis', kohde: 'p1' }), E.SaantoVirhe);
  assert.throws(() => teko(t, 'p2', { tyyppi: 'saalis', kohde: 'p3' }), E.SaantoVirhe);
  assert.throws(() => teko(t, 'p1', { tyyppi: 'lukitse', ...e('paiva') }), E.SaantoVirhe);
  t = teko(t, 'p1', { tyyppi: 'saalis', kohde: 'p2' });
  t = teko(t, 'p2', { tyyppi: 'lukitse', ...e('paiva') });
  assert.equal(t.vaihe, 'valinta');
  assert.throws(() => teko(t, 'p1', { tyyppi: 'heita' }), E.SaantoVirhe);
  assert.throws(() => teko(t, 'p2', { tyyppi: 'lukitse', ...e('yo') }), E.SaantoVirhe);
  t = teko(t, 'p3', { tyyppi: 'lukitse', ...e('yo') });
  assert.equal(t.vaihe, 'heitto');
});

test('lukitsematon pelaaja ohitetaan: ei juo eikä jaa', () => {
  let t = peli(4);
  t = teko(t, 'p1', { tyyppi: 'saalis', kohde: 'p2' });
  t = teko(t, 'p2', { tyyppi: 'lukitse', ...e('yo') });
  t = teko(t, 'p3', { tyyppi: 'lukitse', ...e('yo') });
  t = teko(t, 'p1', { tyyppi: 'ohita', kohde: 'p4' });
  t = teko(t, 'p1', { tyyppi: 'heita' }, jono(N(2), N(4)));
  t = teko(t, 'p1', { tyyppi: 'hyvaksy' });
  t = autoJako(t);
  assert.equal(t.edellinen.yhteensa.p4, 0);
  assert.ok(t.edellinen.yhteensa.p2 >= 1);
});

// ---------- Ennustukset ----------

test('Päivä/Yö: osuma ei juota, ohilyönti juottaa panoksen 1', () => {
  const t = kierros(peli(), { saalis: 'p3', lukot: { p2: e('paiva'), p3: e('yo') }, nopat: [2, 4] });
  assert.equal(juotu(t, 'p2'), 0);
  assert.equal(juotu(t, 'p3'), 1);
});

test('Latvat/Juuret: osuma jakaa 1 ja antaa neulasen; 3 neulasta = kortti ja nollaus', () => {
  let t = peli();
  t.p.p2.neulaset = 2;
  t = kierros(t, { saalis: 'p2', lukot: { p2: e('latvat'), p3: e('juuret') }, nopat: [4, 5] });
  assert.equal(t.p.p2.neulaset, 0);
  assert.equal(t.p.p2.kasi.length, 1);
  assert.equal(velvoitteet(t, 'p2')[0].maara, 1);
  assert.equal(juotu(t, 'p3'), 1);
  t = kierros(peli(), { saalis: 'p2', lukot: { p2: e('juuret'), p3: e('latvat') }, nopat: [1, 2] });
  assert.equal(t.p.p2.neulaset, 1);
  assert.equal(t.p.p2.kasi.length, 0);
});

test('summa 7: Latvat ja Juuret menevät ohi', () => {
  const t = kierros(peli(), { saalis: 'p2', lukot: { p2: e('latvat'), p3: e('juuret') }, nopat: [3, 4] });
  assert.equal(juotu(t, 'p2'), 1);
  assert.equal(juotu(t, 'p3'), 1);
  assert.equal(t.p.p2.karhu, 0);
});

test('Seitsemän veljestä: jakaa 2 ja saa kortin', () => {
  const t = kierros(peli(), { saalis: 'p3', lukot: { p2: e('seitseman'), p3: e('paiva') }, nopat: [3, 4] });
  assert.equal(velvoitteet(t, 'p2')[0].maara, 2);
  assert.equal(t.p.p2.kasi.length, 1);
});

test('Kaksoskäpy: tuplat jakavat 2 ja antavat kortin', () => {
  const t = kierros(peli(), { saalis: 'p3', lukot: { p2: e('kaksoskapy'), p3: e('paiva') }, nopat: [3, 3] });
  assert.equal(velvoitteet(t, 'p2')[0].maara, 2);
  assert.equal(t.p.p2.kasi.length, 1);
});

test('Jäljet: summa 3–6 tai 8–11, osuma jakaa |S−7| ja antaa kortin', () => {
  assert.throws(() => teko(peli(), 'p2', { tyyppi: 'lukitse', ...e('jaljet', 7) }), E.SaantoVirhe);
  assert.throws(() => teko(peli(), 'p2', { tyyppi: 'lukitse', ...e('jaljet', 12) }), E.SaantoVirhe);
  let t = kierros(peli(), { saalis: 'p3', lukot: { p2: e('jaljet', 10), p3: e('paiva') }, nopat: [4, 6] });
  assert.equal(velvoitteet(t, 'p2')[0].maara, 3);
  assert.equal(t.p.p2.kasi.length, 1);
  t = kierros(peli(), { saalis: 'p3', lukot: { p2: e('jaljet', 4), p3: e('paiva') }, nopat: [1, 3] });
  assert.equal(velvoitteet(t, 'p2')[0].maara, 3);
});

test('Kyyn silmät ja Karhun kaksitoista: jakavat 5 ja antavat 2 korttia', () => {
  let t = kierros(peli(), { saalis: 'p3', lukot: { p2: e('kyy'), p3: e('paiva') }, nopat: [1, 2], uudelleen: { noppa: 1, arvo: 1 } });
  assert.deepEqual(t.nopat, [1, 1]);
  assert.equal(velvoitteet(t, 'p2')[0].maara, 5);
  assert.equal(t.p.p2.kasi.length, 2);
  t = kierros(peli(), { saalis: 'p3', lukot: { p2: e('karhu'), p3: e('paiva') }, nopat: [6, 5], uudelleen: { noppa: 1, arvo: 6 } });
  assert.equal(velvoitteet(t, 'p2')[0].maara, 5);
  assert.equal(t.p.p2.kasi.length, 2);
});

test('katot: osumasta enintään 6, samalle pelaajalle enintään 3', () => {
  let t = peli(4);
  t.p.p2.karhu = 5;
  t = kierros(t, { saalis: 'p3', lukot: { p2: { ...e('kyy'), kyvyt: { kaato: true } }, p3: e('paiva'), p4: e('paiva') }, nopat: [1, 2], uudelleen: { noppa: 1, arvo: 1 } });
  const v = velvoitteet(t, 'p2')[0];
  assert.equal(v.maara, 6);
  assert.throws(() => teko(t, 'p2', { tyyppi: 'jaa', velvoite: v.id, jako: { p3: 4, p4: 2 } }), E.SaantoVirhe);
  assert.throws(() => teko(t, 'p2', { tyyppi: 'jaa', velvoite: v.id, jako: { p3: 3, p4: 2 } }), E.SaantoVirhe);
  assert.throws(() => teko(t, 'p2', { tyyppi: 'jaa', velvoite: v.id, jako: { p2: 3, p4: 3 } }), E.SaantoVirhe);
  t = teko(t, 'p2', { tyyppi: 'jaa', velvoite: v.id, jako: { p3: 3, p4: 3 } });
  assert.equal(juotu(t, 'p3'), 3);
});

test('osuja jakaa hörppynsä haluamilleen pelaajille', () => {
  let t = kierros(peli(4), { saalis: 'p3', lukot: { p2: e('seitseman'), p3: e('paiva'), p4: e('paiva') }, nopat: [3, 4] });
  const v = velvoitteet(t, 'p2')[0];
  t = teko(t, 'p2', { tyyppi: 'jaa', velvoite: v.id, jako: { p4: 2 } });
  assert.equal(juotu(t, 'p4'), 1 + 2);
});

// ---------- Haltija ----------

test('Saalis lyö ohi: Haltija jakaa 2. Saalis osuu: Haltija juo 1', () => {
  let t = kierros(peli(), { saalis: 'p2', lukot: { p2: e('yo'), p3: e('paiva') }, nopat: [2, 4] });
  assert.equal(velvoitteet(t, 'p1')[0].maara, 2);
  t = kierros(peli(), { saalis: 'p2', lukot: { p2: e('paiva'), p3: e('yo') }, nopat: [2, 4] });
  assert.equal(t.edellinen.yhteensa.p1, 1);
});

test('Haltijan tuplat (lopullinen heitto) antavat Haltijalle kortin', () => {
  let t = kierros(peli(), { saalis: 'p2', lukot: { p2: e('paiva'), p3: e('paiva') }, nopat: [2, 2] });
  assert.equal(t.p.p1.kasi.length, 1);
  t = kierros(peli(), { saalis: 'p2', lukot: { p2: e('paiva'), p3: e('paiva') }, nopat: [2, 2], uudelleen: { noppa: 0, arvo: 4 } });
  assert.equal(t.p.p1.kasi.length, 0);
});

test('uudelleenheitto: Haltija juo 1, heittää valitsemansa nopan, vain kerran', () => {
  let t = peli();
  const rng = jono(N(2), N(5), N(3));
  t = teko(t, 'p1', { tyyppi: 'saalis', kohde: 'p2' });
  t = teko(t, 'p2', { tyyppi: 'lukitse', ...e('paiva') });
  t = teko(t, 'p3', { tyyppi: 'lukitse', ...e('paiva') });
  t = teko(t, 'p1', { tyyppi: 'heita' }, rng);
  const ennen = t;
  t = teko(t, 'p1', { tyyppi: 'uudelleen', noppa: 1 }, rng);
  assert.deepEqual(t.nopat, [2, 3]);
  assert.equal(juotu(t, 'p1'), 1);
  assert.throws(() => teko(t, 'p1', { tyyppi: 'uudelleen', noppa: 0 }, rng), E.SaantoVirhe);
  assert.throws(() => teko(ennen, 'p2', { tyyppi: 'uudelleen', noppa: 0 }, rng), E.SaantoVirhe);
});

// ---------- Aarnivalkea ----------

test('Aarnivalkea 1+1 Miina: pata tasan ohilyöneille (ylöspäin), pata nollautuu', () => {
  let t = peli(4);
  t.pata = 5;
  t = kierros(t, { saalis: 'p3', lukot: { p2: e('paiva'), p3: e('yo'), p4: e('latvat') }, nopat: [1, 1] });
  assert.equal(t.aarnivalkea.laji, 'miina');
  assert.equal(juotu(t, 'p3'), 1 + 3);
  assert.equal(juotu(t, 'p4'), 1 + 3);
  assert.equal(juotu(t, 'p2'), 0);
  assert.equal(t.pata, 0);
  assert.equal(t.tilasto.aarnivalkeat, 1);
});

test('Aarnivalkea ei syty uudelleenheitolla eikä Revontulilla', () => {
  let t = peli();
  t.pata = 5;
  t = kierros(t, { saalis: 'p3', lukot: { p2: e('paiva'), p3: e('yo') }, nopat: [1, 3], uudelleen: { noppa: 1, arvo: 1 } });
  assert.equal(t.aarnivalkea, null);
  assert.equal(t.pata, 5);
  t = peli();
  anna(t, 'p3', 'revontulet');
  t = kierros(t, { saalis: 'p3', lukot: { p2: e('paiva'), p3: e('yo') }, nopat: [2, 1], revontulet: { tyyppi: 'revontulet', noppa: 0, muutos: -1 } });
  assert.deepEqual(t.nopat, [1, 1]);
  assert.equal(t.aarnivalkea, null);
});

test('Aarnivalkea 6+6 Kultakaivos: Karhun kaksitoista ennustaneet jakavat padan, muuten Haltija', () => {
  let t = peli(4);
  t.pata = 5;
  t = kierros(t, { saalis: 'p4', lukot: { p2: e('karhu'), p3: e('karhu'), p4: e('paiva') }, nopat: [6, 6] });
  const kulta = t.velvoitteet.filter((v) => v.syy === 'kultakaivos');
  assert.deepEqual(kulta.map((v) => [v.kuka, v.maara, v.katot, v.reagoitava]), [['p2', 3, false, false], ['p3', 3, false, false]]);
  assert.equal(t.pata, 0);
  // Ei kattoja: 3 + 3 + 3 hörppyä yhdelle on sallittu
  t = peli(4);
  t.pata = 9;
  t = kierros(t, { saalis: 'p4', lukot: { p2: e('paiva'), p3: e('paiva'), p4: e('yo') }, nopat: [6, 6] });
  const v = t.velvoitteet.find((x) => x.syy === 'kultakaivos');
  assert.equal(v.kuka, 'p1');
  assert.equal(v.maara, 9);
  t = teko(t, 'p1', { tyyppi: 'jaa', velvoite: v.id, jako: { p2: 9 } });
  assert.equal(juotu(t, 'p2'), 9);
});

test('Aarnipata säilyy uuteen erään samassa pelihuoneessa', () => {
  let t = peli();
  t.pata = 7;
  t.p.p2.kasi = ['k01'];
  const uusi = E.uusiEra(t, () => 0);
  assert.equal(uusi.era, 2);
  assert.equal(uusi.pata, 8);
  assert.equal(uusi.p.p2.kasi.length, 0);
  assert.equal(uusi.pakka.length, 36);
});

// ---------- Hörppykerroin ----------

test('hörppykerroin kerrotaan juomiin ja pyöristetään ylöspäin', () => {
  let t = kierros(peli(3, { kerroin: 0.5 }), { saalis: 'p2', lukot: { p2: e('yo'), p3: e('yo') }, nopat: [2, 4] });
  assert.equal(juotu(t, 'p3'), 1);
  t = kierros(peli(3, { kerroin: 2 }), { saalis: 'p2', lukot: { p2: e('yo'), p3: e('yo') }, nopat: [2, 4] });
  assert.equal(juotu(t, 'p3'), 2);
  // Jaetut hörpyt kerrotaan
  t = kierros(peli(3, { kerroin: 2 }), { saalis: 'p3', lukot: { p2: e('seitseman'), p3: e('latvat') }, nopat: [3, 4] });
  t = teko(t, 'p2', { tyyppi: 'jaa', velvoite: velvoitteet(t, 'p2')[0].id, jako: { p3: 2 } });
  assert.equal(juotu(t, 'p3'), 2 + 4);
});

test('hörppykerroin koskee padan osuuksia (pata kerätään kertoimettomana)', () => {
  for (const [kerroin, odotus] of [[2, 6 + 2], [0.5, 2 + 1]]) {
    let t = peli(4, { kerroin });
    t.pata = 5;
    t = kierros(t, { saalis: 'p2', lukot: { p2: e('paiva'), p3: e('yo'), p4: e('yo') }, nopat: [1, 1] });
    assert.equal(juotu(t, 'p3'), odotus, 'kerroin ' + kerroin);
  }
  let t = peli(4, { kerroin: 2 });
  t.pata = 5;
  t = kierros(t, { saalis: 'p4', lukot: { p2: e('karhu'), p3: e('karhu'), p4: e('paiva') }, nopat: [6, 6] });
  assert.equal(t.velvoitteet.find((v) => v.syy === 'kultakaivos').maara, 6);
});

// ---------- Karhunvoima ----------

test('karhunvoima +1 riskiennustuksen ohilyönnistä, enintään 10', () => {
  let t = peli();
  t.p.p2.karhu = 9;
  t = kierros(t, { saalis: 'p2', lukot: { p2: e('seitseman'), p3: e('yo') }, nopat: [2, 4] });
  assert.equal(t.p.p2.karhu, 10);
  assert.equal(t.p.p3.karhu, 0);
  t = peli();
  t.p.p2.karhu = 10;
  t = kierros(t, { saalis: 'p2', lukot: { p2: e('kyy'), p3: e('yo') }, nopat: [2, 4] });
  assert.equal(t.p.p2.karhu, 10);
});

test('kyvyt maksavat karhunvoimaa, eikä voima saa riittämättä', () => {
  let t = peli();
  t.p.p2.karhu = 4;
  assert.throws(() => teko(t, 'p2', { tyyppi: 'lukitse', ...e('paiva'), kyvyt: { kaato: true } }), E.SaantoVirhe);
  t = teko(t, 'p2', { tyyppi: 'lukitse', ...e('paiva'), kyvyt: { vasta: 'p3' } });
  assert.equal(t.p.p2.karhu, 1);
});

test('Vastaennustus (3): kohteen ohilyönti → jaat 2, osuma → juot 1', () => {
  let t = peli(4);
  t.p.p2.karhu = 3;
  t = kierros(t, { saalis: 'p4', lukot: { p2: { ...e('paiva'), kyvyt: { vasta: 'p3' } }, p3: e('yo'), p4: e('paiva') }, nopat: [2, 4] });
  assert.deepEqual(velvoitteet(t, 'p2').map((v) => [v.maara, v.syy]), [[2, 'vastaennustus']]);
  t = peli(4);
  t.p.p2.karhu = 3;
  t = kierros(t, { saalis: 'p4', lukot: { p2: { ...e('paiva'), kyvyt: { vasta: 'p3' } }, p3: e('paiva'), p4: e('paiva') }, nopat: [2, 4] });
  assert.equal(juotu(t, 'p2'), 1);
  assert.throws(() => teko(peli(), 'p2', { tyyppi: 'lukitse', ...e('paiva'), kyvyt: { vasta: 'p1' } }), E.SaantoVirhe);
});

test('Kaatoennustus (5): panos 2 ja osuman jaettavat tuplataan', () => {
  let t = peli();
  t.p.p2.karhu = 5;
  t = kierros(t, { saalis: 'p3', lukot: { p2: { ...e('yo'), kyvyt: { kaato: true } }, p3: e('paiva') }, nopat: [2, 4] });
  assert.equal(juotu(t, 'p2'), 2);
  assert.equal(t.p.p2.karhu, 0);
  t = peli();
  t.p.p2.karhu = 5;
  t = kierros(t, { saalis: 'p3', lukot: { p2: { ...e('seitseman'), kyvyt: { kaato: true } }, p3: e('paiva') }, nopat: [3, 4] });
  assert.equal(velvoitteet(t, 'p2')[0].maara, 4);
});

test('Haltijan haaste (7): osuma → seuraava Haltija ja järjestys jatkuu hänestä; ohi → juo 2 lisää', () => {
  let t = peli(4);
  t.p.p2.karhu = 7;
  t.p.p3.karhu = 7;
  t = teko(t, 'p1', { tyyppi: 'saalis', kohde: 'p4' });
  t = teko(t, 'p3', { tyyppi: 'lukitse', ...e('paiva'), kyvyt: { haaste: true } });
  t = teko(t, 'p2', { tyyppi: 'lukitse', ...e('paiva'), kyvyt: { haaste: true } });
  t = teko(t, 'p4', { tyyppi: 'lukitse', ...e('paiva') });
  t = teko(t, 'p1', { tyyppi: 'heita' }, jono(N(2), N(4)));
  t = autoJako(teko(t, 'p1', { tyyppi: 'hyvaksy' }));
  assert.equal(t.haltija, 'p3', 'ensin lukinnut voittaa');
  t = autoJako(kierros(t, { saalis: 'p1', lukot: { p1: e('paiva'), p2: e('paiva'), p4: e('paiva') }, nopat: [2, 4] }));
  assert.equal(t.haltija, 'p4');
  t = peli();
  t.p.p2.karhu = 7;
  t = kierros(t, { saalis: 'p3', lukot: { p2: { ...e('yo'), kyvyt: { haaste: true } }, p3: e('paiva') }, nopat: [2, 4] });
  assert.equal(juotu(t, 'p2'), 1 + 2);
});

test('Metsän kuningas (10): valittu ennustustyyppi on kaikilta kielletty seuraavalla vuorolla', () => {
  let t = peli();
  t.p.p2.karhu = 10;
  t = autoJako(kierros(t, { saalis: 'p3', lukot: { p2: { ...e('paiva'), kyvyt: { kuningas: 'karhu' } }, p3: e('paiva') }, nopat: [2, 4] }));
  assert.deepEqual(t.kielletyt, ['karhu']);
  assert.equal(t.p.p2.karhu, 0);
  assert.throws(() => teko(t, 'p3', { tyyppi: 'lukitse', ...e('karhu') }), E.SaantoVirhe);
  t = autoJako(kierros(t, { saalis: 'p3', lukot: { p1: e('paiva'), p3: e('paiva') }, nopat: [2, 4] }));
  assert.deepEqual(t.kielletyt, []);
});

// ---------- Kortit ----------

test('efektin käyttö vie kortin poistopakkaan', () => {
  let t = peli();
  const k = anna(t, 'p2', 'mesimarja');
  t = teko(t, 'p2', { tyyppi: 'lukitse', ...e('paiva'), kortit: { mesimarja: k } });
  assert.ok(!t.p.p2.kasi.includes(k));
  assert.ok(t.poisto.includes(k));
  assert.throws(() => teko(peli(), 'p2', { tyyppi: 'lukitse', ...e('paiva'), kortit: { mesimarja: k } }), E.SaantoVirhe);
});

test('Mesimarja: osuman jaettavat tuplataan, eivätkä katot koske niihin', () => {
  let t = peli(4);
  const k = anna(t, 'p2', 'mesimarja');
  t = kierros(t, { saalis: 'p3', lukot: { p2: { ...e('kyy'), kortit: { mesimarja: k } }, p3: e('paiva'), p4: e('paiva') }, nopat: [1, 2], uudelleen: { noppa: 1, arvo: 1 } });
  const v = velvoitteet(t, 'p2')[0];
  assert.equal(v.maara, 10);
  t = teko(t, 'p2', { tyyppi: 'jaa', velvoite: v.id, jako: { p3: 4, p4: 6 } });
  assert.equal(juotu(t, 'p4'), 6);
});

test('Oravan kätkö: kaksi ennustusta, kumpikin ratkaistaan; Saalis osuu, jos kumpi tahansa osuu', () => {
  let t = peli();
  const k = anna(t, 'p2', 'oravan_katko');
  assert.throws(() => teko(t, 'p2', { tyyppi: 'lukitse', ...e('paiva'), kortit: { orava: k } }), E.SaantoVirhe);
  t = kierros(t, { saalis: 'p2', lukot: { p2: { ennustukset: [{ tyyppi: 'paiva' }, { tyyppi: 'latvat' }], kortit: { orava: k } }, p3: e('paiva') }, nopat: [4, 5] });
  assert.equal(juotu(t, 'p2'), 1);
  assert.equal(velvoitteet(t, 'p2')[0].maara, 1);
  assert.equal(juotu(t, 'p1'), 1, 'Saalis osui');
});

test('Pöllön silmä: käytetään ennen lukitusta toiseen ennustajaan', () => {
  let t = peli(4);
  const k = anna(t, 'p2', 'pollon_silma');
  assert.throws(() => teko(t, 'p2', { tyyppi: 'pollo', kortti: k, kohde: 'p1' }), E.SaantoVirhe);
  t = teko(t, 'p2', { tyyppi: 'pollo', kortti: k, kohde: 'p3' });
  assert.deepEqual(t.pollot.p2, ['p3']);
  assert.ok(t.poisto.includes(k));
  t = teko(t, 'p2', { tyyppi: 'lukitse', ...e('paiva') });
  assert.throws(() => teko(t, 'p2', { tyyppi: 'pollo', kortti: anna(t, 'p2', 'pollon_silma'), kohde: 'p3' }), E.SaantoVirhe);
});

test('Revontulet: heiton jälkeen yhtä noppaa ±1 (1–6) ennen ratkaisua', () => {
  let t = peli();
  const k = anna(t, 'p3', 'revontulet');
  t = kierros(t, { saalis: 'p2', lukot: { p2: e('seitseman'), p3: e('paiva') }, nopat: [3, 3], revontulet: { tyyppi: 'revontulet', noppa: 1, muutos: 1 } });
  assert.deepEqual(t.nopat, [3, 4]);
  assert.equal(velvoitteet(t, 'p2')[0].maara, 2);
  assert.ok(t.poisto.includes(k));
  assert.equal(t.p.p1.kasi.length, 0, 'lopullinen heitto ei ole tupla');
  // 6+6 ei syty, kun Revontulet muuttaa noppaa
  t = peli();
  anna(t, 'p3', 'revontulet');
  t = teko(t, 'p1', { tyyppi: 'saalis', kohde: 'p2' });
  t = teko(t, 'p2', { tyyppi: 'lukitse', ...e('paiva') });
  t = teko(t, 'p3', { tyyppi: 'lukitse', ...e('paiva') });
  t = teko(t, 'p1', { tyyppi: 'heita' }, jono(N(6), N(6)));
  t = teko(t, 'p1', { tyyppi: 'hyvaksy' });
  assert.throws(() => teko(t, 'p3', { tyyppi: 'revontulet', noppa: 0, muutos: 1 }), E.SaantoVirhe);
  t = teko(t, 'p3', { tyyppi: 'revontulet', noppa: 0, muutos: -1 });
  assert.equal(t.aarnivalkea, null);
});

test('Tervaskanto: et juo mitään tämän vuoron aikana', () => {
  let t = peli();
  const k = anna(t, 'p3', 'tervaskanto');
  t = kierros(t, { saalis: 'p2', lukot: { p2: e('seitseman'), p3: e('latvat') }, nopat: [3, 4] });
  t = teko(t, 'p2', { tyyppi: 'jaa', velvoite: velvoitteet(t, 'p2')[0].id, jako: { p3: 2 } });
  assert.equal(t.vaihe, 'reaktio');
  assert.deepEqual(E.odotetaan(t), ['p3']);
  t = teko(t, 'p3', { tyyppi: 'reagoi', kortti: k });
  assert.equal(t.edellinen.yhteensa.p3, 0);
});

test('Kuusen suoja: juot vain puolet (pyöristys ylöspäin)', () => {
  let t = peli();
  const k = anna(t, 'p3', 'kuusen_suoja');
  t = kierros(t, { saalis: 'p2', lukot: { p2: e('seitseman'), p3: e('latvat') }, nopat: [3, 4] });
  t = teko(t, 'p2', { tyyppi: 'jaa', velvoite: velvoitteet(t, 'p2')[0].id, jako: { p3: 2 } });
  t = teko(t, 'p3', { tyyppi: 'reagoi', kortti: k });
  assert.equal(t.edellinen.yhteensa.p3, 2);
});

test('Peilijärvi: et juo, valitsemasi pelaaja juo osuutesi; siihen ei voi vastata kortilla (ketjusääntö)', () => {
  let t = peli();
  const k = anna(t, 'p3', 'peilijarvi');
  const kanto = anna(t, 'p1', 'tervaskanto');
  t = kierros(t, { saalis: 'p2', lukot: { p2: e('seitseman'), p3: e('latvat') }, nopat: [3, 4] });
  t = teko(t, 'p2', { tyyppi: 'jaa', velvoite: velvoitteet(t, 'p2')[0].id, jako: { p3: 2 } });
  assert.deepEqual(E.odotetaan(t).sort(), ['p1', 'p3']);
  t = teko(t, 'p3', { tyyppi: 'reagoi', kortti: k, kohde: 'p1' });
  t = teko(t, 'p1', { tyyppi: 'reagoi', kortti: kanto });
  assert.equal(t.edellinen.yhteensa.p3, 0);
  assert.equal(t.edellinen.yhteensa.p1, 3, 'Tervaskanto poisti vain Saaliin hörpyn, ei Peilijärven 3:a');
});

test('Metsän kaiku: valitsemasi pelaaja juo saman määrän', () => {
  let t = peli();
  const k = anna(t, 'p3', 'metsan_kaiku');
  t = kierros(t, { saalis: 'p3', lukot: { p2: e('paiva'), p3: e('yo') }, nopat: [2, 4] });
  t = teko(t, 'p1', { tyyppi: 'jaa', velvoite: velvoitteet(t, 'p1')[0].id, jako: { p3: 2 } });
  t = teko(t, 'p3', { tyyppi: 'reagoi', kortti: k, kohde: 'p2' });
  assert.equal(t.edellinen.yhteensa.p3, 3);
  assert.equal(t.edellinen.yhteensa.p2, 3);
});

test('Kultakaivoksen jakoon ja uudelleenheiton hörppyyn ei voi vastata kortilla', () => {
  let t = peli(4);
  anna(t, 'p2', 'tervaskanto');
  t.pata = 4;
  t = kierros(t, { saalis: 'p4', lukot: { p2: e('paiva'), p3: e('paiva'), p4: e('paiva') }, nopat: [6, 6] });
  const v = t.velvoitteet.find((x) => x.syy === 'kultakaivos');
  t = teko(t, 'p1', { tyyppi: 'jaa', velvoite: v.id, jako: { p2: 4 } });
  assert.notEqual(t.vaihe, 'reaktio');
  assert.equal(t.edellinen.yhteensa.p2, 4);
});

test('Aarnikartta: seuraava ensimmäisen heiton tupla sytyttää; 1–3 Miina, 4–6 Kultakaivos summan ennustaneille', () => {
  let t = peli();
  let k = anna(t, 'p2', 'aarnikartta');
  t.pata = 4;
  t = kierros(t, { saalis: 'p3', lukot: { p2: { ...e('paiva'), kortit: { aarnikartta: k } }, p3: e('yo') }, nopat: [2, 2] });
  assert.equal(t.aarnivalkea.laji, 'miina');
  assert.equal(juotu(t, 'p3'), 1 + 4);
  assert.equal(t.aarnikartta, false);

  t = peli(4);
  k = anna(t, 'p2', 'aarnikartta');
  t.pata = 4;
  t = kierros(t, { saalis: 'p4', lukot: { p2: { ...e('paiva'), kortit: { aarnikartta: k } }, p3: e('jaljet', 8), p4: e('paiva') }, nopat: [4, 4] });
  assert.equal(t.aarnivalkea.laji, 'kultakaivos');
  assert.deepEqual(t.velvoitteet.filter((v) => v.syy === 'kultakaivos').map((v) => [v.kuka, v.maara]), [['p3', 4]]);

  // Kartta pysyy voimassa, jos tuplia ei tule, ja kuluu ensimmäisen heiton tuplaan (myös uudelleenheitolla)
  t = peli();
  k = anna(t, 'p2', 'aarnikartta');
  t = autoJako(kierros(t, { saalis: 'p2', lukot: { p2: { ...e('paiva'), kortit: { aarnikartta: k } }, p3: e('yo') }, nopat: [2, 3] }));
  assert.equal(t.aarnikartta, true);
  t = kierros(t, { saalis: 'p3', lukot: { p1: e('paiva'), p3: e('yo') }, nopat: [3, 3], uudelleen: { noppa: 0, arvo: 5 } });
  assert.equal(t.aarnikartta, false);
  assert.equal(t.aarnivalkea, null);
});

test('Hiisi: haltija saa ennustaa vain Jälkiä, Kyyn silmiä tai Karhun kahtatoista ja antaa Hiiden riskiosumasta', () => {
  let t = peli();
  anna(t, 'p2', 'hiisi');
  assert.throws(() => teko(t, 'p2', { tyyppi: 'lukitse', ...e('paiva') }), E.SaantoVirhe);
  assert.deepEqual(E.sallitutRyhmat(t, 'p2'), ['jaljet', 'kyy', 'karhu']);
  t = kierros(t, { saalis: 'p3', lukot: { p2: e('jaljet', 6), p3: e('paiva') }, nopat: [2, 4] });
  const v = t.velvoitteet.find((x) => x.laji === 'hiisi');
  assert.equal(v.kuka, 'p2');
  t = teko(t, 'p2', { tyyppi: 'annaHiisi', velvoite: v.id, kohde: 'p3' });
  assert.equal(t.p.p3.kasi.filter((k) => E.PAKKA[k].efekti === 'hiisi').length, 1);
  assert.equal(t.p.p2.kasi.filter((k) => E.PAKKA[k].efekti === 'hiisi').length, 0);
});

test('Hiisi siirtyy myös Haltijan tuplista', () => {
  let t = peli();
  anna(t, 'p1', 'hiisi');
  t = kierros(t, { saalis: 'p2', lukot: { p2: e('paiva'), p3: e('paiva') }, nopat: [2, 2] });
  assert.ok(t.velvoitteet.some((v) => v.laji === 'hiisi' && v.kuka === 'p1'));
});

// ---------- Voitto ----------

test('Metsän sydän: kolmen maan kortit voittavat, muut juovat korttiensa määrän', () => {
  let t = peli();
  anna(t, 'p2', 'mesimarja', 'kuusi');
  anna(t, 'p2', 'mesimarja', 'sammal');
  anna(t, 'p2', 'mesimarja', 'mustikka');
  anna(t, 'p3', 'pollon_silma', 'kuusi');
  anna(t, 'p3', 'pollon_silma', 'sieni');
  t = autoJako(kierros(t, { saalis: 'p2', lukot: { p2: e('paiva'), p3: e('paiva') }, nopat: [2, 4] }));
  assert.equal(t.vaihe, 'loppu');
  assert.deepEqual(t.voittajat, ['p2']);
  assert.equal(t.edellinen.yhteensa.p3, 2);
  assert.equal(t.edellinen.yhteensa.p2, 0);
});

test('Hiisi ei ole maa, ja samanaikaiset voittajat voittavat kaikki eivätkä juo', () => {
  let t = peli();
  anna(t, 'p2', 'mesimarja', 'kuusi');
  anna(t, 'p2', 'mesimarja', 'sammal');
  anna(t, 'p2', 'hiisi');
  t = autoJako(kierros(t, { saalis: 'p3', lukot: { p2: e('jaljet', 6), p3: e('paiva') }, nopat: [3, 4] }));
  assert.notEqual(t.vaihe, 'loppu');

  t = peli();
  for (const m of ['kuusi', 'sammal', 'mustikka']) { anna(t, 'p2', 'pollon_silma', m); anna(t, 'p3', 'oravan_katko', m); }
  t = autoJako(kierros(t, { saalis: 'p2', lukot: { p2: e('paiva'), p3: e('paiva') }, nopat: [2, 4] }));
  assert.deepEqual(t.voittajat, ['p2', 'p3']);
  assert.equal(t.edellinen.yhteensa.p2, 0);
  assert.equal(t.edellinen.yhteensa.p3, 0);
});
