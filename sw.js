// sw.js — le « service worker » : il garde une copie de l'app sur le téléphone
// pour qu'elle s'ouvre même sans réseau au magasin.
// Quand tu modifies un fichier, change le numéro de version ci-dessous (v1 → v2…).

const CACHE = "courses-v4";
const FICHIERS = [
  "./",
  "./index.html",
  "./app.js",
  "./firebase.js",
  "./manifest.json",
  "./icon-192.png",
  "./icon-512.png"
];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FICHIERS)));
  self.skipWaiting();
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys().then((noms) =>
      Promise.all(noms.filter((n) => n !== CACHE).map((n) => caches.delete(n)))
    )
  );
  self.clients.claim();
});

self.addEventListener("fetch", (e) => {
  const requete = e.request;
  if (requete.method !== "GET") return;
  const url = new URL(requete.url);

  // Les fichiers de Firebase (gstatic) ne changent jamais : on les garde en copie.
  if (url.hostname === "www.gstatic.com") {
    e.respondWith(
      caches.match(requete).then(
        (copie) =>
          copie ||
          fetch(requete).then((reponse) => {
            const clone = reponse.clone();
            caches.open(CACHE).then((c) => c.put(requete, clone));
            return reponse;
          })
      )
    );
    return;
  }

  // Nos propres fichiers : d'abord le réseau (pour avoir la dernière version),
  // la copie seulement si le réseau ne répond pas.
  if (url.origin === self.location.origin) {
    e.respondWith(
      // « no-cache » : on demande toujours à GitHub s'il y a une version plus récente
      fetch(requete.url, { cache: "no-cache" })
        .then((reponse) => {
          const clone = reponse.clone();
          caches.open(CACHE).then((c) => c.put(requete, clone));
          return reponse;
        })
        .catch(() =>
          caches.match(requete).then((copie) => copie || caches.match("./index.html"))
        )
    );
  }
  // Tout le reste (la base Firestore) passe normalement.
});
