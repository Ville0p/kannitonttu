// Kännitonttu – Metsän sydän: sääntömoottori.
// Puhdas moduuli ilman DOM:ia ja Firebasea. Pelin tila on pelkkää JSON-dataa, joten sen voi tallentaa
// sellaisenaan Firestoreen. Kaikki satunnaisuus tulee parametrina annetusta rng()-funktiosta
// (palauttaa luvun väliltä [0, 1)), joten testit ja simulaatio ovat toistettavia.
//
// Käyttö: tila = uusiPeli(...); { tila, tapahtumat } = toiminto(tila, pelaajaId, { tyyppi, ... }, rng)
// Virheellinen toiminto heittää SaantoVirhe-poikkeuksen, eikä tila muutu.

export const MAAT = ['kuusi', 'sammal', 'mustikka', 'sieni'];

export const EFEKTIT = {
  metsan_kaiku: { nimi: 'Metsän kaiku', ajoitus: 'reaktio' },
  peilijarvi: { nimi: 'Peilijärvi', ajoitus: 'reaktio' },
  kuusen_suoja: { nimi: 'Kuusen suoja', ajoitus: 'reaktio' },
  tervaskanto: { nimi: 'Tervaskanto', ajoitus: 'reaktio' },
  mesimarja: { nimi: 'Mesimarja', ajoitus: 'ennen' },
  oravan_katko: { nimi: 'Oravan kätkö', ajoitus: 'ennen' },
  pollon_silma: { nimi: 'Pöllön silmä', ajoitus: 'ennen' },
  aarnikartta: { nimi: 'Aarnikartta', ajoitus: 'ennen' },
  revontulet: { nimi: 'Revontulet', ajoitus: 'heitto' },
  hiisi: { nimi: 'Hiisi', ajoitus: null },
};

// Montako kunkin efektin korttia on kussakin maassa (Kuusi, Sammal, Mustikka, Sieni): 9 + 8 + 8 + 8 = 33.
const MAAJAKO = {
  metsan_kaiku: [2, 2, 1, 1],
  kuusen_suoja: [1, 1, 2, 2],
  mesimarja: [2, 1, 1, 1],
  oravan_katko: [1, 2, 1, 1],
  pollon_silma: [1, 1, 2, 1],
  peilijarvi: [0, 0, 1, 1],
  tervaskanto: [1, 1, 0, 0],
  revontulet: [0, 0, 0, 1],
  aarnikartta: [1, 0, 0, 0],
};

// Kaikki 36 korttia: tunnus -> { efekti, maa }. Hiidellä ei ole maata.
export const PAKKA = (() => {
  const kortit = {};
  let n = 0;
  const lisaa = (efekti, maa) => { kortit['k' + String(++n).padStart(2, '0')] = Object.freeze({ efekti, maa }); };
  for (const [efekti, maarat] of Object.entries(MAAJAKO)) {
    maarat.forEach((kpl, i) => { for (let j = 0; j < kpl; j++) lisaa(efekti, MAAT[i]); });
  }
  for (let j = 0; j < 3; j++) lisaa('hiisi', null);
  return Object.freeze(kortit);
})();

const summa = (a, b) => a + b;

// Ennustukset. jaa(a, b, arvo) = osuman jaettavat hörpyt ennen tuplauksia ja kattoja.
export const ENNUSTUKSET = {
  paiva: { nimi: 'Päivä', ryhma: 'paivayo', riski: false, osuu: (a, b) => summa(a, b) % 2 === 0, jaa: () => 0, kortit: 0, neulaset: 0 },
  yo: { nimi: 'Yö', ryhma: 'paivayo', riski: false, osuu: (a, b) => summa(a, b) % 2 === 1, jaa: () => 0, kortit: 0, neulaset: 0 },
  latvat: { nimi: 'Latvat', ryhma: 'latvajuuret', riski: false, osuu: (a, b) => summa(a, b) > 7, jaa: () => 1, kortit: 0, neulaset: 1 },
  juuret: { nimi: 'Juuret', ryhma: 'latvajuuret', riski: false, osuu: (a, b) => summa(a, b) < 7, jaa: () => 1, kortit: 0, neulaset: 1 },
  seitseman: { nimi: 'Seitsemän veljestä', ryhma: 'seitseman', riski: true, osuu: (a, b) => summa(a, b) === 7, jaa: () => 2, kortit: 1, neulaset: 0 },
  kaksoskapy: { nimi: 'Kaksoskäpy', ryhma: 'kaksoskapy', riski: true, osuu: (a, b) => a === b, jaa: () => 2, kortit: 1, neulaset: 0 },
  jaljet: { nimi: 'Jäljet', ryhma: 'jaljet', riski: true, osuu: (a, b, arvo) => summa(a, b) === arvo, jaa: (a, b) => Math.abs(summa(a, b) - 7), kortit: 1, neulaset: 0 },
  kyy: { nimi: 'Kyyn silmät', ryhma: 'kyy', riski: true, osuu: (a, b) => summa(a, b) === 2, jaa: () => 5, kortit: 2, neulaset: 0 },
  karhu: { nimi: 'Karhun kaksitoista', ryhma: 'karhu', riski: true, osuu: (a, b) => summa(a, b) === 12, jaa: () => 5, kortit: 2, neulaset: 0 },
};
export const RYHMAT = ['paivayo', 'latvajuuret', 'seitseman', 'kaksoskapy', 'jaljet', 'kyy', 'karhu'];
export const JALKIEN_ARVOT = [3, 4, 5, 6, 8, 9, 10, 11];
const HIIDEN_SALLIMAT = ['jaljet', 'kyy', 'karhu'];

export const KYVYT = { vasta: 3, kaato: 5, haaste: 7, kuningas: 10 };
export const KATTO_OSUMA = 6;
export const KATTO_PELAAJA = 3;
export const PATA_MAX = 15;
export const KARHU_MAX = 10;
export const KERTOIMET = [0.5, 1, 2];

// Mihin juomiin reaktiokortit (Kaiku, Peilijärvi, Kuusen suoja, Tervaskanto) voi käyttää.
// Ketjusääntö: kortilla aiheutettuun juomaan ei voi vastata. Kultakaivoksen jako, uudelleenheiton
// hörppy ja voiton jälkeinen juominen eivät myöskään ole reagoitavia.

export class SaantoVirhe extends Error {}
const virhe = (viesti) => { throw new SaantoVirhe(viesti); };

// ---------- Apufunktiot ----------

const kerro = (tila, n) => (n <= 0 ? 0 : Math.ceil(n * tila.asetukset.kerroin));
const pelaajaIdt = (tila) => tila.pelaajat.map((p) => p.id);
export const muutPelaajat = (tila) => pelaajaIdt(tila).filter((id) => id !== tila.haltija);
const sekoita = (taulu, rng) => {
  for (let i = taulu.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [taulu[i], taulu[j]] = [taulu[j], taulu[i]];
  }
  return taulu;
};
const noppa = (rng) => Math.floor(rng() * 6) + 1;

export const kortinEfekti = (kortti) => PAKKA[kortti].efekti;
export const kadenMaat = (kasi) => [...new Set(kasi.map((k) => PAKKA[k].maa).filter(Boolean))];
const onKadessa = (tila, id, kortti, efekti) =>
  tila.p[id].kasi.includes(kortti) && (!efekti || PAKKA[kortti].efekti === efekti);
const hiisia = (tila, id) => tila.p[id].kasi.filter((k) => PAKKA[k].efekti === 'hiisi').length;

function poistaKadesta(tila, id, kortti) {
  const kasi = tila.p[id].kasi;
  kasi.splice(kasi.indexOf(kortti), 1);
  tila.poisto.push(kortti);
}

function nosta(tila, id, rng, tap) {
  if (!tila.pakka.length) {
    tila.pakka = sekoita(tila.poisto, rng);
    tila.poisto = [];
  }
  if (!tila.pakka.length) return; // kaikki kortit ovat käsissä
  const i = Math.floor(rng() * tila.pakka.length);
  const [kortti] = tila.pakka.splice(i, 1);
  tila.p[id].kasi.push(kortti);
  tap.push({ tyyppi: 'kortti', kuka: id });
}

function juo(tila, kuka, maara, reagoitava, syy, valmiiksiKerrottu = false) {
  const m = valmiiksiKerrottu ? maara : kerro(tila, maara);
  if (m > 0) tila.juomat.push({ kuka, maara: m, reagoitava, syy });
}

function velvoite(tila, kuka, maara, { katot = true, kerrottu = false, reagoitava = true, syy }) {
  if (maara <= 0) return;
  tila.velvoitteet.push({ id: 'v' + (tila.velvoitteet.length + 1), laji: 'jako', kuka, maara, katot, kerrottu, reagoitava, syy, tehty: false });
}

function hiisiLaukaisu(tila, kuka) {
  const avoimia = tila.velvoitteet.filter((v) => v.laji === 'hiisi' && v.kuka === kuka && !v.tehty).length;
  if (hiisia(tila, kuka) > avoimia) {
    tila.velvoitteet.push({ id: 'v' + (tila.velvoitteet.length + 1), laji: 'hiisi', kuka, tehty: false });
  }
}

// ---------- Ennustusten sallitut tyypit ----------

export function sallitutRyhmat(tila, id) {
  let ryhmat = RYHMAT.filter((r) => !tila.kielletyt.includes(r));
  if (hiisia(tila, id) > 0) ryhmat = ryhmat.filter((r) => HIIDEN_SALLIMAT.includes(r));
  return ryhmat;
}

// ---------- Pelin ja vuoron aloitus ----------

// Arpoo jokaiselle pelaajalle eri tontun. kaikki = taulukko tonttutunnuksia.
export function arvoTontut(maara, kaikki, rng) {
  if (maara > kaikki.length) virhe('Tonttuja ei riitä.');
  return sekoita([...kaikki], rng).slice(0, maara);
}

// Arpoo uuden tontun, joka ei ole kenelläkään (varatut).
export function arvoUusiTonttu(varatut, kaikki, rng) {
  const vapaat = kaikki.filter((t) => !varatut.includes(t));
  if (!vapaat.length) virhe('Vapaita tonttuja ei ole.');
  return vapaat[Math.floor(rng() * vapaat.length)];
}

export function uusiPeli({ pelaajat, kerroin = 1, pata = 0 }, rng = Math.random) {
  if (pelaajat.length < 3 || pelaajat.length > 8) virhe('Pelaajia pitää olla 3–8.');
  if (new Set(pelaajat.map((p) => p.id)).size !== pelaajat.length) virhe('Pelaajatunnukset toistuvat.');
  if (new Set(pelaajat.map((p) => p.tonttu)).size !== pelaajat.length) virhe('Sama tonttu kahdella.');
  if (!KERTOIMET.includes(kerroin)) virhe('Hörppykerroin on ½, 1 tai 2.');
  const tila = {
    versio: 1,
    era: 1,
    asetukset: { kerroin },
    pelaajat: pelaajat.map((p) => ({ id: p.id, tonttu: p.tonttu })),
    p: {},
    pakka: sekoita(Object.keys(PAKKA), rng),
    poisto: [],
    pata,
    aarnikartta: false,
    kielletyt: [],
    kielletytSeuraava: [],
    vuoro: 0,
    haltija: null,
    vaihe: 'valinta',
    voittajat: [],
    edellinen: null,
    tilasto: { vuoroja: 0, aarnivalkeat: 0, horpyt: {} },
  };
  for (const p of pelaajat) {
    tila.p[p.id] = { kasi: [], neulaset: 0, karhu: 0 };
    tila.tilasto.horpyt[p.id] = 0;
  }
  aloitaVuoro(tila, pelaajat[Math.floor(rng() * pelaajat.length)].id);
  return tila;
}

// Uusi erä samassa pelihuoneessa: pelaajat, tontut, asetukset ja Aarnipata säilyvät.
export function uusiEra(tila0, rng = Math.random) {
  const vanha = structuredClone(tila0);
  const tila = uusiPeli({ pelaajat: vanha.pelaajat, kerroin: vanha.asetukset.kerroin, pata: vanha.pata }, rng);
  tila.era = vanha.era + 1;
  return tila;
}

function aloitaVuoro(tila, haltija) {
  tila.vuoro += 1;
  tila.tilasto.vuoroja += 1;
  tila.haltija = haltija;
  tila.pata = Math.min(PATA_MAX, tila.pata + 1);
  tila.vaihe = 'valinta';
  tila.saalis = null;
  tila.valinnat = {};
  for (const id of muutPelaajat(tila)) tila.valinnat[id] = null;
  tila.lukituksia = 0;
  tila.nopat = null;
  tila.ensimmainen = null;
  tila.uudelleen = false;
  tila.revontulet = null;
  tila.revontuletOdottaa = null;
  tila.velvoitteet = [];
  tila.juomat = [];
  tila.reaktiot = {};
  tila.haasteVoittaja = null;
  tila.aarnivalkea = null;
  tila.tulos = null;
  tila.pollot = {};
  tila.kielletyt = tila.kielletytSeuraava;
  tila.kielletytSeuraava = [];
}

// ---------- Toiminnot ----------

export function toiminto(tila0, kuka, t, rng = Math.random) {
  const tila = structuredClone(tila0);
  const tap = [];
  if (!tila.p[kuka]) virhe('Tuntematon pelaaja.');
  if (tila.vaihe === 'loppu') virhe('Peli on päättynyt.');
  const kasittelija = TOIMINNOT[t.tyyppi];
  if (!kasittelija) virhe('Tuntematon toiminto.');
  kasittelija(tila, kuka, t, rng, tap);
  return { tila, tapahtumat: tap };
}

const vaadiVaihe = (tila, ...vaiheet) => { if (!vaiheet.includes(tila.vaihe)) virhe('Tämä ei käy nyt.'); };
const vaadiHaltija = (tila, kuka) => { if (kuka !== tila.haltija) virhe('Vain Haltija voi tehdä tämän.'); };

const TOIMINNOT = {
  // Haltija valitsee Saaliin. Muut voivat valita ennustuksiaan samaan aikaan.
  saalis(tila, kuka, t, rng, tap) {
    vaadiVaihe(tila, 'valinta');
    vaadiHaltija(tila, kuka);
    if (tila.saalis) virhe('Saalis on jo valittu.');
    if (!muutPelaajat(tila).includes(t.kohde)) virhe('Saaliiksi pitää valita joku muu pelaaja.');
    tila.saalis = t.kohde;
    tarkistaPaljastus(tila, tap);
  },

  // Pöllön silmä: käytetään ennen omaa lukitusta. Kohteen ennustus näytetään, kun hän on lukinnut.
  pollo(tila, kuka, t) {
    vaadiVaihe(tila, 'valinta');
    if (kuka === tila.haltija) virhe('Haltija ei ennusta.');
    if (tila.valinnat[kuka]?.lukittu) virhe('Olet jo lukinnut.');
    if (!onKadessa(tila, kuka, t.kortti, 'pollon_silma')) virhe('Sinulla ei ole tätä korttia.');
    if (!muutPelaajat(tila).includes(t.kohde) || t.kohde === kuka) virhe('Valitse toinen ennustaja.');
    poistaKadesta(tila, kuka, t.kortti);
    tila.pollot = tila.pollot || {};
    tila.pollot[kuka] = [...(tila.pollot[kuka] || []), t.kohde];
  },

  // Ennustus, kyvyt ja ennen lukitusta käytettävät kortit lukitaan kerralla.
  // t = { ennustukset: [{ tyyppi, arvo? }], kyvyt: { vasta?, kaato?, haaste?, kuningas? },
  //       kortit: { mesimarja?, orava?, aarnikartta? } }
  lukitse(tila, kuka, t, rng, tap) {
    vaadiVaihe(tila, 'valinta');
    if (kuka === tila.haltija) virhe('Haltija ei ennusta.');
    if (tila.valinnat[kuka]?.lukittu) virhe('Olet jo lukinnut.');
    const p = tila.p[kuka];
    const kortit = t.kortit || {};
    const kyvyt = t.kyvyt || {};
    const ennustukset = t.ennustukset || [];

    for (const [nimi, efekti] of [['mesimarja', 'mesimarja'], ['orava', 'oravan_katko'], ['aarnikartta', 'aarnikartta']]) {
      if (kortit[nimi] && !onKadessa(tila, kuka, kortit[nimi], efekti)) virhe('Sinulla ei ole korttia ' + EFEKTIT[efekti].nimi + '.');
    }
    const sallitut = sallitutRyhmat(tila, kuka);
    const tarvitaan = sallitut.length ? (kortit.orava ? 2 : 1) : 0;
    if (ennustukset.length !== tarvitaan) {
      virhe(tarvitaan === 2 ? 'Oravan kätköllä tehdään kaksi ennustusta.' : tarvitaan ? 'Valitse yksi ennustus.' : 'Sinulla ei ole sallittuja ennustuksia.');
    }
    for (const e of ennustukset) {
      const d = ENNUSTUKSET[e.tyyppi];
      if (!d) virhe('Tuntematon ennustus.');
      if (!sallitut.includes(d.ryhma)) virhe(d.nimi + ' ei ole sallittu tällä vuorolla.');
      if (e.tyyppi === 'jaljet' && !JALKIEN_ARVOT.includes(e.arvo)) virhe('Jälkien summa on 3–6 tai 8–11.');
    }

    let hinta = 0;
    if (kyvyt.vasta) {
      if (kyvyt.vasta === kuka || !muutPelaajat(tila).includes(kyvyt.vasta)) virhe('Vastaennustuksen kohde on toinen ennustaja.');
      hinta += KYVYT.vasta;
    }
    if (kyvyt.kaato) hinta += KYVYT.kaato;
    if (kyvyt.haaste) hinta += KYVYT.haaste;
    if (kyvyt.kuningas) {
      if (!RYHMAT.includes(kyvyt.kuningas)) virhe('Tuntematon ennustustyyppi.');
      hinta += KYVYT.kuningas;
    }
    if (hinta > p.karhu) virhe('Karhunvoima ei riitä.');
    p.karhu -= hinta;

    for (const nimi of ['mesimarja', 'orava', 'aarnikartta']) if (kortit[nimi]) poistaKadesta(tila, kuka, kortit[nimi]);
    if (kortit.aarnikartta) tila.aarnikartta = true;

    tila.lukituksia += 1;
    tila.valinnat[kuka] = {
      lukittu: true,
      ohitettu: false,
      jarjestys: tila.lukituksia,
      ennustukset: ennustukset.map((e) => (e.tyyppi === 'jaljet' ? { tyyppi: e.tyyppi, arvo: e.arvo } : { tyyppi: e.tyyppi })),
      kyvyt: { vasta: kyvyt.vasta || null, kaato: !!kyvyt.kaato, haaste: !!kyvyt.haaste, kuningas: kyvyt.kuningas || null },
      mesimarja: !!kortit.mesimarja,
    };
    tap.push({ tyyppi: 'lukitus', kuka });
    tarkistaPaljastus(tila, tap);
  },

  // Haltija ohittaa pelaajan, joka ei ole lukinnut (sovellus sallii tämän 60 s jälkeen).
  ohita(tila, kuka, t, rng, tap) {
    vaadiVaihe(tila, 'valinta');
    vaadiHaltija(tila, kuka);
    if (!muutPelaajat(tila).includes(t.kohde)) virhe('Tuntematon pelaaja.');
    if (tila.valinnat[t.kohde]?.lukittu) virhe('Pelaaja on jo lukinnut.');
    tila.valinnat[t.kohde] = { lukittu: true, ohitettu: true, jarjestys: null, ennustukset: [], kyvyt: {}, mesimarja: false };
    tap.push({ tyyppi: 'ohitus', kuka: t.kohde });
    tarkistaPaljastus(tila, tap);
  },

  heita(tila, kuka, t, rng, tap) {
    vaadiVaihe(tila, 'heitto');
    vaadiHaltija(tila, kuka);
    if (tila.nopat) virhe('Nopat on jo heitetty.');
    tila.nopat = [noppa(rng), noppa(rng)];
    tila.ensimmainen = [...tila.nopat];
    tap.push({ tyyppi: 'heitto', nopat: [...tila.nopat] });
  },

  // Haltija juo 1 ja heittää valitsemansa nopan uudelleen. Sen jälkeen heitto on lopullinen.
  uudelleen(tila, kuka, t, rng, tap) {
    vaadiVaihe(tila, 'heitto');
    vaadiHaltija(tila, kuka);
    if (!tila.nopat) virhe('Heitä ensin.');
    if (tila.uudelleen) virhe('Uudelleenheitto on jo käytetty.');
    if (t.noppa !== 0 && t.noppa !== 1) virhe('Valitse noppa.');
    tila.uudelleen = true;
    juo(tila, kuka, 1, false, 'uudelleenheitto');
    tila.nopat[t.noppa] = noppa(rng);
    tap.push({ tyyppi: 'heitto', nopat: [...tila.nopat], uudelleen: true });
    heittoValmis(tila, rng, tap);
  },

  hyvaksy(tila, kuka, t, rng, tap) {
    vaadiVaihe(tila, 'heitto');
    vaadiHaltija(tila, kuka);
    if (!tila.nopat) virhe('Heitä ensin.');
    heittoValmis(tila, rng, tap);
  },

  // Revontulet: siirrä yhtä noppaa ±1 (1–6) tai ohita ({ ohita: true }).
  revontulet(tila, kuka, t, rng, tap) {
    vaadiVaihe(tila, 'revontulet');
    if (kuka !== tila.revontuletOdottaa) virhe('Sinulla ei ole Revontulia.');
    if (!t.ohita) {
      const kortti = tila.p[kuka].kasi.find((k) => PAKKA[k].efekti === 'revontulet');
      if (t.noppa !== 0 && t.noppa !== 1) virhe('Valitse noppa.');
      if (t.muutos !== 1 && t.muutos !== -1) virhe('Siirrä noppaa yhdellä.');
      const uusi = tila.nopat[t.noppa] + t.muutos;
      if (uusi < 1 || uusi > 6) virhe('Nopan arvo on 1–6.');
      poistaKadesta(tila, kuka, kortti);
      tila.nopat[t.noppa] = uusi;
      tila.revontulet = { kuka, noppa: t.noppa, muutos: t.muutos };
      tap.push({ tyyppi: 'revontulet', kuka, nopat: [...tila.nopat] });
    }
    tila.revontuletOdottaa = null;
    ratkaise(tila, rng, tap);
  },

  // Osuman jakaminen: t = { velvoite, jako: { pelaajaId: hörppyjä } }
  jaa(tila, kuka, t, rng, tap) {
    vaadiVaihe(tila, 'jako');
    const v = tila.velvoitteet.find((x) => x.id === t.velvoite);
    if (!v || v.laji !== 'jako' || v.kuka !== kuka || v.tehty) virhe('Ei jaettavaa.');
    const jako = t.jako || {};
    let yhteensa = 0;
    for (const [kohde, n] of Object.entries(jako)) {
      if (kohde === kuka || !tila.p[kohde]) virhe('Jaa hörpyt muille pelaajille.');
      if (!Number.isInteger(n) || n < 0) virhe('Virheellinen määrä.');
      if (v.katot && n > KATTO_PELAAJA) virhe('Samalle pelaajalle enintään ' + KATTO_PELAAJA + '.');
      yhteensa += n;
    }
    if (yhteensa !== v.maara) virhe('Jaa tasan ' + v.maara + '.');
    for (const [kohde, n] of Object.entries(jako)) {
      if (n > 0) juo(tila, kohde, n, v.reagoitava, v.syy, v.kerrottu);
    }
    v.tehty = true;
    tap.push({ tyyppi: 'jako', kuka, jako });
    jatkaJaosta(tila, rng, tap);
  },

  // Hiiden luovutus: t = { velvoite, kohde }
  annaHiisi(tila, kuka, t, rng, tap) {
    vaadiVaihe(tila, 'jako');
    const v = tila.velvoitteet.find((x) => x.id === t.velvoite);
    if (!v || v.laji !== 'hiisi' || v.kuka !== kuka || v.tehty) virhe('Ei annettavaa Hiittä.');
    if (t.kohde === kuka || !tila.p[t.kohde]) virhe('Anna Hiisi toiselle pelaajalle.');
    const kasi = tila.p[kuka].kasi;
    const kortti = kasi.find((k) => PAKKA[k].efekti === 'hiisi');
    if (kortti) {
      kasi.splice(kasi.indexOf(kortti), 1);
      tila.p[t.kohde].kasi.push(kortti);
      tap.push({ tyyppi: 'hiisi', kuka, kohde: t.kohde });
    }
    v.tehty = true;
    jatkaJaosta(tila, rng, tap);
  },

  // Reaktiokortti juomiin: t = { kortti, kohde? } tai { ohita: true }
  reagoi(tila, kuka, t, rng, tap) {
    vaadiVaihe(tila, 'reaktio');
    if (tila.reaktiot[kuka] !== 'odottaa') virhe('Sinulla ei ole reagoitavaa.');
    if (!t.ohita) {
      if (!onKadessa(tila, kuka, t.kortti)) virhe('Sinulla ei ole tätä korttia.');
      const efekti = PAKKA[t.kortti].efekti;
      if (EFEKTIT[efekti].ajoitus !== 'reaktio') virhe('Korttia ei voi käyttää juomiin.');
      const omat = tila.juomat.filter((j) => j.kuka === kuka && j.reagoitava);
      const maara = omat.reduce((s, j) => s + j.maara, 0);
      if ((efekti === 'peilijarvi' || efekti === 'metsan_kaiku') && (t.kohde === kuka || !tila.p[t.kohde])) virhe('Valitse toinen pelaaja.');
      poistaKadesta(tila, kuka, t.kortti);
      if (efekti === 'tervaskanto' || efekti === 'peilijarvi' || efekti === 'kuusen_suoja') {
        tila.juomat = tila.juomat.filter((j) => !(j.kuka === kuka && j.reagoitava));
      }
      // Kortilla aiheutetut juomat eivät ole reagoitavia (ketjusääntö).
      if (efekti === 'kuusen_suoja') tila.juomat.push({ kuka, maara: Math.ceil(maara / 2), reagoitava: false, syy: 'kuusen_suoja' });
      if (efekti === 'peilijarvi') tila.juomat.push({ kuka: t.kohde, maara, reagoitava: false, syy: 'peilijarvi' });
      if (efekti === 'metsan_kaiku') tila.juomat.push({ kuka: t.kohde, maara, reagoitava: false, syy: 'metsan_kaiku' });
      tap.push({ tyyppi: 'reaktio', kuka, efekti, kohde: t.kohde || null });
    }
    tila.reaktiot[kuka] = 'valmis';
    if (!Object.values(tila.reaktiot).includes('odottaa')) lopetaVuoro(tila, rng, tap);
  },
};

// ---------- Vuoron vaiheet ----------

function tarkistaPaljastus(tila, tap) {
  if (!tila.saalis) return;
  if (!muutPelaajat(tila).every((id) => tila.valinnat[id]?.lukittu)) return;
  tila.vaihe = 'heitto';
  tap.push({ tyyppi: 'paljastus', saalis: tila.saalis });
}

function heittoValmis(tila, rng, tap) {
  const haltija = pelaajaIdt(tila).find((id) => tila.p[id].kasi.some((k) => PAKKA[k].efekti === 'revontulet'));
  if (haltija) {
    tila.vaihe = 'revontulet';
    tila.revontuletOdottaa = haltija;
    return;
  }
  ratkaise(tila, rng, tap);
}

// Ennustusten, Saaliin, Haltijan tuplien ja Aarnivalkean ratkaisu.
function ratkaise(tila, rng, tap) {
  const [a, b] = tila.nopat;
  const S = a + b;
  const tulos = {}; // pelaaja -> true (osui), false (ohi) tai null (ei ennustusta)
  const muut = muutPelaajat(tila);

  for (const id of muut) {
    const v = tila.valinnat[id];
    if (!v || v.ohitettu || !v.ennustukset.length) { tulos[id] = null; continue; }
    const p = tila.p[id];
    let osui = false;
    v.osumat = [];
    for (const e of v.ennustukset) {
      const d = ENNUSTUKSET[e.tyyppi];
      const hit = d.osuu(a, b, e.arvo);
      v.osumat.push(hit);
      if (hit) {
        osui = true;
        let maara = d.jaa(a, b, e.arvo);
        let katot = true;
        if (v.kyvyt.kaato) maara *= 2;
        if (v.mesimarja) { maara *= 2; katot = false; }
        if (katot) maara = Math.min(maara, KATTO_OSUMA);
        velvoite(tila, id, maara, { katot, syy: 'osuma' });
        for (let i = 0; i < d.kortit; i++) nosta(tila, id, rng, tap);
        p.neulaset += d.neulaset;
        while (p.neulaset >= 3) { p.neulaset -= 3; nosta(tila, id, rng, tap); }
        if (d.riski) hiisiLaukaisu(tila, id);
      } else {
        juo(tila, id, v.kyvyt.kaato ? 2 : 1, true, 'ohilyonti');
        if (d.riski) p.karhu = Math.min(KARHU_MAX, p.karhu + 1);
      }
    }
    tulos[id] = osui;
  }

  // Karhunvoiman kyvyt
  const haastajat = [];
  for (const id of muut) {
    const v = tila.valinnat[id];
    if (!v || v.ohitettu) continue;
    if (v.kyvyt.vasta) {
      const t = tulos[v.kyvyt.vasta];
      if (t === false) velvoite(tila, id, 2, { syy: 'vastaennustus' });
      if (t === true) juo(tila, id, 1, true, 'vastaennustus');
    }
    if (v.kyvyt.haaste && tulos[id] !== null) {
      if (tulos[id]) haastajat.push(id);
      else juo(tila, id, 2, true, 'haaste');
    }
    if (v.kyvyt.kuningas && !tila.kielletytSeuraava.includes(v.kyvyt.kuningas)) tila.kielletytSeuraava.push(v.kyvyt.kuningas);
  }
  if (haastajat.length) {
    haastajat.sort((x, y) => tila.valinnat[x].jarjestys - tila.valinnat[y].jarjestys);
    tila.haasteVoittaja = haastajat[0];
  }

  // Saalis
  const saaliinTulos = tulos[tila.saalis];
  if (saaliinTulos === true) juo(tila, tila.haltija, 1, true, 'saalis');
  if (saaliinTulos === false) velvoite(tila, tila.haltija, 2, { syy: 'saalis' });

  // Haltijan tuplat (lopullinen heitto)
  if (a === b) {
    nosta(tila, tila.haltija, rng, tap);
    hiisiLaukaisu(tila, tila.haltija);
  }

  // Aarnivalkea: vain ensimmäisestä heitosta ilman uudelleenheittoa ja Revontulia.
  const [e1, e2] = tila.ensimmainen;
  let kartta = false;
  if (e1 === e2 && tila.aarnikartta) { kartta = true; tila.aarnikartta = false; }
  const syttyy = e1 === e2 && !tila.uudelleen && !tila.revontulet && (e1 === 1 || e1 === 6 || kartta);
  if (syttyy) {
    const laji = e1 === 1 || (kartta && e1 <= 3) ? 'miina' : 'kultakaivos';
    const pata = tila.pata;
    if (laji === 'miina') {
      const ohi = muut.filter((id) => tulos[id] === false);
      if (ohi.length) {
        const osuus = kerro(tila, Math.ceil(pata / ohi.length));
        for (const id of ohi) juo(tila, id, osuus, true, 'miina', true);
      }
    } else {
      const ennustaneet = muut.filter((id) => (tila.valinnat[id]?.ennustukset || []).some((e) =>
        (e.tyyppi === 'karhu' && S === 12) || (e.tyyppi === 'jaljet' && e.arvo === S)));
      const jakajat = ennustaneet.length ? ennustaneet : [tila.haltija];
      const osuus = kerro(tila, Math.ceil(pata / jakajat.length));
      for (const id of jakajat) velvoite(tila, id, osuus, { katot: false, kerrottu: true, reagoitava: false, syy: 'kultakaivos' });
    }
    tila.aarnivalkea = { laji, pata };
    tila.pata = 0;
    tila.tilasto.aarnivalkeat += 1;
    tap.push({ tyyppi: 'aarnivalkea', laji, pata });
  }

  tila.tulos = tulos;
  tila.vaihe = 'jako';
  tap.push({ tyyppi: 'ratkaisu', nopat: [a, b], tulos });
  jatkaJaosta(tila, rng, tap);
}

function jatkaJaosta(tila, rng, tap) {
  // Hiiden luovutus raukeaa, jos Hiisi on jo annettu pois.
  for (const v of tila.velvoitteet) {
    if (v.laji === 'hiisi' && !v.tehty && hiisia(tila, v.kuka) === 0) v.tehty = true;
  }
  if (tila.velvoitteet.some((v) => !v.tehty)) return;

  tila.reaktiot = {};
  for (const id of pelaajaIdt(tila)) {
    const reagoitavaa = tila.juomat.some((j) => j.kuka === id && j.reagoitava);
    const kortti = tila.p[id].kasi.some((k) => EFEKTIT[PAKKA[k].efekti].ajoitus === 'reaktio');
    if (reagoitavaa && kortti) tila.reaktiot[id] = 'odottaa';
  }
  if (Object.keys(tila.reaktiot).length) { tila.vaihe = 'reaktio'; return; }
  lopetaVuoro(tila, rng, tap);
}

function lopetaVuoro(tila, rng, tap) {
  const yhteensa = {};
  for (const id of pelaajaIdt(tila)) yhteensa[id] = 0;
  for (const j of tila.juomat) yhteensa[j.kuka] += j.maara;

  const voittajat = pelaajaIdt(tila).filter((id) => kadenMaat(tila.p[id].kasi).length >= 3);
  if (voittajat.length) {
    for (const id of pelaajaIdt(tila)) {
      if (voittajat.includes(id)) continue;
      const m = kerro(tila, tila.p[id].kasi.length);
      if (m > 0) { tila.juomat.push({ kuka: id, maara: m, reagoitava: false, syy: 'voitto' }); yhteensa[id] += m; }
    }
  }
  for (const id of pelaajaIdt(tila)) tila.tilasto.horpyt[id] += yhteensa[id];
  tila.edellinen = {
    vuoro: tila.vuoro,
    haltija: tila.haltija,
    saalis: tila.saalis,
    nopat: tila.nopat,
    valinnat: tila.valinnat,
    tulos: tila.tulos,
    aarnivalkea: tila.aarnivalkea,
    juomat: tila.juomat,
    yhteensa,
  };
  tap.push({ tyyppi: 'vuoroLoppui', yhteensa });

  if (voittajat.length) {
    tila.voittajat = voittajat;
    tila.vaihe = 'loppu';
    tap.push({ tyyppi: 'voitto', voittajat });
    return;
  }
  const ids = pelaajaIdt(tila);
  const seuraava = tila.haasteVoittaja || ids[(ids.indexOf(tila.haltija) + 1) % ids.length];
  aloitaVuoro(tila, seuraava);
  tap.push({ tyyppi: 'uusiVuoro', haltija: seuraava });
}

// ---------- Kenen vuoro ----------

// Palauttaa pelaajat, joilta odotetaan toimintoa juuri nyt (käyttöliittymää ja botteja varten).
export function odotetaan(tila) {
  switch (tila.vaihe) {
    case 'valinta': {
      const ids = muutPelaajat(tila).filter((id) => !tila.valinnat[id]?.lukittu);
      return tila.saalis ? ids : [tila.haltija, ...ids];
    }
    case 'heitto': return [tila.haltija];
    case 'revontulet': return [tila.revontuletOdottaa];
    case 'jako': return [...new Set(tila.velvoitteet.filter((v) => !v.tehty).map((v) => v.kuka))];
    case 'reaktio': return Object.keys(tila.reaktiot).filter((id) => tila.reaktiot[id] === 'odottaa');
    default: return [];
  }
}
