// Verkko ensin, välimuisti varalla (sama malli kuin kauppalistassa): päivitykset tulevat puhelimeen
// itsestään. Pelaaminen vaatii yhteyden, mutta sovellus aukeaa ilman sitä.

// Kuvat haetaan välimuistista ensin. Kun kuvat vaihtuvat, nimeä välimuisti uudelleen: vanha poistetaan.
const VALIMUISTI = 'kannitonttu-kuvat64';
const TIEDOSTOT = [
  './', 'index.html', 'saannot.html', 'saannot.js', 'style.css', 'app.js', 'engine.js', 'tontut.js', 'verkko.js', 'siivous.js',
  'fonts/carlito-400.woff2', 'fonts/carlito-700.woff2', 'manifest.json', 'icon-192.png', 'icon-512.png',
];
const FIREBASE = 'https://www.gstatic.com/firebasejs/';
const FIREBASE_TIEDOSTOT = [FIREBASE + '13.2.0/firebase-app.js', FIREBASE + '13.2.0/firebase-firestore.js'];
const AIKARAJA_MS = 4000;

self.addEventListener('install', (e) => {
  self.skipWaiting();
  e.waitUntil(caches.open(VALIMUISTI).then((c) => c.addAll([...TIEDOSTOT, ...FIREBASE_TIEDOSTOT])));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((avaimet) => Promise.all(avaimet.filter((a) => a !== VALIMUISTI).map((a) => caches.delete(a))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  if (req.url.startsWith(FIREBASE)) return e.respondWith(valimuististaEnsin(req));
  if (new URL(req.url).origin !== location.origin) return;
  e.respondWith(verkostaEnsin(req));
});

// Firebasen kirjasto on versioitu, ja kuvat eivät muutu: välimuisti ensin.
async function valimuististaEnsin(req) {
  const cache = await caches.open(VALIMUISTI);
  const tallennettu = await cache.match(req);
  if (tallennettu) return tallennettu;
  const vastaus = await fetch(req);
  if (vastaus.ok) cache.put(req, vastaus.clone());
  return vastaus;
}

async function verkostaEnsin(req) {
  if (new URL(req.url).pathname.includes('/kuvat/')) return valimuististaEnsin(req);
  const cache = await caches.open(VALIMUISTI);
  const verkko = fetch(req.url, { cache: 'no-cache' }).then((vastaus) => {
    if (vastaus.ok) cache.put(req, vastaus.clone());
    return vastaus;
  });
  verkko.catch(() => {});
  try {
    return await Promise.race([verkko, new Promise((_, hylkaa) => setTimeout(hylkaa, AIKARAJA_MS))]);
  } catch {
    const tallennettu = (await cache.match(req, { ignoreSearch: true })) || (req.mode === 'navigate' && (await cache.match('./')));
    return tallennettu || verkko;
  }
}