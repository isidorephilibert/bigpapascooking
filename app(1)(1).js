// app.js — le chef d'orchestre : connexion, déconnexion, onglets.

import { auth } from "./firebase.js";
import {
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signOut
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import { demarrerCourses, arreterCourses } from "./courses.js";

const ecranConnexion = document.getElementById("ecran-connexion");
const ecranApp = document.getElementById("ecran-app");
const formConnexion = document.getElementById("form-connexion");
const erreurConnexion = document.getElementById("erreur-connexion");

// 1. Firebase nous prévient à chaque changement : connecté ou pas ?
onAuthStateChanged(auth, (utilisateur) => {
  document.getElementById("chargement").hidden = true;
  if (utilisateur) {
    ecranConnexion.hidden = true;
    ecranApp.hidden = false;
    demarrerCourses(utilisateur);
  } else {
    arreterCourses();
    ecranApp.hidden = true;
    ecranConnexion.hidden = false;
  }
});

// 2. Le formulaire de connexion
formConnexion.addEventListener("submit", async (evenement) => {
  evenement.preventDefault(); // empêche la page de se recharger
  erreurConnexion.textContent = "";
  const email = document.getElementById("email").value.trim();
  const mdp = document.getElementById("mdp").value;
  try {
    await signInWithEmailAndPassword(auth, email, mdp);
  } catch (erreur) {
    console.error(erreur);
    erreurConnexion.textContent = "E-mail ou mot de passe incorrect.";
  }
});

// 3. Le bouton de déconnexion
document.getElementById("bouton-deconnexion").addEventListener("click", () => {
  signOut(auth);
});

// 4. Les onglets du bas : on affiche la page demandée, on cache les autres
const titrePage = document.getElementById("titre-page");
const boutonsOnglets = document.querySelectorAll(".onglets button");

boutonsOnglets.forEach((bouton) => {
  bouton.addEventListener("click", () => {
    boutonsOnglets.forEach((b) => b.classList.remove("actif"));
    bouton.classList.add("actif");

    const page = bouton.dataset.page;
    document.querySelectorAll(".page").forEach((section) => {
      section.hidden = section.id !== "page-" + page;
    });
    titrePage.textContent = bouton.querySelector("span:last-child").textContent;
  });
});

// 5. Le « service worker » : ce qui rend l'app installable et utilisable hors réseau
if ("serviceWorker" in navigator) {
  navigator.serviceWorker.register("sw.js");
}
