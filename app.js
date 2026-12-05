// Kännitonttu – Metsän sydän: käyttöliittymä.
// Sääntöjä ei lasketa täällä: kaikki siirrot menevät sääntömoottorille (engine.js) transaktiossa
// (verkko.js). Salaisuudet ovat näkymäsalaisuuksia (P14): tila on yhteinen, mutta tämä tiedosto
// näyttää kullekin vain sen, mitä hän saa nähdä.

import * as E from './engine.js';
import { TONTUT, TONTTU_IDT } from './tontut.js';
import { kuuntele, muuta, poista, kelpaaId, uusiPeliId, omaTunnus, siivoaTunnukset, PAIKALLINEN } from './verkko.js';
import { kuukausisiivous } from './siivous.js';

const $ = (id) => document.getElementById(id);
const nakyma = $('nakyma');
const rng = () => crypto.getRandomValues(new Uint32Array(1))[0] / 2 ** 32;
const ARVONTOJA = 3;   // aulassa tontun voi arpoa uudelleen näin monta kertaa

let peliId = null;   // null = aloitussivu
let mina = null;     // oma pelaajatunnus tässä pelissä
let data = null;     // pelin dokumentti: { aula, peli }
let lopeta = null;
let lahetetaan = false;

// Paikallinen käyttöliittymän tila (ei tallenneta).
let ui = uusiUi();
function uusiUi() {
  return {
    alustettu: false,
    tilaAvain: null,
    vuoroAvain: null,
    valinta: null,          // { avain, ennustukset, kyvyt, kortit, jaljet }
    jako: {},               // era:vuoro:velvoite -> { pelaaja: hörppyjä }
    kohdeValinta: null,     // { tyyppi: 'vasta' | 'kuningas' | 'pollo' | reaktiokortti, kortti? }
    odotus: { avain: null, alku: 0 },
    reaktioAlku: { avain: null, alku: 0, ohitettu: false },
    noppaAvain: null,
    noppa: null,            // { avain, indeksit, ruutu } kesken oleva heittoanimaatio
    uudelleenNoppa: null,   // { avain, noppa } heittäjän valitsema uudelleenheitettävä noppa
    paataVarmistus: false,
    liittyminenEpaonnistui: false,
    arvonta: { auki: false, avain: undefined, loppuu: 0 },   // aulan tonttuarvonta ja sen noppa-animaatio
    naytetty: { yhteenveto: null, paljastus: null, haltija: null, loppu: null },
  };
}

// Nollaa vaihe-, vuoro- ja eräkohtaisen paikallisen UI-tilan pelitilan muuttuessa.
function synkronoiUi(p) {
  const vuoroAvain = `${p.era}:${p.vuoro}`;
  const tilaAvain = `${vuoroAvain}:${p.vaihe}`;
  if (ui.tilaAvain !== tilaAvain) {
    ui.tilaAvain = tilaAvain;
    ui.kohdeValinta = null;
    ui.paataVarmistus = false;
  }
  if (ui.vuoroAvain !== vuoroAvain) {
    ui.vuoroAvain = vuoroAvain;
    ui.jako = {};
  }
  if (p.vaihe !== 'loppu') ui.paataVarmistus = false;
  if (p.vaihe === 'valinta' && (mina === p.haltija || p.valinnat[mina]?.lukittu)) ui.kohdeValinta = null;
  if (p.vaihe === 'reaktio' && p.reaktiot[mina] !== 'odottaa') ui.kohdeValinta = null;
}

// ---------- Apuvälineet ----------

function h(tag, attrs, ...lapset) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const l of lapset.flat(Infinity)) if (l != null && l !== false) el.append(l.nodeType ? l : String(l));
  return el;
}

// Pikselikuvat näytetään vain kokonaislukukertoimilla (image-rendering: pixelated, ks. style.css).
const kuva = (src, l, k = l, luokka = '') => h('img', { class: 'pix ' + luokka, src, width: l, height: k, alt: '', draggable: 'false' });
const tonttuKuva = (slug, koko) => kuva(`kuvat/tontut/${koko > 128 ? 256 : 128}/${slug}.png`, koko);
const ikoni = (nimi, koko = 32) => kuva(`kuvat/peli/icons/${nimi}.png`, koko, koko, 'ikoni');
const maaKuva = (maa, koko = 18) => kuva(`kuvat/peli/suits/maa_${maa}.png`, koko, koko, 'maa');
const noppaKuva = (arvo, koko = 96) => kuva(`kuvat/peli/dice/noppa_${arvo}.png`, koko, koko, 'noppa');
function korttiKuva(kortti, leveys = 64) {
  const { efekti, maa } = E.PAKKA[kortti];
  const src = efekti === 'hiisi' ? 'kuvat/peli/cards/kortti_hiisi.png' : `kuvat/peli/cards/koottu/${efekti}__${maa}.png`;
  return kuva(src, leveys, leveys * 1.5, 'kortti');
}

const tonttuOf = (id) => {
  if (data?.peli) return data.peli.pelaajat.find((p) => p.id === id)?.tonttu;
  return data?.aula?.pelaajat?.[id]?.tonttu;
};
const nimi = (id) => TONTUT.get(tonttuOf(id)) || 'Tuntematon tonttu';
// Kapeassa pelaajaruudukossa pitkät sukunimet katkeavat yhdyssanan rajalta (pehmeä tavuviiva).
const TAVUTUS = new Map(['Absintti|pisara', 'Tynnyrin|pohja', 'Pihlajan|marja', 'Pontikka|pannu', 'Lonkero|tölkki',
  'Nikkari|vasara', 'Kellari|kätkö', 'Karpalo|mätäs', 'Korpi|pönikkä', 'Viski|tynnyri', 'Ankkuri|viina', 'Hiippa|lakki',
  'Sammal|kanto', 'Tuoppi|koura', 'Tuhka|luukku', 'Mustikka|suu', 'Kaarna|nappi', 'Mallas|korpi', 'Neula|kinnas',
  'Kaneli|pulla', 'Sahti|sammio', 'Kirves|varsi', 'Hunaja|kenno', 'Hiili|piippu'].map((s) => [s.replace('|', ''), s.replace('|', '­')]));
const tavuta = (n) => n.replace(/\S{11,}/g, (sana) => TAVUTUS.get(sana) || sana);
const nappi = (teksti, onclick, luokka = 'ensisijainen', estetty = false) =>
  h('button', { type: 'button', class: luokka, onclick, disabled: estetty || lahetetaan }, teksti);
const kerroinTeksti = (k) => (k === 0.5 ? '½' : String(k));

const MAAN_NIMI = { kuusi: 'Kuusi', sammal: 'Sammal', mustikka: 'Mustikka', sieni: 'Sieni' };
const KORTIN_TEKSTI = {
  metsan_kaiku: 'Kun juot, valitsemasi pelaaja juo saman määrän.',
  peilijarvi: 'Et juo. Valitsemasi pelaaja juo sinun osuutesi.',
  kuusen_suoja: 'Juot vain puolet (pyöristys ylöspäin).',
  mesimarja: 'Osumasi jaettavat tuplataan, eivätkä katot koske niihin.',
  oravan_katko: 'Saat tehdä kaksi ennustusta tällä vuorolla.',
  pollon_silma: 'Näet yhden pelaajan ennustuksen ennen omaa lukitustasi (kun hän on lukinnut).',
  revontulet: 'Heiton jälkeen, ennen ratkaisua, siirrä yhtä noppaa ±1 (1–6).',
  tervaskanto: 'Et juo mitään tämän vuoron aikana.',
  aarnikartta: 'Haltijan seuraava ensimmäisen heiton tupla sytyttää Aarnivalkean. Tuplat 1–3 = Miina, 4–6 = Kultakaivos (padan jakavat juuri sen summan ennustaneet, muuten Haltija).',
  hiisi: 'Ei maata, ei käytettävissä. Saat ennustaa vain Jälkiä, Kyyn silmiä tai Karhun kahtatoista. Annat Hiiden pois, kun osut riskiennustukseen tai heität Haltijana tuplat.',
};
const KORTIN_AJOITUS = { reaktio: 'Käytetään, kun joudut juomaan.', ennen: 'Käytetään ennen lukitusta.', heitto: 'Käytetään heiton jälkeen.' };

const ENNUSTUS_OHJE = {
  paiva: 'parillinen summa', yo: 'pariton summa', latvat: 'summa yli 7', juuret: 'summa alle 7',
  seitseman: 'summa 7', kaksoskapy: 'tuplat', jaljet: 'valitse summa', kyy: 'summa 2', karhu: 'summa 12',
};
const PALKINTO = {
  paivayo: 'osuma: et juo', latvajuuret: 'jaat 1 + neulanen', seitseman: 'jaat 2 + kortti', kaksoskapy: 'jaat 2 + kortti',
  jaljet: 'jaat |S−7| + kortti', kyy: 'jaat 5 + 2 korttia', karhu: 'jaat 5 + 2 korttia',
};
const RYHMAN_NIMI = {
  paivayo: 'Päivä / Yö', latvajuuret: 'Latvat / Juuret', seitseman: 'Seitsemän veljestä', kaksoskapy: 'Kaksoskäpy',
  jaljet: 'Jäljet', kyy: 'Kyyn silmät', karhu: 'Karhun kaksitoista',
};
const KYVYN_NIMI = { vasta: 'Vastaennustus', kaato: 'Kaatoennustus', haaste: 'Haltijan haaste', kuningas: 'Metsän kuningas' };
const KYVYN_OHJE = {
  vasta: 'Valitse pelaaja. Hänen ohilyöntinsä: jaat 2. Osumansa: juot 1.',
  kaato: 'Panoksesi on 2, ja osuman jaettavat tuplataan.',
  haaste: 'Osuma: sinusta tulee seuraava Haltija. Ohi: juot 2 lisää.',
  kuningas: 'Valitse ennustustyyppi, joka on kaikilta kielletty seuraavalla vuorolla.',
};
const SYY = {
  ohilyonti: 'ohilyönti', osuma: 'osuma', saalis: 'Saalis', vastaennustus: 'Vastaennustus', haaste: 'Haltijan haaste',
  miina: 'Aarnivalkean miina', kultakaivos: 'Kultakaivos', uudelleenheitto: 'uudelleenheitto',
  kuusen_suoja: 'Kuusen suoja', peilijarvi: 'Peilijärvi', metsan_kaiku: 'Metsän kaiku', voitto: 'Metsän sydän',
};
const ennustusTeksti = (e) => E.ENNUSTUKSET[e.tyyppi].nimi + (e.tyyppi === 'jaljet' ? ' ' + e.arvo : '');

// ---------- Ilmoitukset ----------

let ilmoitusAjastin;
function ilmoita(teksti) {
  const el = $('ilmoitus');
  el.textContent = teksti;
  el.hidden = false;
  clearTimeout(ilmoitusAjastin);
  ilmoitusAjastin = setTimeout(() => { el.hidden = true; }, 3000);
}

// ---------- Isot hetket (paljastus, Aarnivalkea, vuoron tulos, Haltijan vuoro, voittaja) ----------

const hetket = [];
let hetkiAjastin = null;

function lisaaHetki(sisalto, kesto = null) {
  hetket.push({ sisalto, kesto });
  if (hetket.length > 3) hetket.splice(0, hetket.length - 3);   // vanhentuneet hetket pois, jos peli on mennyt ohi
  if ($('iso').hidden) seuraavaHetki();
}
function seuraavaHetki() {
  clearTimeout(hetkiAjastin);
  const iso = $('iso');
  const seuraava = hetket.shift();
  if (!seuraava) { iso.hidden = true; iso.replaceChildren(); return; }
  iso.replaceChildren(h('div', { class: 'iso-sisalto' }, seuraava.sisalto, h('p', { class: 'jatka' }, 'Napauta jatkaaksesi')));
  iso.hidden = false;
  if (seuraava.kesto) hetkiAjastin = setTimeout(seuraavaHetki, seuraava.kesto);
}
$('iso').addEventListener('click', seuraavaHetki);

function isoTonttu(id, otsikko, ...lisat) {
  return [h('h2', null, otsikko), tonttuKuva(tonttuOf(id), 256), h('p', { class: 'iso-nimi' }, nimi(id)), ...lisat];
}

// Tunnistaa siirtymät edellisestä tilasta ja jonottaa niistä isot hetket.
function tunnistaHetket(p) {
  const vuoroAvain = p.era + ':' + p.vuoro;
  if (!ui.alustettu) {
    ui.alustettu = true;
    ui.naytetty.yhteenveto = p.edellinen ? p.era + ':' + p.edellinen.vuoro : null;
    ui.naytetty.paljastus = p.vaihe !== 'valinta' ? vuoroAvain : null;
    ui.naytetty.haltija = vuoroAvain;
    ui.naytetty.loppu = p.vaihe === 'loppu' ? p.era : null;
    ui.noppaAvain = noppaAvain(p);
    return;
  }
  if (p.edellinen && ui.naytetty.yhteenveto !== p.era + ':' + p.edellinen.vuoro) {
    ui.naytetty.yhteenveto = p.era + ':' + p.edellinen.vuoro;
    const ed = p.edellinen;
    if (ed.aarnivalkea) lisaaHetki(aarnivalkeaHetki(ed));
    lisaaHetki(vuoronTulos(ed));
  }
  if (p.vaihe === 'loppu' && ui.naytetty.loppu !== p.era) {
    ui.naytetty.loppu = p.era;
    for (const id of p.voittajat) lisaaHetki(isoTonttu(id, 'Metsän sydän!', h('p', null, id === mina ? 'Sinä voitit!' : 'Voitti pelin.')));
  }
  if (p.vaihe !== 'valinta' && p.vaihe !== 'loppu' && ui.naytetty.paljastus !== vuoroAvain) {
    ui.naytetty.paljastus = vuoroAvain;
    if (p.saalis) {
      lisaaHetki(isoTonttu(p.saalis, 'Saalis paljastui', h('p', null, ikoni('saalis', 32), ' ',
        p.saalis === mina ? 'Haltija valitsi sinut!' : `${nimi(p.haltija)} valitsi Saaliiksi tämän tontun.`)), 3500);
    }
  }
  if (p.vaihe === 'valinta' && ui.naytetty.haltija !== vuoroAvain) {
    ui.naytetty.haltija = vuoroAvain;
    lisaaHetki(isoTonttu(p.haltija, 'Haltijan vuoro', h('p', null, ikoni('haltija', 32), ' ',
      p.haltija === mina ? 'Sinä olet Haltija. Valitse Saalis.' : 'Ennusta, mitä Haltija heittää.')), 3000);
  }
}

function aarnivalkeaHetki(ed) {
  const miina = ed.aarnivalkea.laji === 'miina';
  return [
    h('h2', null, 'Aarnivalkea!'),
    kuva('kuvat/peli/icons/aarnivalkea.png', 128, 128, 'ikoni'),
    h('p', { class: 'iso-nimi' }, miina ? 'Miina' : 'Kultakaivos'),
    h('p', null, `Aarnipadassa oli ${ed.aarnivalkea.pata} hörppyä. `,
      miina ? 'Ohilyöneet juovat sen.' : 'Pata jaetaan muille.'),
  ];
}

function vuoronTulos(ed) {
  const ids = Object.keys(ed.yhteensa).sort((a, b) => ed.yhteensa[b] - ed.yhteensa[a]);
  return [
    h('h2', null, 'Vuoron tulos'),
    ed.nopat ? h('div', { class: 'nopat' }, noppaKuva(ed.nopat[0], 64), noppaKuva(ed.nopat[1], 64), h('span', { class: 'summa' }, '= ' + (ed.nopat[0] + ed.nopat[1]))) : null,
    h('ul', { class: 'tulos' }, ids.map((id) => {
      const n = ed.yhteensa[id];
      const voitosta = ed.juomat.filter((j) => j.kuka === id && j.syy === 'voitto').reduce((s, j) => s + j.maara, 0);
      return h('li', { class: n ? '' : 'ei-juo' }, tonttuKuva(tonttuOf(id), 64),
        h('span', null, n ? `${nimi(id)} juo ${n}!` : `${nimi(id)} ei juo.`,
          voitosta ? h('small', { class: 'heikko' }, ` (voitosta ${voitosta}, vuorosta ${n - voitosta})`) : null),
        n ? ikoni('horppy', 32) : null);
    })),
  ];
}

// ---------- Näkymät ----------

function piirra() {
  const vieritys = nakyma.scrollTop;
  nakyma.replaceChildren(...sisalto());
  nakyma.scrollTop = vieritys;
  $('jaa').hidden = !peliId || !data || !!data.peli;
  animoiNopat();
  animoiArvonta();
}

function sisalto() {
  if (!peliId) {
    return [h('section', { class: 'aloitus' },
      kuva('kuvat/tontut/256/55_pyry_pirtupullo.png', 256),
      h('h2', null, 'Metsän sydän'),
      h('p', null, 'Juomapeli 3–8 tontulle. Jokainen pelaa omalla puhelimellaan.'),
      nappi('Aloita uusi peli', aloitaUusiPeli),
      h('a', { class: 'saannot-linkki', href: 'saannot.html' }, 'Pelin säännöt'))];
  }
  if (data === undefined) return [h('p', { class: 'viesti' }, 'Ladataan peliä…')];
  if (data === null) {
    return [h('section', { class: 'viesti' },
      h('p', null, h('strong', null, 'Peliä ei löydy.'), h('br'), 'Peli on päätetty tai vanhentunut (2 päivää), tai linkki on väärä.'),
      nappi('Aloita uusi peli', aloitaUusiPeli))];
  }
  return data.peli ? peliNakyma(data.peli) : aulaNakyma(data.aula);
}

// ----- Aula -----

function aulaNakyma(aula) {
  const pelaajat = Object.entries(aula.pelaajat).sort(([, a], [, b]) => a.nro - b.nro);
  const oma = aula.pelaajat[mina];
  const osat = [];
  if (oma) {
    osat.push(omaTonttuArvonta(oma));
  } else if (pelaajat.length >= 8) {
    osat.push(h('p', { class: 'viesti' }, 'Peli on täynnä (8 pelaajaa).'));
  } else if (ui.liittyminenEpaonnistui) {
    osat.push(h('div', { class: 'viesti' },
      h('p', null, 'Liittyminen ei onnistunut.'),
      nappi('Yritä uudelleen', liityPeliin)));
  } else {
    osat.push(h('p', { class: 'viesti' }, 'Liitytään peliin…'));
  }
  osat.push(h('h3', null, `Pelaajat (${pelaajat.length}/8)`),
    h('div', { class: 'pelaajat' }, pelaajat.map(([id, p]) => h('div', { class: 'pelaaja' + (id === mina ? ' mina' : '') },
      tonttuKuva(p.tonttu, 64), h('div', { class: 'nimi' }, tavuta(TONTUT.get(p.tonttu)))))));
  osat.push(h('h3', null, 'Hörppykerroin'),
    h('div', { class: 'valitsin' }, E.KERTOIMET.map((k) =>
      h('button', { type: 'button', class: k === aula.kerroin ? 'valittu' : '', disabled: lahetetaan || !oma,
        onclick: () => aulaMuutos((d) => { d.aula.kerroin = k; return d; }) }, '× ' + kerroinTeksti(k)))),
    h('p', { class: 'heikko' }, 'Kaikki juotavat määrät kerrotaan tällä (pyöristys ylöspäin). Hörpyn koon päätätte itse.'));
  if (oma) {
    osat.push(nappi(pelaajat.length < 3 ? `Odotetaan pelaajia (vähintään 3)` : 'Aloita peli', aloitaPeli, 'ensisijainen iso',
      pelaajat.length < 3 || pelaajat.length > 8));
    osat.push(h('p', { class: 'heikko' }, 'Kutsu kaverit Kutsu-napista. Peliin ei voi liittyä enää, kun se on alkanut.'));
  }
  return [h('section', { class: 'aula' }, osat)];
}

// Oma tonttu ja arvonta: pelaaja antaa luvun 1–10, peli heittää nopan, tonttu nro = (luku − 1) × 6 + noppa.
function omaTonttuArvonta(oma) {
  const kaytetty = oma.arvontoja || 0;
  const jaljella = ARVONTOJA - kaytetty;
  const a = ui.arvonta;
  const avain = String(kaytetty);
  if (a.avain === undefined) a.avain = avain;   // avattaessa ei animoida vanhaa heittoa
  else if (a.avain !== avain) { a.avain = avain; a.loppuu = Date.now() + 900; setTimeout(piirra, 950); }
  const pyorii = Date.now() < a.loppuu;
  const he = oma.heitto;

  const osat = [
    h('div', { class: pyorii ? 'piilossa' : '' }, tonttuKuva(oma.tonttu, 128)),
    h('p', { class: 'iso-nimi' + (pyorii ? ' piilossa' : '') }, TONTUT.get(oma.tonttu))];
  if (he) {
    const kohde = (he.luku - 1) * 6 + he.noppa;
    osat.push(h('div', { class: 'arvontatulos' },
      h('span', null, `Luku ${he.luku}, noppa`),
      pyorii ? kuva('kuvat/peli/dice/noppa_pyorii_1.png', 64, 64, 'noppa') : noppaKuva(he.noppa, 64),
      h('span', { class: pyorii ? 'piilossa' : '' }, `→ nro ${kohde}`)));
    if (!pyorii && he.nro !== kohde) {
      osat.push(h('p', { class: 'heikko' }, he.nro ? `Nro ${kohde} oli jo toisella, sait saman rivin nro ${he.nro}.` : 'Koko rivi oli muilla, tonttu pysyi samana.'));
    }
  }
  if (jaljella <= 0) {
    osat.push(h('p', { class: 'heikko' }, 'Arvonnat käytetty.'));
  } else if (a.auki) {
    osat.push(h('p', null, 'Anna luku 1–10. Peli heittää nopan.'),
      h('div', { class: 'valitsin luvut' }, Array.from({ length: 10 }, (_, i) => h('button', {
        type: 'button', disabled: lahetetaan,
        onclick: () => { a.auki = false; aulaMuutos(arvoNumerolla(i + 1)); },
      }, String(i + 1)))),
      nappi('Peruuta', () => { a.auki = false; piirra(); }, 'hiljainen'));
  } else {
    osat.push(h('div', { class: 'arvontarivi' },
      nappi('Arvo uudelleen', () => { a.auki = true; piirra(); }, 'toissijainen', pyorii),
      h('span', { class: 'heikko arvontoja' }, `${jaljella}/${ARVONTOJA}`)));
  }
  return h('section', { class: 'oma-tonttu', id: 'oma-tonttu' }, osat);
}

// Arvonnan noppa pyörii, kunnes tulos paljastetaan (piirra kutsuu tätä joka kerta).
let arvontaAjastin = null;
function animoiArvonta() {
  if (arvontaAjastin || Date.now() >= ui.arvonta.loppuu) return;
  let ruutu = 0;
  arvontaAjastin = setInterval(() => {
    const k = document.querySelector('#oma-tonttu .arvontatulos .noppa');
    if (!k || Date.now() >= ui.arvonta.loppuu) { clearInterval(arvontaAjastin); arvontaAjastin = null; return; }
    k.src = `kuvat/peli/dice/noppa_pyorii_${(++ruutu % 4) + 1}.png`;
  }, 80);
}

// ----- Peli -----

function peliNakyma(p) {
  const pelaaja = p.p[mina];
  const osat = [tilarivi(p), pelaajaruudukko(p)];
  if (!pelaaja) osat.push(h('p', { class: 'viesti' }, 'Peli on jo alkanut. Voit seurata sitä, mutta et pelata.'));
  osat.push(toimintapaneeli(p));
  if (['heitto', 'revontulet', 'jako', 'reaktio'].includes(p.vaihe)) osat.push(ennustuslista(p, p.valinnat, p.saalis, p.vaihe === 'jako' || p.vaihe === 'reaktio'));
  if (pelaaja) osat.push(omaKasi(p));
  if (p.edellinen && p.vaihe !== 'loppu') {
    osat.push(h('details', { class: 'edellinen' }, h('summary', null, `Edellinen vuoro (${p.edellinen.vuoro})`),
      vuoronTulos(p.edellinen).slice(1), ennustuslista(p, p.edellinen.valinnat, p.edellinen.saalis, true)));
  }
  return osat;
}

function tilarivi(p) {
  return h('div', { class: 'tilarivi' },
    h('span', { class: 'pata' }, ikoni('aarnipata', 32), h('b', null, p.pata), ' Aarnipata'),
    h('span', null, `Vuoro ${p.vuoro}`),
    p.asetukset.kerroin !== 1 ? h('span', null, ikoni('horppy', 32), '× ' + kerroinTeksti(p.asetukset.kerroin)) : null,
    p.kielletyt.length ? h('span', { class: 'kielto' }, 'Kielletty: ' + p.kielletyt.map((r) => RYHMAN_NIMI[r]).join(', ')) : null);
}

function pelaajaruudukko(p) {
  const saalisNakyy = p.vaihe !== 'valinta' || mina === p.haltija;
  return h('div', { class: 'pelaajat' }, p.pelaajat.map(({ id }) => {
    const pp = p.p[id];
    const lukittu = p.valinnat[id]?.lukittu;
    return h('div', { class: 'pelaaja' + (id === mina ? ' mina' : '') + (id === p.haltija ? ' haltija' : '') },
      h('div', { class: 'kuva' }, tonttuKuva(tonttuOf(id), 64),
        id === p.haltija ? h('span', { class: 'merkki vasen' }, ikoni('haltija', 32)) : null,
        saalisNakyy && id === p.saalis && p.vaihe !== 'loppu' ? h('span', { class: 'merkki oikea' }, ikoni('saalis', 32)) : null,
        p.vaihe === 'valinta' && id !== p.haltija ? h('span', { class: 'lukko' + (lukittu ? ' ok' : '') }, lukittu ? '✓' : '…') : null),
      h('div', { class: 'nimi' }, tavuta(nimi(id))),
      h('div', { class: 'maat' }, E.kadenMaat(pp.kasi).map((m) => maaKuva(m)), h('span', null, pp.kasi.length + ' kpl')));
  }));
}

// Paljastetut ennustukset (ja tulokset, kun vuoro on ratkaistu).
function ennustuslista(p, valinnat, saalis, tulokset) {
  const rivit = Object.entries(valinnat || {}).map(([id, v]) => {
    let sisalto;
    if (!v || v.ohitettu) sisalto = [h('span', { class: 'heikko' }, 'ohitettiin')];
    else if (!v.ennustukset.length) sisalto = [h('span', { class: 'heikko' }, 'ei ennustusta')];
    else {
      sisalto = v.ennustukset.map((e, i) => h('span', { class: 'ennustus' + (tulokset && v.osumat ? (v.osumat[i] ? ' osui' : ' ohi') : '') },
        ennustusTeksti(e), tulokset && v.osumat ? (v.osumat[i] ? ' ✓' : ' ✗') : ''));
      const k = v.kyvyt || {};
      if (k.kaato) sisalto.push(h('span', { class: 'merkinta' }, 'Kaato'));
      if (k.haaste) sisalto.push(h('span', { class: 'merkinta' }, 'Haaste'));
      if (k.vasta) sisalto.push(h('span', { class: 'merkinta' }, 'Vasta → ' + nimi(k.vasta)));
      if (k.kuningas) sisalto.push(h('span', { class: 'merkinta' }, 'Kuningas: ' + RYHMAN_NIMI[k.kuningas]));
      if (v.mesimarja) sisalto.push(h('span', { class: 'merkinta' }, 'Mesimarja'));
    }
    return h('li', { class: id === saalis ? 'saalis' : '' }, tonttuKuva(tonttuOf(id), 64),
      h('div', null, h('div', { class: 'rivinimi' }, nimi(id), id === saalis ? [' ', ikoni('saalis', 32)] : null), h('div', { class: 'rivitieto' }, sisalto)));
  });
  return h('section', { class: 'paneeli' }, h('h3', null, 'Ennustukset'), h('ul', { class: 'ennustukset' }, rivit));
}

function noppaRivi(p) {
  if (!p.nopat) {
    const odottaa = () => kuva('kuvat/peli/dice/noppa_pyorii_1.png', 96, 96, 'noppa odottaa');
    return h('div', { class: 'nopat' }, odottaa(), odottaa(), h('span', { class: 'summa heikko' }, '?'));
  }
  return h('div', { class: 'nopat', id: 'nopat' }, noppaKuva(p.nopat[0], 96), noppaKuva(p.nopat[1], 96),
    h('span', { class: 'summa' }, '= ' + (p.nopat[0] + p.nopat[1])));
}

// Heittoanimaatio: pyörimisruudut nopeasti peräkkäin, lopuksi oikea silmäluku.
const noppaAvain = (p) => (p.nopat ? `${p.era}:${p.vuoro}:${p.nopat}:${p.uudelleen}:${!!p.revontulet}` : null);
let noppaAjastin = null;
function lopetaNoppaAnimaatio() {
  if (noppaAjastin) { clearInterval(noppaAjastin); noppaAjastin = null; }
  ui.noppa = null;
}
function paivitaNoppaRuutu() {
  const a = ui.noppa;
  if (!a) return false;
  const p = data?.peli;
  const kuvat = document.querySelectorAll('#nopat .noppa');
  const summa = document.querySelector('#nopat .summa');
  if (!p || !p.nopat || noppaAvain(p) !== a.avain || !kuvat.length) {
    lopetaNoppaAnimaatio();
    return false;
  }
  if (a.ruutu > 9) {
    a.indeksit.forEach((i) => { if (kuvat[i]) kuvat[i].src = `kuvat/peli/dice/noppa_${p.nopat[i]}.png`; });
    if (summa) summa.style.visibility = '';
    lopetaNoppaAnimaatio();
    return false;
  }
  a.indeksit.forEach((i) => {
    if (kuvat[i]) kuvat[i].src = `kuvat/peli/dice/noppa_pyorii_${((a.ruutu + i) % 4) + 1}.png`;
  });
  if (summa) summa.style.visibility = 'hidden';
  return true;
}
function animoiNopat() {
  const p = data?.peli;
  if (!p) { lopetaNoppaAnimaatio(); return; }
  const avain = noppaAvain(p);
  if (!avain) { lopetaNoppaAnimaatio(); return; }
  if (avain !== ui.noppaAvain) {
    const samaVuoro = ui.noppaAvain && ui.noppaAvain.startsWith(`${p.era}:${p.vuoro}:`);
    ui.noppaAvain = avain;
    lopetaNoppaAnimaatio();
    const kuvat = document.querySelectorAll('#nopat .noppa');
    if (!kuvat.length) return;
    let indeksit;
    if (!samaVuoro) {
      indeksit = [0, 1];
    } else if (p.revontulet) {
      indeksit = [p.revontulet.noppa];
    } else {
      const muuttuneet = [0, 1].filter((i) => p.ensimmainen?.[i] !== p.nopat[i]);
      if (muuttuneet.length) indeksit = muuttuneet;
      else if (ui.uudelleenNoppa?.avain === `${p.era}:${p.vuoro}`) indeksit = [ui.uudelleenNoppa.noppa];
      else indeksit = [0, 1];
    }
    ui.uudelleenNoppa = null;
    if (!indeksit.length) return;
    ui.noppa = { avain, indeksit, ruutu: 1 };
    paivitaNoppaRuutu();
    noppaAjastin = setInterval(() => {
      if (!ui.noppa) { lopetaNoppaAnimaatio(); return; }
      ui.noppa.ruutu += 1;
      paivitaNoppaRuutu();
    }, 80);
    return;
  }
  if (ui.noppa && ui.noppa.avain === avain) paivitaNoppaRuutu();
}

function toimintapaneeli(p) {
  const osat = [];
  const pelaaja = p.p[mina];
  switch (p.vaihe) {
    case 'valinta':
      if (!pelaaja) osat.push(h('p', null, 'Odotetaan ennustuksia…'));
      else if (mina === p.haltija) osat.push(...haltijanValinta(p));
      else if (p.valinnat[mina]?.lukittu) osat.push(...lukittuNakyma(p));
      else osat.push(...ennustusValitsin(p));
      break;
    case 'heitto':
      osat.push(noppaRivi(p));
      if (mina === p.haltija) osat.push(...haltijanHeitto(p));
      else osat.push(h('p', { class: 'keski' }, `${nimi(p.haltija)} heittää nopat…`));
      break;
    case 'revontulet':
      osat.push(noppaRivi(p));
      if (mina === p.revontuletOdottaa) osat.push(...revontuletNakyma(p));
      else osat.push(h('p', { class: 'keski heikko' }, 'Odotetaan hetki…'));
      break;
    case 'jako':
      osat.push(noppaRivi(p));
      osat.push(...jakoNakyma(p));
      break;
    case 'reaktio':
      osat.push(noppaRivi(p));
      if (p.reaktiot[mina] === 'odottaa') osat.push(...reaktioNakyma(p));
      else osat.push(h('p', { class: 'keski heikko' }, 'Odotetaan, että kortit on käytetty…'));
      break;
    case 'loppu':
      osat.push(...loppuNakyma(p));
      break;
  }
  osat.push(...jumissa(p));
  return h('section', { class: 'paneeli toiminta' }, osat);
}

// ----- Haltija valitsee Saaliin -----

function haltijanValinta(p) {
  if (!p.saalis) {
    return [h('h3', null, ikoni('saalis', 32), ' Valitse Saalis salaa'),
      h('p', { class: 'heikko' }, 'Jos Saalis lyö ohi, jaat 2. Jos Saalis osuu, juot 1.'),
      h('div', { class: 'valintaruudut' }, E.muutPelaajat(p).map((id) =>
        h('button', { type: 'button', class: 'ruutu', disabled: lahetetaan, onclick: () => laheta(mina, { tyyppi: 'saalis', kohde: id }) },
          tonttuKuva(tonttuOf(id), 64), h('span', null, nimi(id)))))];
  }
  return [h('p', null, ikoni('saalis', 32), ` Saalis: ${nimi(p.saalis)} `, h('span', { class: 'heikko' }, '(vain sinä näet)')),
    odotetaanRivi(p)];
}

function odotetaanRivi(p) {
  const ids = E.odotetaan(p).filter((id) => id !== mina);
  if (!ids.length) return null;
  return h('p', { class: 'heikko' }, 'Odotetaan: ' + ids.map(nimi).join(', '));
}

// ----- Lukitun pelaajan näkymä -----

function lukittuNakyma(p) {
  const v = p.valinnat[mina];
  const osat = [h('h3', null, 'Ennustus lukittu'),
    h('p', null, v.ennustukset.length ? v.ennustukset.map(ennustusTeksti).join(' + ') : 'Ei ennustusta tällä vuorolla.')];
  osat.push(...pollonNakyma(p));
  osat.push(odotetaanRivi(p));
  return osat;
}

function pollonNakyma(p) {
  const kohteet = p.pollot?.[mina] || [];
  return kohteet.map((id) => {
    const v = p.valinnat[id];
    return h('p', { class: 'pollo' }, 'Pöllön silmä: ', h('b', null, nimi(id)), ' – ',
      v?.lukittu ? (v.ennustukset.map(ennustusTeksti).join(' + ') || 'ei ennustusta') : 'ei ole vielä lukinnut');
  });
}

// ----- Ennustuksen valinta -----

function valinta(p) {
  const avain = p.era + ':' + p.vuoro;
  if (!ui.valinta || ui.valinta.avain !== avain) ui.valinta = { avain, ennustukset: [], kyvyt: {}, kortit: {}, jaljet: false };
  return ui.valinta;
}

function ennustusValitsin(p) {
  const v = valinta(p);
  const oma = p.p[mina];
  const sallitut = E.sallitutRyhmat(p, mina);
  const maksimi = v.kortit.orava ? 2 : 1;
  const tarvitaan = sallitut.length ? maksimi : 0;
  const osat = [h('h3', null, 'Ennusta Haltijan heitto'),
    h('p', { class: 'heikko' }, 'Panos 1 hörppy: ohi mennyt ennustus juottaa sen.' + (maksimi === 2 ? ' Oravan kätkö: valitse kaksi.' : ''))];

  if (!sallitut.length) osat.push(h('p', null, 'Sinulla ei ole sallittuja ennustuksia tällä vuorolla. Lukitse ilman ennustusta.'));

  const valittu = (tyyppi, arvo) => v.ennustukset.some((e) => e.tyyppi === tyyppi && (arvo === undefined || e.arvo === arvo));
  const valitse = (e) => {
    const i = v.ennustukset.findIndex((x) => x.tyyppi === e.tyyppi && x.arvo === e.arvo);
    if (i >= 0) v.ennustukset.splice(i, 1);
    else if (v.ennustukset.length < maksimi) v.ennustukset.push(e);
    else v.ennustukset[v.ennustukset.length - 1] = e;
    if (e.tyyppi !== 'jaljet' && !valittu('jaljet')) v.jaljet = false;
    piirra();
  };
  const ruudukko = h('div', { class: 'ennustusvalinta' });
  for (const tyyppi of Object.keys(E.ENNUSTUKSET)) {
    const d = E.ENNUSTUKSET[tyyppi];
    const sallittu = sallitut.includes(d.ryhma);
    ruudukko.append(h('button', {
      type: 'button',
      class: 'ennuste' + (valittu(tyyppi) || (tyyppi === 'jaljet' && v.jaljet) ? ' valittu' : '') + (d.riski ? ' riski' : ''),
      disabled: !sallittu || lahetetaan,
      onclick: () => {
        if (tyyppi === 'jaljet') { v.jaljet = !v.jaljet; v.ennustukset = v.ennustukset.filter((e) => e.tyyppi !== 'jaljet' || v.jaljet); piirra(); return; }
        valitse({ tyyppi });
      },
    }, h('b', null, d.nimi), h('small', null, ENNUSTUS_OHJE[tyyppi]), h('small', { class: 'palkinto' }, PALKINTO[d.ryhma])));
  }
  osat.push(ruudukko);
  if (v.jaljet && sallitut.includes('jaljet')) {
    osat.push(h('p', { class: 'heikko' }, 'Jäljet: valitse summa. Osuma jakaa |S−7| ja antaa kortin.'),
      h('div', { class: 'valitsin jaljet' }, E.JALKIEN_ARVOT.map((arvo) => h('button', {
        type: 'button', class: valittu('jaljet', arvo) ? 'valittu' : '', disabled: lahetetaan,
        onclick: () => valitse({ tyyppi: 'jaljet', arvo }),
      }, String(arvo)))));
  }

  // Karhunvoiman kyvyt
  const hinta = Object.keys(v.kyvyt).reduce((s, k) => s + E.KYVYT[k], 0);
  if (ui.kohdeValinta && ['vasta', 'kuningas'].includes(ui.kohdeValinta.tyyppi)) {
    const k = ui.kohdeValinta.tyyppi;
    if (k in v.kyvyt || oma.karhu - hinta < E.KYVYT[k]) ui.kohdeValinta = null;
  }
  if (ui.kohdeValinta?.tyyppi === 'pollo' && !oma.kasi.includes(ui.kohdeValinta.kortti)) {
    ui.kohdeValinta = null;
  }
  const keskenKyky = ui.kohdeValinta && ['vasta', 'kuningas'].includes(ui.kohdeValinta.tyyppi) ? ui.kohdeValinta.tyyppi : null;
  const varattu = keskenKyky ? E.KYVYT[keskenKyky] : 0;
  if (oma.karhu >= 3) {
    osat.push(h('h3', null, ikoni('karhunvoima', 32), ` Karhunvoima ${oma.karhu}/10`));
    const kyvyt = h('div', { class: 'kyvyt' });
    for (const [k, kustannus] of Object.entries(E.KYVYT)) {
      const paalla = k in v.kyvyt;
      const valinnassa = keskenKyky === k;
      const riittaa = paalla || valinnassa || oma.karhu - hinta - varattu >= kustannus;
      kyvyt.append(h('button', {
        type: 'button', class: 'kyky' + (paalla || valinnassa ? ' valittu' : ''), disabled: !riittaa || lahetetaan,
        onclick: () => {
          if (paalla) delete v.kyvyt[k];
          else if (valinnassa) ui.kohdeValinta = null;
          else if (k === 'vasta' || k === 'kuningas') ui.kohdeValinta = { tyyppi: k };
          else v.kyvyt[k] = true;
          piirra();
        },
      }, h('b', null, `${kustannus}: ${KYVYN_NIMI[k]}`), h('small', null,
        paalla && k === 'vasta' ? 'Kohde: ' + nimi(v.kyvyt.vasta)
          : paalla && k === 'kuningas' ? 'Kielletään: ' + RYHMAN_NIMI[v.kyvyt.kuningas]
            : valinnassa ? 'Valitse kohde alta'
              : KYVYN_OHJE[k])));
    }
    osat.push(kyvyt);
    if (ui.kohdeValinta?.tyyppi === 'vasta') {
      osat.push(h('p', null, 'Vastaennustus: valitse pelaaja'), pelaajaValitsin(E.muutPelaajat(p).filter((id) => id !== mina), (id) => {
        v.kyvyt.vasta = id; ui.kohdeValinta = null; piirra();
      }), h('p', null, nappi('Peruuta', () => { ui.kohdeValinta = null; piirra(); }, 'hiljainen')));
    }
    if (ui.kohdeValinta?.tyyppi === 'kuningas') {
      osat.push(h('p', null, 'Metsän kuningas: mikä ennustus kielletään seuraavalla vuorolla?'),
        h('div', { class: 'valitsin' }, E.RYHMAT.map((r) => h('button', { type: 'button', disabled: lahetetaan, onclick: () => {
          v.kyvyt.kuningas = r; ui.kohdeValinta = null; piirra();
        } }, RYHMAN_NIMI[r]))),
        h('p', null, nappi('Peruuta', () => { ui.kohdeValinta = null; piirra(); }, 'hiljainen')));
    }
  }

  // Ennen lukitusta käytettävät kortit
  const kortit = oma.kasi.filter((k) => ['mesimarja', 'oravan_katko', 'aarnikartta', 'pollon_silma'].includes(E.PAKKA[k].efekti));
  if (kortit.length) {
    osat.push(h('h3', null, 'Kortit ennen lukitusta'),
      h('p', { class: 'heikko' }, 'Käytetty kortti lähtee kädestä, ja sen maa menetetään.'));
    const nimiAvain = { mesimarja: 'mesimarja', oravan_katko: 'orava', aarnikartta: 'aarnikartta' };
    const rivi = h('div', { class: 'korttivalinta' });
    for (const kortti of kortit) {
      const efekti = E.PAKKA[kortti].efekti;
      const avain = nimiAvain[efekti];
      const kaytossa = avain && v.kortit[avain] === kortti;
      const polloValinnassa = efekti === 'pollon_silma' && ui.kohdeValinta?.tyyppi === 'pollo' && ui.kohdeValinta.kortti === kortti;
      const toinenSamaa = avain && v.kortit[avain] && v.kortit[avain] !== kortti;
      rivi.append(h('button', {
        type: 'button', class: 'korttinappi' + (kaytossa || polloValinnassa ? ' valittu' : ''), disabled: toinenSamaa || lahetetaan,
        onclick: () => {
          if (efekti === 'pollon_silma') { ui.kohdeValinta = polloValinnassa ? null : { tyyppi: 'pollo', kortti }; piirra(); return; }
          if (kaytossa) delete v.kortit[avain]; else v.kortit[avain] = kortti;
          if (efekti === 'oravan_katko' && !v.kortit.orava) {
            v.ennustukset = v.ennustukset.slice(0, 1);
            if (!v.ennustukset.some((e) => e.tyyppi === 'jaljet')) v.jaljet = false;
          }
          piirra();
        },
      }, korttiKuva(kortti, 64), h('span', null, (kaytossa ? '✓ ' : '') + E.EFEKTIT[efekti].nimi)));
    }
    osat.push(rivi);
    if (ui.kohdeValinta?.tyyppi === 'pollo') {
      const kortti = ui.kohdeValinta.kortti;
      osat.push(h('p', null, 'Pöllön silmä: kenen ennustuksen haluat nähdä?'),
        pelaajaValitsin(E.muutPelaajat(p).filter((id) => id !== mina), (id) => {
          ui.kohdeValinta = null;
          laheta(mina, { tyyppi: 'pollo', kortti, kohde: id });
        }),
        h('p', null, nappi('Peruuta', () => { ui.kohdeValinta = null; piirra(); }, 'hiljainen')));
    }
  }
  osat.push(...pollonNakyma(p));

  const kesken = !!keskenKyky;
  const ennustuksetValmis = v.ennustukset.length === tarvitaan;
  const valmis = ennustuksetValmis && !kesken;
  const lukitseTeksti = valmis
    ? 'Lukitse'
    : !ennustuksetValmis
      ? (tarvitaan === 2 ? 'Valitse kaksi ennustusta' : 'Valitse ennustus')
      : 'Valitse kohde';
  osat.push(nappi(lukitseTeksti, () => {
    ui.kohdeValinta = null;
    laheta(mina, {
      tyyppi: 'lukitse', ennustukset: v.ennustukset, kyvyt: v.kyvyt, kortit: v.kortit,
    });
  }, 'ensisijainen iso', !valmis));
  osat.push(odotetaanRivi(p));
  return osat;
}

function pelaajaValitsin(ids, valitse) {
  return h('div', { class: 'valintaruudut' }, ids.map((id) =>
    h('button', { type: 'button', class: 'ruutu', disabled: lahetetaan, onclick: () => valitse(id) },
      tonttuKuva(tonttuOf(id), 64), h('span', null, nimi(id)))));
}

// ----- Haltijan heitto -----

function haltijanHeitto(p) {
  if (!p.nopat) return [nappi('Heitä nopat', () => laheta(mina, { tyyppi: 'heita' }), 'ensisijainen iso')];
  const [a, b] = p.nopat;
  const osat = [];
  if (a === b && (a === 1 || a === 6 || p.aarnikartta)) {
    osat.push(h('p', { class: 'huomio' }, ikoni('aarnivalkea', 32), ' Tuplat! Aarnivalkea syttyy, jos hyväksyt heiton.'));
  }
  osat.push(nappi('Hyväksy heitto', () => laheta(mina, { tyyppi: 'hyvaksy' }), 'ensisijainen iso'));
  if (!p.uudelleen) {
    osat.push(h('p', { class: 'heikko' }, 'Kerran vuorossa: juo 1 ja heitä yksi noppa uudelleen.'),
      h('div', { class: 'valitsin' },
        nappi(`Juo 1, heitä vasen (${a})`, () => { ui.uudelleenNoppa = { avain: `${p.era}:${p.vuoro}`, noppa: 0 }; laheta(mina, { tyyppi: 'uudelleen', noppa: 0 }); }, 'toissijainen'),
        nappi(`Juo 1, heitä oikea (${b})`, () => { ui.uudelleenNoppa = { avain: `${p.era}:${p.vuoro}`, noppa: 1 }; laheta(mina, { tyyppi: 'uudelleen', noppa: 1 }); }, 'toissijainen')));
  }
  return osat;
}

// ----- Revontulet -----

function revontuletNakyma(p) {
  const napit = [];
  p.nopat.forEach((arvo, noppa) => {
    for (const muutos of [-1, 1]) {
      const uusi = arvo + muutos;
      if (uusi < 1 || uusi > 6) continue;
      napit.push(nappi(`${arvo} → ${uusi}`, () => laheta(mina, { tyyppi: 'revontulet', noppa, muutos }), 'toissijainen'));
    }
  });
  return [h('h3', null, 'Revontulet'), h('p', { class: 'heikko' }, KORTIN_TEKSTI.revontulet),
    h('div', { class: 'valitsin' }, napit), nappi('En käytä', () => laheta(mina, { tyyppi: 'revontulet', ohita: true }), 'toissijainen')];
}

// ----- Hörppyjen jako -----

function jakoNakyma(p) {
  const omat = p.velvoitteet.filter((v) => !v.tehty && v.kuka === mina);
  if (!omat.length) {
    return [h('p', { class: 'keski heikko' }, 'Odotetaan, että hörpyt on jaettu: ' + E.odotetaan(p).map(nimi).join(', '))];
  }
  const v = omat[0];
  const muut = p.pelaajat.map((x) => x.id).filter((id) => id !== mina);
  if (v.laji === 'hiisi') {
    return [h('h3', null, 'Anna Hiisi pois'), h('p', { class: 'heikko' }, 'Osuit riskiennustukseen tai heitit tuplat: Hiisi siirtyy valitsemallesi pelaajalle.'),
      pelaajaValitsin(muut, (id) => laheta(mina, { tyyppi: 'annaHiisi', velvoite: v.id, kohde: id }))];
  }
  const jakoAvain = `${p.era}:${p.vuoro}:${v.id}`;
  const jako = (ui.jako[jakoAvain] ||= {});
  const jaettu = Object.values(jako).reduce((s, n) => s + n, 0);
  const jaljella = v.maara - jaettu;
  const syy = { osuma: 'Osuit!', saalis: 'Saalis löi ohi.', vastaennustus: 'Vastaennustus osui.', kultakaivos: 'Kultakaivos!' }[v.syy] || '';
  const osat = [h('h3', null, ikoni('horppy', 32), ` ${syy} Jaa ${v.maara} hörppyä`),
    h('p', { class: 'heikko' }, v.katot ? `Samalle pelaajalle enintään ${E.KATTO_PELAAJA}.` : 'Ei kattoja: voit antaa kaikki samalle.',
      !v.kerrottu && p.asetukset.kerroin !== 1 ? ` Saajat juovat kertoimella × ${kerroinTeksti(p.asetukset.kerroin)}.` : '')];
  const lista = h('ul', { class: 'jako' });
  for (const id of muut) {
    const n = jako[id] || 0;
    const voiLisata = jaljella > 0 && (!v.katot || n < E.KATTO_PELAAJA);
    lista.append(h('li', null, tonttuKuva(tonttuOf(id), 64), h('span', { class: 'rivinimi' }, nimi(id)),
      h('button', { type: 'button', class: 'pieni', disabled: !n, onclick: () => { jako[id] = n - 1; piirra(); } }, '−'),
      h('b', { class: 'maara' }, n),
      h('button', { type: 'button', class: 'pieni', disabled: !voiLisata, onclick: () => { jako[id] = n + 1; piirra(); } }, '+')));
  }
  osat.push(lista, nappi(jaljella ? `Jaettavana vielä ${jaljella}` : 'Jaa hörpyt', () => {
    const lopullinen = Object.fromEntries(Object.entries(jako).filter(([, n]) => n > 0));
    laheta(mina, { tyyppi: 'jaa', velvoite: v.id, jako: lopullinen });
  }, 'ensisijainen iso', jaljella !== 0));
  return osat;
}

// ----- Reaktiokortit -----

const REAKTIO_AIKA_S = 15;

function reaktioNakyma(p) {
  const omat = p.juomat.filter((j) => j.kuka === mina && j.reagoitava);
  const maara = omat.reduce((s, j) => s + j.maara, 0);
  const kortit = p.p[mina].kasi.filter((k) => E.EFEKTIT[E.PAKKA[k].efekti].ajoitus === 'reaktio');
  if (ui.kohdeValinta && ['peilijarvi', 'metsan_kaiku'].includes(ui.kohdeValinta.tyyppi) && !kortit.includes(ui.kohdeValinta.kortti)) {
    ui.kohdeValinta = null;
  }
  const osat = [h('h3', null, ikoni('horppy', 32), ` Juot tällä vuorolla ${maara}`),
    h('p', { class: 'heikko' }, omat.map((j) => `${SYY[j.syy] || j.syy} ${j.maara}`).join(', ')),
    h('p', null, 'Käytätkö korttia?')];
  const rivi = h('div', { class: 'korttivalinta' });
  for (const kortti of kortit) {
    const efekti = E.PAKKA[kortti].efekti;
    const valinnassa = ui.kohdeValinta?.tyyppi === efekti && ui.kohdeValinta.kortti === kortti;
    rivi.append(h('button', {
      type: 'button', class: 'korttinappi' + (valinnassa ? ' valittu' : ''), disabled: lahetetaan,
      onclick: () => {
        if (efekti === 'peilijarvi' || efekti === 'metsan_kaiku') {
          ui.kohdeValinta = valinnassa ? null : { tyyppi: efekti, kortti };
          piirra();
          return;
        }
        ui.kohdeValinta = null;
        laheta(mina, { tyyppi: 'reagoi', kortti });
      },
    }, korttiKuva(kortti, 64), h('span', null, E.EFEKTIT[efekti].nimi), h('small', null, KORTIN_TEKSTI[efekti])));
  }
  osat.push(rivi);
  if (ui.kohdeValinta && ['peilijarvi', 'metsan_kaiku'].includes(ui.kohdeValinta.tyyppi)) {
    const { kortti, tyyppi } = ui.kohdeValinta;
    osat.push(h('p', null, tyyppi === 'peilijarvi' ? 'Kuka juo osuutesi?' : 'Kuka juo saman määrän?'),
      pelaajaValitsin(p.pelaajat.map((x) => x.id).filter((id) => id !== mina), (id) => {
        ui.kohdeValinta = null;
        laheta(mina, { tyyppi: 'reagoi', kortti, kohde: id });
      }),
      h('p', null, nappi('Peruuta', () => { ui.kohdeValinta = null; piirra(); }, 'hiljainen')));
  }
  osat.push(h('button', { type: 'button', class: 'toissijainen', disabled: lahetetaan, onclick: () => { ui.kohdeValinta = null; laheta(mina, { tyyppi: 'reagoi', ohita: true }); } },
    'En käytä ', h('span', { id: 'reaktio-aika' }, `(${reaktioJaljella(p)} s)`)));
  return osat;
}

function reaktioJaljella(p) {
  const avain = p.era + ':' + p.vuoro;
  if (ui.reaktioAlku.avain !== avain) ui.reaktioAlku = { avain, alku: Date.now(), ohitettu: false };
  return Math.max(0, REAKTIO_AIKA_S - Math.floor((Date.now() - ui.reaktioAlku.alku) / 1000));
}

// ----- Pelin loppu -----

function loppuNakyma(p) {
  const ed = p.edellinen;
  return [h('h3', null, 'Metsän sydän!'),
    h('div', { class: 'voittajat' }, p.voittajat.map((id) => h('div', null, tonttuKuva(tonttuOf(id), 128), h('p', { class: 'iso-nimi' }, nimi(id))))),
    h('p', null, 'Muut juovat yhtä monta hörppyä kuin heillä on kortteja kädessä.'),
    ed ? vuoronTulos(ed).slice(1) : null,
    p.p[mina] ? nappi('Uusi erä samoilla pelaajilla', uusiEra, 'ensisijainen iso') : null,
    h('p', { class: 'heikko' }, `Aarnipata (${p.pata}) säilyy uuteen erään.`),
    p.p[mina] ? paataPeliOsa() : null];
}

// Pieni Päätä peli -nappi: poistaa pelin kaikilta heti. Kysyy kerran varmistuksen.
function paataPeliOsa() {
  if (!ui.paataVarmistus) {
    return h('div', { class: 'paata' }, nappi('Päätä peli', () => { ui.paataVarmistus = true; piirra(); }, 'hiljainen'));
  }
  return h('div', { class: 'paata' },
    h('p', { class: 'heikko' }, 'Peli poistetaan kaikilta heti, eikä sitä voi palauttaa.'),
    h('div', { class: 'rivi' },
      nappi('Peruuta', () => { ui.paataVarmistus = false; piirra(); }, 'hiljainen'),
      nappi('Poista peli', paataPeli, 'hiljainen vaara')));
}

async function paataPeli() {
  if (lahetetaan) return;
  lahetetaan = true;
  piirra();
  try {
    await poista(peliId);
    lahetetaan = false;
    avaa(null);
    ilmoita('Peli poistettiin.');
  } catch (e) {
    console.error(e);
    lahetetaan = false;
    ilmoita('Pelin poisto ei onnistunut. Tarkista yhteys.');
    piirra();
  }
}

// ----- Oma käsi -----

function omaKasi(p) {
  const oma = p.p[mina];
  return h('section', { class: 'paneeli' },
    h('h3', null, 'Oma käsi'),
    h('div', { class: 'omat-arvot' },
      h('span', null, ikoni('neulanen', 32), ` Neulaset ${oma.neulaset}/3`),
      h('span', null, ikoni('karhunvoima', 32), ` Karhunvoima ${oma.karhu}/10`)),
    oma.kasi.length
      ? h('div', { class: 'kasi' }, oma.kasi.map((k) => h('button', { type: 'button', class: 'kasikortti', onclick: () => naytaKortti(k) }, korttiKuva(k, 64))))
      : h('p', { class: 'heikko' }, 'Ei kortteja. Kortteja saa riskiennustusten osumista, neulasista ja Haltijan tuplista. Kolmen eri maan kortit voittavat pelin.'));
}

function naytaKortti(kortti) {
  const { efekti, maa } = E.PAKKA[kortti];
  $('kortti-sisalto').replaceChildren(
    h('div', { class: 'kortti-iso' }, korttiKuva(kortti, 128)),
    h('h2', { id: 'kortti-otsikko' }, E.EFEKTIT[efekti].nimi),
    h('p', null, maa ? ['Maa: ', maaKuva(maa, 18), ' ', MAAN_NIMI[maa]] : 'Ei maata.'),
    h('p', null, KORTIN_TEKSTI[efekti]),
    E.EFEKTIT[efekti].ajoitus ? h('p', { class: 'heikko' }, KORTIN_AJOITUS[E.EFEKTIT[efekti].ajoitus],
      ' Käyttö vie kortin kädestä, ja sen maa menetetään.') : null);
  $('kortti-ikkuna').showModal();
}
$('kortti-sulje').addEventListener('click', () => $('kortti-ikkuna').close());
$('kortti-ikkuna').addEventListener('click', (e) => { if (e.target === $('kortti-ikkuna')) $('kortti-ikkuna').close(); });

// ----- Jumiutuminen: kun joku ei toimi minuuttiin, kuka tahansa voi jatkaa hänen puolestaan -----

const JUMI_S = 60;

function odotusAvain(p, ids) {
  const lisa = p.vaihe === 'heitto'
    ? (p.nopat ? '1' : '0')
    : p.vaihe === 'jako'
      ? p.velvoitteet.filter((v) => !v.tehty && v.kuka !== mina).map((v) => v.id).join(',')
      : '';
  return `${p.era}:${p.vuoro}:${p.vaihe}:${ids.join(',')}:${lisa}`;
}

function jumissa(p) {
  const ids = E.odotetaan(p).filter((id) => id !== mina);
  if (!ids.length || !p.p[mina]) return [];
  const avain = odotusAvain(p, ids);
  if (ui.odotus.avain !== avain) ui.odotus = { avain, alku: Date.now() };
  if (Date.now() - ui.odotus.alku < JUMI_S * 1000) return [];
  return [h('div', { class: 'jumi' }, h('p', { class: 'heikko' }, 'Joku ei ole tehnyt siirtoaan minuuttiin.'),
    ids.map((id) => nappi(p.vaihe === 'valinta' && id !== p.haltija ? `Ohita ${nimi(id)}` : `Jatka: ${nimi(id)}`,
      () => puolesta(p, id), 'toissijainen')))];
}

// Siirto jumiutuneen pelaajan puolesta: ohitus tai yksinkertainen oletusvalinta.
function puolesta(p, id) {
  const muut = p.pelaajat.map((x) => x.id).filter((x) => x !== id);
  const satunnainen = (t) => t[Math.floor(rng() * t.length)];
  switch (p.vaihe) {
    case 'valinta':
      if (id === p.haltija) return laheta(id, { tyyppi: 'saalis', kohde: satunnainen(E.muutPelaajat(p)) });
      return laheta(p.haltija, { tyyppi: 'ohita', kohde: id });
    case 'heitto': return laheta(id, { tyyppi: p.nopat ? 'hyvaksy' : 'heita' });
    case 'revontulet': return laheta(id, { tyyppi: 'revontulet', ohita: true });
    case 'reaktio': return laheta(id, { tyyppi: 'reagoi', ohita: true });
    case 'jako': {
      const v = p.velvoitteet.find((x) => !x.tehty && x.kuka === id);
      if (v.laji === 'hiisi') return laheta(id, { tyyppi: 'annaHiisi', velvoite: v.id, kohde: satunnainen(muut) });
      const jako = {};
      for (let jaljella = v.maara; jaljella > 0;) {
        const k = satunnainen(muut);
        if (!v.katot || (jako[k] || 0) < E.KATTO_PELAAJA) { jako[k] = (jako[k] || 0) + 1; jaljella--; }
      }
      return laheta(id, { tyyppi: 'jaa', velvoite: v.id, jako });
    }
  }
}

// Sekunnin välein: reaktion aikaraja ja jumiutumisen tarkistus. Näkymä piirretään uudelleen vain,
// kun jotain muuttuu, jotta napit eivät vaihdu kesken painalluksen.
setInterval(() => {
  const p = data?.peli;
  if (!p) return;
  if (p.vaihe === 'reaktio' && p.reaktiot[mina] === 'odottaa') {
    const s = reaktioJaljella(p);
    const el = $('reaktio-aika');
    if (el) el.textContent = `(${s} s)`;
    if (s === 0 && !lahetetaan && !ui.reaktioAlku.ohitettu) {
      ui.reaktioAlku.ohitettu = true;
      ui.kohdeValinta = null;
      laheta(mina, { tyyppi: 'reagoi', ohita: true });
    }
  }
  const ids = E.odotetaan(p).filter((id) => id !== mina);
  if (ids.length && p.p[mina] && !document.querySelector('.jumi')) {
    const avain = odotusAvain(p, ids);
    if (ui.odotus.avain === avain && Date.now() - ui.odotus.alku >= JUMI_S * 1000) piirra();
  }
}, 1000);

// ---------- Muutokset ----------

async function laheta(kuka, toiminto) {
  if (lahetetaan) return;
  lahetetaan = true;
  piirra();
  try {
    await muuta(peliId, (d) => {
      if (!d || !d.peli) throw new E.SaantoVirhe('Peliä ei löydy.');
      const { tila } = E.toiminto(d.peli, kuka, toiminto, rng);
      return { ...d, peli: tila };
    });
  } catch (e) {
    if (e instanceof E.SaantoVirhe) ilmoita(e.message);
    else { console.error(e); ilmoita('Siirto ei onnistunut. Tarkista yhteys.'); }
  } finally {
    lahetetaan = false;
    piirra();
  }
}

async function aulaMuutos(fn, onVirhe) {
  if (lahetetaan) return;
  lahetetaan = true;
  piirra();
  try {
    await muuta(peliId, (d) => {
      if (!d || d.peli) return null;
      return fn(structuredClone(d));
    });
  } catch (e) {
    console.error(e);
    ilmoita('Muutos ei onnistunut. Tarkista yhteys.');
    if (onVirhe) onVirhe();
  } finally {
    lahetetaan = false;
    piirra();
  }
}

function liityPeliin() {
  if (lahetetaan) return;
  ui.liittyminenEpaonnistui = false;
  const kohde = ui;
  aulaMuutos(liity, () => { kohde.liittyminenEpaonnistui = true; });
}

const varatut = (d) => Object.values(d.aula.pelaajat).map((p) => p.tonttu);

function liity(d) {
  if (d.aula.pelaajat[mina] || Object.keys(d.aula.pelaajat).length >= 8) return null;
  const nro = Math.max(0, ...Object.values(d.aula.pelaajat).map((p) => p.nro)) + 1;
  d.aula.pelaajat[mina] = { tonttu: E.arvoUusiTonttu(varatut(d), TONTTU_IDT, rng), arvontoja: 0, nro };
  return d;
}

// Tonttu numerolla (01–60 tiedostonimen alussa).
const tonttuNro = (nro) => TONTTU_IDT.find((s) => s.startsWith(String(nro).padStart(2, '0') + '_'));

// Arvonta luvulla 1–10: noppa valitsee tontun rivistä (luku − 1) × 6 + 1 … luku × 6.
// Jos osuttu tonttu on jo toisella, saadaan saman rivin seuraava vapaa (rivin lopusta jatketaan alusta).
function arvoNumerolla(luku) {
  return (d) => {
    const oma = d.aula.pelaajat[mina];
    if (!oma || (oma.arvontoja || 0) >= ARVONTOJA) return null;
    const noppa = Math.floor(rng() * 6) + 1;
    const muilla = Object.entries(d.aula.pelaajat).filter(([id]) => id !== mina).map(([, p]) => p.tonttu);
    let nro = null;
    for (let i = 0; i < 6 && !nro; i++) {
      const n = (luku - 1) * 6 + ((noppa - 1 + i) % 6) + 1;
      if (!muilla.includes(tonttuNro(n))) nro = n;
    }
    if (nro) oma.tonttu = tonttuNro(nro);
    oma.arvontoja = (oma.arvontoja || 0) + 1;
    oma.heitto = { luku, noppa, nro };
    return d;
  };
}

function aloitaPeli() {
  aulaMuutos((d) => {
    const pelaajat = Object.entries(d.aula.pelaajat).sort(([, a], [, b]) => a.nro - b.nro).map(([id, p]) => ({ id, tonttu: p.tonttu }));
    d.peli = E.uusiPeli({ pelaajat, kerroin: d.aula.kerroin, pata: d.aula.pata || 0 }, rng);
    return d;
  });
}

async function uusiEra() {
  if (lahetetaan) return;
  lahetetaan = true;
  try {
    await muuta(peliId, (d) => (d?.peli?.vaihe === 'loppu' ? { ...d, peli: E.uusiEra(d.peli, rng) } : null));
  } catch (e) {
    console.error(e);
    ilmoita('Uusi erä ei alkanut. Tarkista yhteys.');
  } finally {
    lahetetaan = false;
    piirra();
  }
}

async function aloitaUusiPeli() {
  if (lahetetaan) return;
  lahetetaan = true;
  piirra();
  const id = uusiPeliId();
  const oma = omaTunnus(id);
  const uusi = { aula: { pelaajat: { [oma]: { tonttu: E.arvoUusiTonttu([], TONTTU_IDT, rng), arvontoja: 0, nro: 1 } }, kerroin: 1 }, peli: null };
  try {
    await muuta(id, (d) => (d ? null : uusi));
  } catch (e) {
    console.error(e);
    lahetetaan = false;
    ilmoita(e.code === 'ei-asetuksia' ? e.message : 'Pelin luonti ei onnistunut. Tarkista yhteys.');
    piirra();
    return;
  }
  lahetetaan = false;
  avaa(id);
}

// ---------- Avaaminen ----------

function asetaOsoite(id) {
  const uusi = (PAIKALLINEN ? location.search : '') + (id ? '#' + id : '');
  if ((id || '') !== location.hash.slice(1)) history.replaceState(null, '', location.pathname + uusi);
}

function avaa(id) {
  if (lopeta) { lopeta(); lopeta = null; }
  lopetaNoppaAnimaatio();
  peliId = id;
  mina = id ? omaTunnus(id) : null;
  data = undefined;
  ui = uusiUi();
  hetket.length = 0;
  seuraavaHetki();
  asetaOsoite(id);
  piirra();
  if (!id) return;
  lopeta = kuuntele(id, (d) => {
    data = d;
    if (d && !d.peli) ui.alustettu = true;   // aulasta alkava peli näyttää heti ensimmäisen Haltijan
    if (d && !d.peli && !d.aula.pelaajat[mina] && Object.keys(d.aula.pelaajat).length < 8 && !ui.liittyminenEpaonnistui) liityPeliin();
    if (d?.peli) { synkronoiUi(d.peli); tunnistaHetket(d.peli); }
    piirra();
  }, (e) => {
    console.error(e);
    if (e?.code === 'permission-denied') { data = null; piirra(); } else ilmoita(e?.message || 'Yhteysvirhe');
  });
}

// ---------- Kutsuminen ----------

$('jaa').addEventListener('click', async () => {
  const url = location.origin + location.pathname + (PAIKALLINEN ? '?paikallinen' : '') + '#' + peliId;
  if (matchMedia('(pointer: coarse)').matches && navigator.share) {
    try { await navigator.share({ title: 'Kännitonttu', text: 'Liity juomapeliin!', url }); } catch {}
    return;
  }
  try { await navigator.clipboard.writeText(url); ilmoita('Linkki kopioitu'); } catch {
    $('linkki').value = url;
    $('linkki-ikkuna').showModal();
    $('linkki').select();
  }
});
$('linkki-kopioi').addEventListener('click', async () => {
  $('linkki').select();
  let ok = false;
  try { await navigator.clipboard.writeText($('linkki').value); ok = true; } catch { try { ok = document.execCommand('copy'); } catch {} }
  if (ok) { $('linkki-ikkuna').close(); ilmoita('Linkki kopioitu'); } else ilmoita('Kopioi linkki kentästä');
});
$('linkki-sulje').addEventListener('click', () => $('linkki-ikkuna').close());

// ---------- Näkyvä alue ja yhteys ----------

if (window.visualViewport) {
  const paivita = () => {
    document.documentElement.style.setProperty('--nakyva', visualViewport.height * visualViewport.scale + 'px');
    if (window.scrollY) window.scrollTo(0, 0);
  };
  visualViewport.addEventListener('resize', paivita);
  visualViewport.addEventListener('scroll', paivita);
  paivita();
}
const paivitaYhteys = () => {
  $('offline').hidden = navigator.onLine;
  if (navigator.onLine) ui.reaktioAlku.ohitettu = false;
};
addEventListener('online', paivitaYhteys);
addEventListener('offline', paivitaYhteys);
paivitaYhteys();

// ---------- Käynnistys ----------

function kaynnista() {
  const id = location.hash.slice(1);
  if (!id) { if (peliId !== null || !nakyma.childElementCount) avaa(null); return; }
  if (!kelpaaId(id)) { avaa(null); return; }
  if (id !== peliId) avaa(id);
}
addEventListener('hashchange', kaynnista);
siivoaTunnukset();
kaynnista();
if (!PAIKALLINEN) setTimeout(() => kuukausisiivous().catch(() => {}), 5000);

if ('serviceWorker' in navigator && !PAIKALLINEN) {
  navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).catch(() => {});
}
