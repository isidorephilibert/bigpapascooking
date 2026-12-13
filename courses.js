// courses.js — tout ce qui concerne la liste de courses.

import { db } from "./firebase.js";
import {
  collection,
  doc,
  addDoc,
  updateDoc,
  deleteDoc,
  onSnapshot,
  serverTimestamp,
  writeBatch
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

// Les rayons, dans l'ordre où on les croise au magasin (à adapter à ton magasin !)
export const RAYONS = [
  "Fruits et légumes",
  "Boulangerie",
  "Boucherie et poisson",
  "Frais (crèmerie, fromage)",
  "Épicerie salée",
  "Épicerie sucrée",
  "Surgelés",
  "Boissons",
  "Hygiène et maison",
  "Animaux",
  "Autre"
];

// Dans la base, tous les articles sont rangés dans la « collection » articles.
const articlesRef = collection(db, "articles");

const formArticle = document.getElementById("form-article");
const champNom = document.getElementById("article-nom");
const champQuantite = document.getElementById("article-quantite");
const choixRayon = document.getElementById("article-rayon");
const liste = document.getElementById("liste-courses");
const boutonVider = document.getElementById("bouton-vider");

let utilisateurActuel = null;
let arreterEcoute = null;
let articles = [];

// Remplit la liste déroulante des rayons (une seule fois)
function remplirRayons() {
  if (choixRayon.options.length > 0) return;
  for (const rayon of RAYONS) {
    const option = document.createElement("option");
    option.value = rayon;
    option.textContent = rayon;
    choixRayon.append(option);
  }
}

// Appelée après la connexion
export function demarrerCourses(utilisateur) {
  utilisateurActuel = utilisateur;
  remplirRayons();
  if (arreterEcoute) return; // on écoute déjà

  // onSnapshot = « préviens-moi à chaque changement ».
  // C'est ce qui fait apparaître sur ton téléphone ce que ta femme ajoute sur le sien.
  arreterEcoute = onSnapshot(
    articlesRef,
    (instantane) => {
      articles = instantane.docs.map((d) => ({ id: d.id, ...d.data() }));
      afficher();
    },
    (erreur) => {
      console.error(erreur);
      liste.textContent =
        "Impossible de lire la liste (" + erreur.code + "). Vérifie les règles Firestore.";
    }
  );
}

// Appelée à la déconnexion
export function arreterCourses() {
  if (arreterEcoute) {
    arreterEcoute();
    arreterEcoute = null;
  }
  articles = [];
  liste.replaceChildren();
  boutonVider.hidden = true;
}

// Ajouter un article
formArticle.addEventListener("submit", (evenement) => {
  evenement.preventDefault();
  const nom = champNom.value.trim();
  if (!nom) return;

  addDoc(articlesRef, {
    nom: nom,
    quantite: champQuantite.value.trim(),
    rayon: choixRayon.value,
    coche: false,
    source: "manuel", // plus tard : l'identifiant de la recette qui l'a ajouté
    ajoutePar: utilisateurActuel ? utilisateurActuel.email : "",
    creeLe: serverTimestamp()
  }).catch((erreur) => alert("Ajout impossible : " + erreur.code));

  // On vide les champs pour l'article suivant (le rayon reste choisi)
  champNom.value = "";
  champQuantite.value = "";
  champNom.focus();
});

// Cocher / décocher
function basculer(article) {
  updateDoc(doc(db, "articles", article.id), { coche: !article.coche });
}

// Supprimer un article
function supprimer(article) {
  deleteDoc(doc(db, "articles", article.id));
}

// Retirer d'un coup tous les articles cochés
boutonVider.addEventListener("click", async () => {
  const lot = writeBatch(db);
  for (const article of articles) {
    if (article.coche) lot.delete(doc(db, "articles", article.id));
  }
  await lot.commit();
});

// Dessine la liste à l'écran, rangée par rayon
function afficher() {
  liste.replaceChildren();

  if (articles.length === 0) {
    const vide = document.createElement("p");
    vide.className = "vide";
    vide.textContent = "La liste est vide. Ajoute un premier article !";
    liste.append(vide);
    boutonVider.hidden = true;
    return;
  }

  for (const rayon of RAYONS) {
    const duRayon = articles
      .filter((a) => (RAYONS.includes(a.rayon) ? a.rayon : "Autre") === rayon)
      .sort((a, b) => a.coche - b.coche || a.nom.localeCompare(b.nom, "fr"));
    if (duRayon.length === 0) continue;

    const titre = document.createElement("h2");
    titre.textContent = rayon;
    const ul = document.createElement("ul");

    for (const article of duRayon) {
      ul.append(creerLigne(article));
    }
    liste.append(titre, ul);
  }

  boutonVider.hidden = !articles.some((a) => a.coche);
}

// Fabrique une ligne de la liste
function creerLigne(article) {
  const li = document.createElement("li");
  li.className = "article" + (article.coche ? " coche" : "");

  const bouton = document.createElement("button");
  bouton.className = "article-principal";

  const caseACocher = document.createElement("span");
  caseACocher.className = "case";
  caseACocher.textContent = article.coche ? "✓" : "";

  const nom = document.createElement("span");
  nom.className = "nom";
  nom.textContent = article.nom;

  bouton.append(caseACocher, nom);

  if (article.quantite) {
    const quantite = document.createElement("span");
    quantite.className = "quantite";
    quantite.textContent = article.quantite;
    bouton.append(quantite);
  }
  bouton.addEventListener("click", () => basculer(article));

  const boutonSupprimer = document.createElement("button");
  boutonSupprimer.className = "supprimer";
  boutonSupprimer.textContent = "✕";
  boutonSupprimer.setAttribute("aria-label", "Supprimer " + article.nom);
  boutonSupprimer.addEventListener("click", () => supprimer(article));

  li.append(bouton, boutonSupprimer);
  return li;
}
