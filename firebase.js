// firebase.js — la connexion à Firebase.
// Tous les autres fichiers viennent chercher « auth » (les comptes) et « db » (la base) ici.

import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import { getAuth } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import {
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

// L'adresse de TON projet Firebase (ce n'est pas un mot de passe :
// la sécurité vient des règles Firestore).
const firebaseConfig = {
  apiKey: "AIzaSyBrWB7NU_3RlqBh0UwTd0An3a0fwW3rBP4",
  authDomain: "bigpapascooking-5f9ee.firebaseapp.com",
  projectId: "bigpapascooking-5f9ee",
  storageBucket: "bigpapascooking-5f9ee.firebasestorage.app",
  messagingSenderId: "841960735650",
  appId: "1:841960735650:web:71661ab0f4cba2ff4828fb"
};

export const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);

// La base garde une copie sur le téléphone : au magasin sans réseau,
// la liste reste lisible et les coches partent dès que le réseau revient.
export const db = initializeFirestore(app, {
  localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() })
});
