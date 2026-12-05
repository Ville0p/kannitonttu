// Kuukausisiivous: kerran kuukaudessa ensimmäinen sovelluksen avaus poistaa tietokannasta pelit,
// joita ei ole muokattu 3 päivään (peli päättyy jo 2 päivän jälkeen). Säännöt sallivat
// vanhenemisluettelosta vain vanhentuneiden pelien haun ja tarkistavat rajan palvelimen kellosta
// (firestore.rules), joten laitteen väärä kello ei voi poistaa käynnissä olevia pelejä.
// Firestoren TTL vaatisi maksullisen paketin, joten siivous tehdään näin (sama kuin kauppalistassa).

import { FIREBASE, PAIKALLINEN } from './verkko.js';

const FB = 'https://www.gstatic.com/firebasejs/13.2.0/';
const IKA_MS = 3 * 24 * 60 * 60 * 1000;
const ERAN_KOKO = 100;   // säännöt sallivat enintään 100 merkintää hakua kohden
const POISTO_ERA = 8;    // säännöt: 2 existsAfter-tarkistusta per peli (raja 20 per writeBatch)

// Kuukausi UTC-aikaa, samoin kuin säännöissä: "12.2026".
export const kuluvaKuukausi = (aika = new Date()) => (aika.getUTCMonth() + 1) + '.' + aika.getUTCFullYear();

export async function kuukausisiivous() {
  if (PAIKALLINEN || !FIREBASE) return null;
  if (!navigator.onLine) throw new Error('Ei yhteyttä');
  const [appMod, fs] = await Promise.all([import(FB + 'firebase-app.js'), import(FB + 'firebase-firestore.js')]);
  const app = appMod.initializeApp(FIREBASE, 'siivous-' + crypto.getRandomValues(new Uint32Array(1))[0]);
  const db = fs.initializeFirestore(app, {});
  try {
    const tila = fs.doc(db, 'siivous', 'tila');
    const kuukausi = kuluvaKuukausi();
    const merkinta = await fs.getDocFromServer(tila);
    if (merkinta.exists() && merkinta.get('kuukausi') === kuukausi) return null;

    let poistettu = 0;
    for (;;) {
      const raja = fs.Timestamp.fromMillis(Date.now() - IKA_MS);
      const vanhat = await fs.getDocsFromServer(
        fs.query(fs.collection(db, 'vanhenemiset'), fs.where('muokattu', '<=', raja), fs.limit(ERAN_KOKO)));
      if (vanhat.empty) break;
      for (let i = 0; i < vanhat.docs.length; i += POISTO_ERA) {
        const era = fs.writeBatch(db);
        const osa = vanhat.docs.slice(i, i + POISTO_ERA);
        for (const m of osa) {
          era.delete(fs.doc(db, 'pelit', m.id));
          era.delete(m.ref);
        }
        await era.commit();
        poistettu += osa.length;
      }
      if (vanhat.size < ERAN_KOKO) break;
    }
    await fs.setDoc(tila, { kuukausi });
    return poistettu;
  } finally {
    await fs.terminate(db).catch(() => {});
    await appMod.deleteApp(app).catch(() => {});
  }
}
