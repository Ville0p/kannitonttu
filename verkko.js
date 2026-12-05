// Pelin tallennus ja synkronointi.
// - Firestore: jokainen peli on yksi dokumentti pelit/{tunnus}. Kaikki muutokset tehdään transaktiolla
//   (luetaan uusin tila, sääntömoottori laskee uuden, kirjoitetaan), joten samanaikaiset siirrot
//   eivät kumoa toisiaan. Välimuisti on vain muistissa: laitteelle ei jää pelistä mitään.
// - Paikallinen testitila (?paikallinen, vain localhost): sama rajapinta localStoragen päällä,
//   jotta pelin voi testata usealla "pelaajalla" samassa selaimessa ilman tietokantaa.

const FB = 'https://www.gstatic.com/firebasejs/13.2.0/';

// Firebase-verkkosovelluksen asetukset. Nämä eivät ole salaisuuksia: tietoja suojaavat
// Firestoren säännöt (firestore.rules).
export const FIREBASE = {
  apiKey: 'AIzaSyDc0zJDmxld04qCn_FS4e57TTndX9nRn3M',
  authDomain: 'kannitonttu-1529b.firebaseapp.com',
  projectId: 'kannitonttu-1529b',
  appId: '1:1087237600900:web:389a5bf1680ed3dfbc34d1',
};

const parametrit = new URLSearchParams(location.search);
export const PAIKALLINEN = parametrit.has('paikallinen') &&
  ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname);

export const kelpaaId = (id) => /^[A-Za-z0-9_-]{22}$/.test(id);

function satunnainen(tavuja) {
  const t = crypto.getRandomValues(new Uint8Array(tavuja));
  return btoa(String.fromCharCode(...t)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
export const uusiPeliId = () => satunnainen(16);   // 128 bittiä, 22 merkkiä
const uusiPelaajaId = () => 'p' + [...crypto.getRandomValues(new Uint8Array(6))].map((b) => b.toString(16).padStart(2, '0')).join('');

// ---------- Pelaajan tunnus ----------
// Laite muistaa vain, kuka pelaaja se on tietyssä pelissä (avain sisältää pelin tunnuksen).
// Viimeisintä peliä ei muisteta: peliin pääsee vain sen linkillä. Yli 3 päivää vanhat poistetaan.

const TUNNUS = 'kannitonttu:';
const TUNNUS_IKA_MS = 3 * 24 * 60 * 60 * 1000;

export function omaTunnus(peliId) {
  if (PAIKALLINEN && parametrit.get('pelaaja')) return parametrit.get('pelaaja');
  try {
    const tallennettu = JSON.parse(localStorage.getItem(TUNNUS + peliId));
    if (tallennettu && tallennettu.id) return tallennettu.id;
  } catch {}
  const id = uusiPelaajaId();
  try { localStorage.setItem(TUNNUS + peliId, JSON.stringify({ id, aika: Date.now() })); } catch {}
  return id;
}

export function siivoaTunnukset() {
  try {
    for (const avain of Object.keys(localStorage)) {
      if (!avain.startsWith(TUNNUS)) continue;
      let aika = 0;
      try { aika = JSON.parse(localStorage.getItem(avain)).aika || 0; } catch {}
      if (aika < Date.now() - TUNNUS_IKA_MS) localStorage.removeItem(avain);
    }
  } catch {}
}

// ---------- Firestore ----------

let fs = null;
let db = null;

async function tietokanta() {
  if (db) return db;
  if (!FIREBASE) throw Object.assign(new Error('Tietokantaa ei ole vielä määritetty.'), { code: 'ei-asetuksia' });
  const [app, firestore] = await Promise.all([import(FB + 'firebase-app.js'), import(FB + 'firebase-firestore.js')]);
  fs = firestore;
  db = fs.initializeFirestore(app.initializeApp(FIREBASE), {
    localCache: fs.memoryLocalCache(),
    ignoreUndefinedProperties: true,
  });
  return db;
}

// Kuuntelee pelin dokumenttia. kun(data) saa null, jos peliä ei ole (tai se on päättynyt).
export function kuuntele(id, kun, virhe) {
  if (PAIKALLINEN) return paikallinen.kuuntele(id, kun);
  let lopeta = null;
  let lopetettu = false;
  tietokanta().then((d) => {
    if (lopetettu) return;
    lopeta = fs.onSnapshot(fs.doc(d, 'pelit', id), (s) => {
      if (!s.exists() && s.metadata.fromCache) return;   // odotetaan palvelimen vastausta
      kun(s.exists() ? s.data() : null);
    }, virhe);
  }).catch(virhe);
  return () => { lopetettu = true; if (lopeta) lopeta(); };
}

// Muuttaa pelin tilaa transaktiossa. muutos(vanha) palauttaa uuden datan tai null (ei muutosta);
// se voi myös heittää virheen (esim. sääntömoottorin SaantoVirhe), jolloin mitään ei kirjoiteta.
// Jokainen muutos päivittää samalla vanhenemismerkinnän (kuukausisiivous, ks. siivous.js).
export async function muuta(id, muutos) {
  if (PAIKALLINEN) return paikallinen.muuta(id, muutos);
  const d = await tietokanta();
  const ref = fs.doc(d, 'pelit', id);
  const merkinta = fs.doc(d, 'vanhenemiset', id);
  await fs.runTransaction(d, async (tx) => {
    const s = await tx.get(ref);
    const uusi = muutos(s.exists() ? s.data() : null);
    if (!uusi) return;
    const { muokattu, ...puhdas } = uusi;
    tx.set(ref, { ...puhdas, muokattu: fs.serverTimestamp() });
    tx.set(merkinta, { muokattu: fs.serverTimestamp() });
  });
}

// Poistaa päättyneen pelin heti (Päätä peli). Säännöt sallivat sen vain, kun peli on loppunut.
// Vanhenemismerkintä poistetaan samalla kirjoituksella, ja laite unohtaa oman tunnuksensa.
export async function poista(id) {
  if (PAIKALLINEN) paikallinen.poista(id);
  else {
    const d = await tietokanta();
    const b = fs.writeBatch(d);
    b.delete(fs.doc(d, 'pelit', id));
    b.delete(fs.doc(d, 'vanhenemiset', id));
    await b.commit();
  }
  try { localStorage.removeItem(TUNNUS + id); } catch {}
}

// ---------- Paikallinen testitila ----------

const paikallinen = (() => {
  const avain = (id) => 'kannitonttu-paikallinen:' + id;
  const kuuntelijat = new Set();
  const lue = (id) => { try { return JSON.parse(localStorage.getItem(avain(id))); } catch { return null; } };
  return {
    kuuntele(id, kun) {
      const k = { id, kun };
      const kuulija = (e) => { if (e.key === avain(id)) kun(lue(id)); };
      kuuntelijat.add(k);
      addEventListener('storage', kuulija);
      setTimeout(() => kun(lue(id)));
      return () => { kuuntelijat.delete(k); removeEventListener('storage', kuulija); };
    },
    async muuta(id, muutos) {
      const uusi = muutos(lue(id));
      if (!uusi) return;
      localStorage.setItem(avain(id), JSON.stringify({ ...uusi, muokattu: Date.now() }));
      for (const k of kuuntelijat) if (k.id === id) k.kun(lue(id));
    },
    poista(id) {
      localStorage.removeItem(avain(id));
      for (const k of kuuntelijat) if (k.id === id) k.kun(null);
    },
  };
})();
