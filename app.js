// app.js — toute l'application, reliée à Firebase.
// Plan du fichier :
//   1. Réglages (rayons, unités, jours…)
//   2. Connexion / déconnexion
//   3. Écoute de la base en temps réel
//   4. Calculs (ingrédients du menu → liste de courses, calories)
//   5. Affichage des 4 onglets
//   6. Fenêtres du bas (recette, menu, catégories)
//   7. Ce qui se passe quand on touche un bouton

import { auth, db } from "./firebase.js";
import { onAuthStateChanged, signInWithEmailAndPassword, signOut }
  from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import { collection, doc, getDoc, setDoc, updateDoc, deleteDoc, onSnapshot, writeBatch }
  from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

/* ===================== 1. Réglages ===================== */
const RAYONS = ["Fruits et légumes", "Boulangerie", "Boucherie et poisson", "Frais (crèmerie, fromage)", "Épicerie salée", "Épicerie sucrée", "Surgelés", "Boissons", "Hygiène et maison", "Autre"];
const UNITES = ["g", "kg", "ml", "cl", "L", "pièce", "c. à s.", "c. à c.", "pincée", "sachet", "boîte"];
const JOURS = ["Lundi", "Mardi", "Mercredi", "Jeudi", "Vendredi", "Samedi", "Dimanche"];
const CATS = ["Soupes", "Pâtes et riz", "Viandes", "Poissons", "Plats végétariens", "Gratins et plats au four", "Salades", "Desserts", "Autre"];
const TITRES = { courses: "Courses", recettes: "Recettes", menu: "Menu de la semaine", calories: "Calories" };

const uid = () => Math.random().toString(36).slice(2, 10);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const fmt = (n) => (Math.round(n * 100) / 100).toLocaleString("fr-FR");
const $ = (id) => document.getElementById(id);

// Les données partagées (remplies par Firebase)
const S = { articles: [], recettes: [], menu: [], coches: {}, categories: [...CATS] };

// Les préférences propres à CE téléphone (onglet ouvert, filtre, repère calories)
const LOCAL = "courses-local";
let L = { tab: "courses", filtre: "Toutes", repere: "" };
try { L = { ...L, ...JSON.parse(localStorage.getItem(LOCAL)) }; } catch (e) {}
const saveLocal = () => { try { localStorage.setItem(LOCAL, JSON.stringify(L)); } catch (e) {} };

// Raccourcis vers la base
const ref = (collec, id) => doc(db, collec, id);
const reglagesRef = doc(db, "reglages", "foyer");
const sansId = ({ id, ...reste }) => reste;
// On n'affiche une image que si c'est bien une image (sécurité)
const image = (u) => (typeof u === "string" && u.startsWith("data:image/") ? u : "");

// Petit message en bas de l'écran si un enregistrement échoue
function signaler(erreur) {
  console.error(erreur);
  const t = $("toast");
  t.textContent = "Enregistrement impossible (" + (erreur.code || erreur.message) + ")";
  t.hidden = false;
  setTimeout(() => { t.hidden = true; }, 4000);
}

/* ===================== 2. Connexion ===================== */
let ecoutes = [];

onAuthStateChanged(auth, (utilisateur) => {
  if (utilisateur) {
    $("ecran-connexion").hidden = true;
    demarrer();
  } else {
    arreter();
    $("chargement").hidden = true;
    $("ecran-app").hidden = true;
    $("ecran-connexion").hidden = false;
  }
});

$("form-co").addEventListener("submit", async (ev) => {
  ev.preventDefault();
  $("co-err").textContent = "";
  try {
    await signInWithEmailAndPassword(auth, $("co-email").value.trim(), $("co-mdp").value);
  } catch (e) {
    console.error(e);
    $("co-err").textContent = "E-mail ou mot de passe incorrect.";
  }
});

/* ===================== 3. Écoute en temps réel ===================== */
// onSnapshot = « préviens-moi à chaque changement ». Quand ta femme coche un article,
// Firebase prévient ton téléphone, qui redessine l'écran.
function demarrer() {
  if (ecoutes.length) return;
  const recus = new Set();
  const recu = (quoi) => {
    recus.add(quoi);
    if (recus.size === 5) {               // tout est arrivé : on affiche l'app
      $("chargement").hidden = true;
      $("ecran-app").hidden = false;
    }
    if (recus.size === 5) majEcran();
  };
  const erreur = (e) => {
    console.error(e);
    montrerErreur("lecture de la base refusée (" + e.code + "). Vérifie les règles Firestore.");
  };
  const liste = (nom) => onSnapshot(collection(db, nom), (q) => {
    S[nom] = q.docs.map((d) => ({ id: d.id, ...d.data() }));
    recu(nom);
  }, erreur);

  ecoutes = [
    liste("articles"),
    liste("recettes"),
    liste("menu"),
    onSnapshot(collection(db, "coches"), (q) => {
      S.coches = Object.fromEntries(q.docs.map((d) => [d.data().cle, true]));
      recu("coches");
    }, erreur),
    onSnapshot(reglagesRef, (d) => {
      const c = d.exists() && Array.isArray(d.data().categories) ? d.data().categories : [...CATS];
      if (!c.includes("Autre")) c.push("Autre");
      S.categories = c;
      recu("reglages");
    }, erreur)
  ];
}

function arreter() {
  ecoutes.forEach((stop) => stop());
  ecoutes = [];
  fermer();
}

/* ===================== 4. Calculs ===================== */
// Convertit en unité de base pour pouvoir additionner (1 kg + 200 g = 1 200 g)
function base(q, u) {
  if (u === "kg") return [q * 1000, "g"];
  if (u === "cl") return [q * 10, "ml"];
  if (u === "L") return [q * 1000, "ml"];
  return [q, u];
}
// Affiche joliment (1 200 g → 1,2 kg ; 1,25 gousse → 2)
function joli(q, u) {
  if (!q) return "";
  if (["pièce", "boîte", "sachet"].includes(u)) q = Math.ceil(q - 1e-9);
  if (u === "g" && q >= 1000) return fmt(q / 1000) + " kg";
  if (u === "ml" && q >= 1000) return fmt(q / 1000) + " L";
  if (u === "ml" && q % 10 === 0) return fmt(q / 10) + " cl";
  return fmt(q) + (u === "pièce" ? "" : " " + u);
}
// Tous les ingrédients des recettes du menu, additionnés
function duMenu() {
  const m = new Map();
  for (const e of S.menu) {
    const r = S.recettes.find((x) => x.id === e.rid);
    if (!r) continue;
    const f = e.pers / (r.portions || 1); // recette pour 4, faite pour 2 → moitié
    for (const i of r.ingr || []) {
      const nom = (i.nom || "").trim();
      if (!nom) continue;
      const [q, u] = base((+i.q || 0) * f, i.u);
      const k = nom.toLowerCase() + "|" + u;
      if (!m.has(k)) m.set(k, { cle: k, nom, q: 0, u, rayon: i.rayon, src: new Set() });
      const o = m.get(k);
      o.q += q;
      o.src.add(r.nom);
    }
  }
  return [...m.values()].map((o) => ({ id: "r:" + o.cle, nom: o.nom, qte: joli(o.q, o.u), rayon: o.rayon, src: [...o.src].join(", "), coche: !!S.coches[o.cle], auto: true }));
}
const kcalJour = (j) => S.menu.filter((e) => e.j === j).reduce((t, e) => {
  const r = S.recettes.find((x) => x.id === e.rid);
  return t + ((r && +r.kcal) || 0);
}, 0);

/* ===================== 5. Affichage ===================== */
function rCourses() {
  const tous = [...S.articles.map((a) => ({ ...a, auto: false })), ...duMenu()];
  const nb = tous.filter((a) => !a.coche).length;
  $("sous").textContent = nb + " article" + (nb > 1 ? "s" : "") + " à prendre";
  if (!tous.length) {
    $("liste").innerHTML = '<p class="vide">La liste est vide. Ajoute un premier article !</p>';
    $("b-vider").hidden = true;
    return;
  }
  $("liste").innerHTML = RAYONS.map((ray) => {
    const its = tous.filter((a) => (RAYONS.includes(a.rayon) ? a.rayon : "Autre") === ray)
      .sort((a, b) => a.coche - b.coche || a.nom.localeCompare(b.nom, "fr"));
    if (!its.length) return "";
    return `<h2 class="ray">${esc(ray)}</h2><ul class="lst">${its.map((a) => `<li class="art${a.coche ? " ok" : ""}${a.auto ? " auto" : ""}"><button class="chk" data-act="coche" data-id="${esc(a.id)}"><span class="case"></span><span class="nom">${esc(a.nom)}${a.auto ? `<small>pour ${esc(a.src)}</small>` : ""}</span><span class="q">${esc(a.qte)}</span></button>${a.auto ? "" : `<button class="del" data-act="suppr" data-id="${esc(a.id)}" aria-label="Supprimer ${esc(a.nom)}">✕</button>`}</li>`).join("")}</ul>`;
  }).join("");
  $("b-vider").hidden = !S.articles.some((a) => a.coche);
}

const carte = (r, act) => `<button class="rec${image(r.mini) ? " ph" : ""}" data-act="${act}" data-id="${esc(r.id)}">${image(r.mini) ? `<img src="${esc(r.mini)}" alt="">` : ""}<div><b>${esc(r.nom)}</b><span>${esc(r.portions)} portions${r.kcal ? ` · <span class="kc" style="display:inline">${fmt(r.kcal)} kcal</span> par portion` : ""}</span><span>${esc((r.ingr || []).map((i) => i.nom).filter(Boolean).join(", "))}</span></div></button>`;
const catDe = (r) => (S.categories.includes(r.categorie) ? r.categorie : "Autre");
function parCategorie(liste, act) {
  return S.categories.map((c) => {
    const rs = liste.filter((r) => catDe(r) === c).sort((a, b) => a.nom.localeCompare(b.nom, "fr"));
    return rs.length ? `<h2 class="cat">${esc(c)}</h2>` + rs.map((r) => carte(r, act)).join("") : "";
  }).join("");
}
function rRecettes() {
  $("sous").textContent = S.recettes.length + " recette" + (S.recettes.length > 1 ? "s" : "");
  const cats = S.categories.filter((c) => S.recettes.some((r) => catDe(r) === c));
  if (L.filtre !== "Toutes" && !cats.includes(L.filtre)) L.filtre = "Toutes";
  $("chips").innerHTML = ["Toutes", ...cats].map((c) => `<button class="chip${c === L.filtre ? " on" : ""}" data-act="filtre" data-id="${esc(c)}">${esc(c)}${c === "Toutes" ? "" : " · " + S.recettes.filter((r) => catDe(r) === c).length}</button>`).join("")
    + `<button class="chip gerer" data-act="cats">Gérer les catégories</button>`;
  if (!S.recettes.length) {
    $("recs").innerHTML = '<p class="vide">Aucune recette pour l\'instant.</p><button class="btn2" data-act="exemples">Ajouter 4 recettes d\'exemple</button>';
    return;
  }
  $("recs").innerHTML = L.filtre === "Toutes"
    ? parCategorie(S.recettes, "rec-voir")
    : S.recettes.filter((r) => catDe(r) === L.filtre).sort((a, b) => a.nom.localeCompare(b.nom, "fr")).map((r) => carte(r, "rec-voir")).join("");
}

function rMenu() {
  $("sous").textContent = S.menu.length + " repas prévu" + (S.menu.length > 1 ? "s" : "");
  $("jours").innerHTML = JOURS.map((nom, j) => {
    const k = kcalJour(j);
    return `<div class="jour"><h3>${nom}${k ? `<small class="kc">${fmt(k)} kcal</small>` : ""}</h3><div class="slots">${["midi", "soir"].map((m) => {
      const e = S.menu.find((x) => x.j === j && x.r === m);
      const r = e && S.recettes.find((x) => x.id === e.rid);
      return r
        ? `<div class="slot pl"><div><span class="mo">${m === "midi" ? "Midi" : "Soir"}</span><span class="pt">${esc(r.nom)}</span><span class="pp">${e.pers} pers.</span></div><button class="x" data-act="menu-suppr" data-id="${esc(e.id)}" aria-label="Retirer">✕</button></div>`
        : `<button class="slot vd" data-act="menu-choisir" data-j="${j}" data-m="${m}">+ ${m === "midi" ? "Midi" : "Soir"}</button>`;
    }).join("")}</div></div>`;
  }).join("");
}

function rCalories() {
  const v = JOURS.map((_, j) => kcalJour(j));
  const pleins = v.filter((x) => x > 0);
  const rep = +L.repere || 0;
  const max = Math.max(rep, ...v, 1);
  $("sous").textContent = "Estimation pour la semaine";
  $("moy").textContent = pleins.length ? fmt(Math.round(pleins.reduce((a, b) => a + b, 0) / pleins.length)) + " kcal" : "—";
  $("moy-t").textContent = pleins.length ? "en moyenne par jour, sur les " + pleins.length + " jours qui ont des repas prévus." : "Ajoute des repas au menu pour voir l'estimation.";
  $("repere").value = L.repere || "";
  const sans = S.menu.filter((e) => { const r = S.recettes.find((x) => x.id === e.rid); return r && !+r.kcal; }).length;
  $("cals").innerHTML = JOURS.map((nom, j) => `<div class="cal"><span>${nom}</span><div class="bar"><i class="${rep && v[j] > rep ? "haut" : ""}" style="width:${v[j] / max * 100}%"></i></div><b>${v[j] ? fmt(v[j]) : "—"}</b></div>`).join("")
    + (sans ? `<p class="note">${sans} repas sans estimation de calories : complète la recette pour les compter.</p>` : "");
}

const RENDUS = { courses: rCourses, recettes: rRecettes, menu: rMenu, calories: rCalories };
function rendre() {
  for (const t in RENDUS) $("p-" + t).hidden = t !== L.tab;
  document.querySelectorAll("nav button").forEach((b) => b.classList.toggle("on", b.dataset.tab === L.tab));
  $("titre").textContent = TITRES[L.tab];
  RENDUS[L.tab]();
}
// Appelée à chaque changement venu de la base
function majEcran() {
  rendre();
  if (rafraichir) {
    const focus = document.activeElement && document.activeElement.id;
    rafraichir();
    if (focus && $(focus)) $(focus).focus();
  }
}

/* ===================== 6. Fenêtres du bas ===================== */
let rafraichir = null; // fenêtre à redessiner quand la base change (catégories, choix du menu)
const ouvrir = (html, redessiner = null) => { rafraichir = redessiner; $("feuille").innerHTML = html; $("voile").hidden = false; };
const fermer = () => { rafraichir = null; $("voile").hidden = true; $("feuille").innerHTML = ""; };
const opts = (liste, sel) => liste.map((x) => `<option${x === sel ? " selected" : ""}>${esc(x)}</option>`).join("");
const ligneIng = (i) => `<div class="ing"><input class="n" placeholder="Ingrédient" value="${esc(i.nom)}"><input type="number" inputmode="decimal" step="any" placeholder="Qté" value="${esc(i.q)}"><select>${opts(UNITES, i.u)}</select><select class="r">${opts(RAYONS, i.rayon)}</select><button type="button" data-act="ing-suppr" aria-label="Retirer l'ingrédient">✕</button></div>`;

// Fiche de lecture d'une recette
function voir(id, grandeLocale = null) {
  const r = S.recettes.find((x) => x.id === id);
  if (!r) return;
  const mini = image(r.mini);
  const etapes = (r.prep || "").split("\n").map((l) => l.replace(/^\s*(\d+[.)]|[-•])\s*/, "").trim()).filter(Boolean);
  const ingr = r.ingr || [];
  ouvrir(`<div class="fiche">
  ${mini || grandeLocale ? `<img class="photo" id="f-photo" src="${esc(grandeLocale || mini)}" alt="Photo de ${esc(r.nom)}">` : ""}
  <div class="actions-photo">
    <label class="btn2">${mini ? "Changer la photo" : "Ajouter une photo"}<input type="file" accept="image/*" id="f-fichier" data-id="${esc(r.id)}"></label>
    ${mini ? `<button class="btn2 danger" data-act="photo-suppr" data-id="${esc(r.id)}">Retirer</button>` : ""}
  </div>
  <h2>${esc(r.nom)}</h2>
  <p class="meta">${esc(catDe(r))} · ${esc(r.portions)} portions${r.kcal ? ` · <span class="kc">${fmt(r.kcal)} kcal</span> par portion` : ""}</p>
  <h3>Ingrédients</h3>
  ${ingr.length ? `<ul>${ingr.map((i) => `<li>${esc(i.nom)}<span>${esc(joli(...base(+i.q || 0, i.u)))}</span></li>`).join("")}</ul>` : '<p class="note">Aucun ingrédient.</p>'}
  <h3>Préparation</h3>
  ${etapes.length ? `<ol>${etapes.map((e) => `<li><span style="color:inherit;white-space:normal">${esc(e)}</span></li>`).join("")}</ol>` : '<p class="note">Pas encore d\'instructions : touche Modifier pour les ajouter.</p>'}
  <button class="btn" data-act="rec-modif" data-id="${esc(r.id)}" style="margin-top:20px">Modifier</button>
  <button class="btn2" data-act="fermer" style="margin-top:10px;border:0">Fermer</button></div>`);
  // La grande photo est rangée à part : on ne la télécharge qu'à l'ouverture de la fiche
  if (mini && !grandeLocale) {
    getDoc(ref("photos", id)).then((d) => {
      const grande = d.exists() && image(d.data().img);
      if (grande && $("f-photo")) $("f-photo").src = grande;
    }).catch(console.error);
  }
}

/* ---------- Photos ---------- */
// Réduit une photo : côté le plus long = taille, en JPEG (carre = miniature recadrée)
function reduire(fichier, taille, qualite, carre = false) {
  return new Promise((ok, ko) => {
    const img = new Image();
    const url = URL.createObjectURL(fichier);
    img.onload = () => {
      URL.revokeObjectURL(url);
      const w = img.naturalWidth, h = img.naturalHeight;
      const c = document.createElement("canvas");
      if (carre) {
        const cote = Math.min(w, h);
        c.width = c.height = taille;
        c.getContext("2d").drawImage(img, (w - cote) / 2, (h - cote) / 2, cote, cote, 0, 0, taille, taille);
      } else {
        const k = Math.min(1, taille / Math.max(w, h));
        c.width = Math.round(w * k);
        c.height = Math.round(h * k);
        c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
      }
      let q = qualite, data = c.toDataURL("image/jpeg", q);
      while (data.length > 900000 && q > 0.3) { q -= 0.1; data = c.toDataURL("image/jpeg", q); } // reste sous la limite de 1 Mo
      ok(data);
    };
    img.onerror = () => { URL.revokeObjectURL(url); ko(new Error("image illisible")); };
    img.src = url;
  });
}
async function ajouterPhoto(id, fichier) {
  const label = document.querySelector(".actions-photo label");
  if (label) label.firstChild.textContent = "Envoi…";
  try {
    const [grande, mini] = await Promise.all([reduire(fichier, 1000, 0.75), reduire(fichier, 240, 0.7, true)]);
    const lot = writeBatch(db);
    lot.set(ref("photos", id), { img: grande });
    lot.update(ref("recettes", id), { mini });
    lot.commit().catch(signaler);
    // on réaffiche la fiche avec la nouvelle photo (la base mettra la miniature à jour)
    setTimeout(() => voir(id, grande), 50);
  } catch (e) {
    signaler(e);
    if (label) label.firstChild.textContent = "Ajouter une photo";
  }
}

// Formulaire de création / modification
let edition = null;
function editer(id) {
  const r = S.recettes.find((x) => x.id === id) || { id: null, nom: "", categorie: L.filtre !== "Toutes" ? L.filtre : "Autre", portions: 4, kcal: "", prep: "", ingr: [{ q: "", u: "g", nom: "", rayon: RAYONS[0] }] };
  edition = r.id;
  ouvrir(`<h2>${r.id ? "Modifier la recette" : "Nouvelle recette"}</h2>
  <label class="champ">Nom<input id="e-nom" value="${esc(r.nom)}"></label>
  <label class="champ">Catégorie<select id="e-cat">${opts(S.categories, catDe(r))}<option value="__new">+ Nouvelle catégorie…</option></select></label>
  <label class="champ" id="e-newcat-l" hidden>Nom de la nouvelle catégorie<input id="e-newcat" placeholder="ex. : Tartes salées"></label>
  <div class="row2"><label class="champ">Portions<input id="e-por" type="number" inputmode="numeric" min="1" value="${esc(r.portions)}"></label><label class="champ">kcal par portion<input id="e-kc" type="number" inputmode="numeric" placeholder="facultatif" value="${esc(r.kcal)}"></label></div>
  <p class="champ" style="margin-bottom:6px">Ingrédients</p><div id="e-ing">${(r.ingr || []).map(ligneIng).join("")}</div>
  <button class="btn2" data-act="ing-plus" style="margin-bottom:16px">+ Ingrédient</button>
  <label class="champ">Préparation<textarea id="e-prep" placeholder="Une étape par ligne.&#10;Ex. : Préchauffer le four à 180 °C.">${esc(r.prep || "")}</textarea></label>
  <p class="note" style="margin-top:-6px">Va à la ligne entre chaque étape : elles seront numérotées automatiquement.</p>
  <button class="btn" data-act="rec-save">Enregistrer</button>
  ${r.id ? '<button class="btn2 danger" data-act="rec-suppr" style="margin-top:10px">Supprimer la recette</button>' : ""}
  <button class="btn2" data-act="fermer" style="margin-top:10px;border:0">Annuler</button>`);
}
function enregistrer() {
  const nom = $("e-nom").value.trim();
  if (!nom) { $("e-nom").focus(); return; }
  let cat = $("e-cat").value;
  const lot = writeBatch(db);
  if (cat === "__new") {
    cat = $("e-newcat").value.trim();
    if (!cat) { $("e-newcat").focus(); return; }
    if (!S.categories.includes(cat)) {
      const c = [...S.categories];
      c.splice(c.length - 1, 0, cat);
      lot.set(reglagesRef, { categories: c }, { merge: true });
    }
  }
  const ingr = [...document.querySelectorAll("#e-ing .ing")].map((d) => {
    const [n, q] = d.querySelectorAll("input");
    const [u, ry] = d.querySelectorAll("select");
    return { nom: n.value.trim(), q: q.value === "" ? "" : +q.value, u: u.value, rayon: ry.value };
  }).filter((i) => i.nom);
  const r = { nom, categorie: cat, prep: $("e-prep").value.trim(), portions: Math.max(1, +$("e-por").value || 1), kcal: $("e-kc").value === "" ? "" : +$("e-kc").value, ingr };
  const ancienne = S.recettes.find((x) => x.id === edition);
  if (ancienne && ancienne.mini) r.mini = ancienne.mini; // garder la miniature
  lot.set(ref("recettes", edition || uid()), r);
  lot.commit().catch(signaler);
  fermer();
}

// Choix d'une recette pour un repas du menu
let choix = null;
function choisir(j, m) {
  choix = { j, m, pers: choix ? choix.pers : 2 };
  const dessiner = () => ouvrir(`<h2>${JOURS[choix.j]} ${choix.m}</h2>
    <div class="pers"><button data-act="pers-moins" aria-label="Moins">−</button><span>Pour ${choix.pers} personne${choix.pers > 1 ? "s" : ""}</span><button data-act="pers-plus" aria-label="Plus">+</button></div>
    ${S.recettes.length ? parCategorie(S.recettes, "menu-ajout") : '<p class="vide">Crée d\'abord une recette dans l\'onglet Recettes.</p>'}
    <button class="btn2" data-act="fermer" style="border:0">Annuler</button>`, dessiner);
  choix.dessiner = dessiner;
  dessiner();
}

// Gestion des catégories
function gererCats(msg) {
  const n = (c) => S.recettes.filter((r) => catDe(r) === c).length;
  ouvrir(`<h2>Catégories</h2>
  <p class="note">Renomme une catégorie en touchant son nom. Les recettes d'une catégorie supprimée passent dans « Autre ».</p>
  ${S.categories.map((c, i) => `<div class="catl"><input value="${esc(c)}" data-cat="${i}" aria-label="Nom de la catégorie"${c === "Autre" ? " readonly" : ""}><button data-act="cat-haut" data-id="${i}" aria-label="Monter"${i === 0 ? " disabled" : ""}>↑</button><button data-act="cat-bas" data-id="${i}" aria-label="Descendre"${i === S.categories.length - 1 ? " disabled" : ""}>↓</button>${c === "Autre" ? "<span></span>" : `<button class="sup" data-act="cat-suppr" data-id="${i}" aria-label="Supprimer ${esc(c)}">✕</button>`}<small>${n(c)} recette${n(c) > 1 ? "s" : ""}${c === "Autre" ? " · catégorie de secours, toujours présente" : ""}</small></div>`).join("")}
  <div class="ajcat"><input id="c-new" placeholder="Nouvelle catégorie" autocomplete="off"><button class="btn" data-act="cat-ajout" style="width:auto">Ajouter</button></div>
  ${msg ? `<p class="note" style="color:var(--rouge)">${esc(msg)}</p>` : ""}
  <button class="btn2" data-act="fermer">Terminé</button>`, () => gererCats());
}
// Enregistre une nouvelle liste de catégories (+ recettes à déplacer)
function sauverCats(categories, deplacer = null) {
  const lot = writeBatch(db);
  lot.set(reglagesRef, { categories }, { merge: true });
  if (deplacer) {
    for (const r of S.recettes) {
      if (r.categorie === deplacer.de) lot.update(ref("recettes", r.id), { categorie: deplacer.vers });
    }
  }
  lot.commit().catch(signaler);
}
function renommer(i, nv) {
  const ancien = S.categories[i];
  nv = nv.trim();
  if (!nv || nv === ancien) { gererCats(); return; }
  if (S.categories.includes(nv)) { gererCats("« " + nv + " » existe déjà."); return; }
  const c = [...S.categories];
  c[i] = nv;
  if (L.filtre === ancien) { L.filtre = nv; saveLocal(); }
  sauverCats(c, { de: ancien, vers: nv });
}

function confirmer(b, action, label) {
  if (b.dataset.arme) { action(); return; }
  const t = b.textContent;
  b.dataset.arme = "1";
  b.textContent = label || "Appuie encore pour confirmer";
  setTimeout(() => { b.textContent = t; delete b.dataset.arme; }, 3000);
}

// Recettes d'exemple (seulement si le carnet est vide)
function ajouterExemples() {
  const ing = (q, u, nom, rayon) => ({ q, u, nom, rayon });
  const ex = [
    { nom: "Gratin dauphinois", categorie: "Gratins et plats au four", portions: 4, kcal: 450, ingr: [ing(1, "kg", "pommes de terre", "Fruits et légumes"), ing(50, "cl", "crème liquide", "Frais (crèmerie, fromage)"), ing(1, "pièce", "gousse d'ail", "Fruits et légumes"), ing(50, "g", "gruyère râpé", "Frais (crèmerie, fromage)")], prep: "Préchauffer le four à 180 °C.\nÉplucher les pommes de terre et les couper en fines rondelles.\nFrotter le plat avec la gousse d'ail coupée en deux.\nDisposer les rondelles en couches, saler et poivrer.\nVerser la crème, parsemer de gruyère.\nEnfourner 1 h 15, jusqu'à ce que le dessus soit doré." },
    { nom: "Pâtes au pesto et tomates cerises", categorie: "Pâtes et riz", portions: 2, kcal: 620, ingr: [ing(250, "g", "pâtes", "Épicerie salée"), ing(1, "boîte", "pesto", "Épicerie salée"), ing(250, "g", "tomates cerises", "Fruits et légumes"), ing(30, "g", "parmesan", "Frais (crèmerie, fromage)")], prep: "" },
    { nom: "Soupe de légumes", categorie: "Soupes", portions: 4, kcal: 180, ingr: [ing(500, "g", "carottes", "Fruits et légumes"), ing(2, "pièce", "poireaux", "Fruits et légumes"), ing(500, "g", "pommes de terre", "Fruits et légumes"), ing(1, "pièce", "bouillon cube", "Épicerie salée")], prep: "Éplucher et couper tous les légumes en morceaux.\nLes mettre dans une grande casserole avec le bouillon cube et 1,5 L d'eau.\nLaisser cuire 30 minutes à feu moyen.\nMixer, rectifier l'assaisonnement." },
    { nom: "Poulet rôti et haricots verts", categorie: "Viandes", portions: 4, kcal: 520, ingr: [ing(1, "pièce", "poulet fermier", "Boucherie et poisson"), ing(600, "g", "haricots verts", "Surgelés"), ing(30, "g", "beurre", "Frais (crèmerie, fromage)")], prep: "" }
  ];
  const lot = writeBatch(db);
  for (const r of ex) lot.set(ref("recettes", uid()), r);
  lot.commit().catch(signaler);
}

/* ===================== 7. Les boutons ===================== */
document.addEventListener("click", (ev) => {
  const tab = ev.target.closest("[data-tab]");
  if (tab) { L.tab = tab.dataset.tab; saveLocal(); rendre(); window.scrollTo(0, 0); return; }
  if (ev.target === $("voile")) { fermer(); return; }
  const b = ev.target.closest("[data-act]");
  if (!b) return;
  const id = b.dataset.id;
  const act = b.dataset.act;

  // --- Courses ---
  if (act === "coche") {
    if (id.startsWith("r:")) {                       // article venu du menu
      const k = id.slice(2);
      const r = ref("coches", encodeURIComponent(k));
      (S.coches[k] ? deleteDoc(r) : setDoc(r, { cle: k })).catch(signaler);
    } else {                                         // article ajouté à la main
      const a = S.articles.find((x) => x.id === id);
      if (a) updateDoc(ref("articles", id), { coche: !a.coche }).catch(signaler);
    }
  } else if (act === "suppr") {
    deleteDoc(ref("articles", id)).catch(signaler);
  } else if (act === "vider") {
    const lot = writeBatch(db);
    S.articles.filter((a) => a.coche).forEach((a) => lot.delete(ref("articles", a.id)));
    lot.commit().catch(signaler);

  // --- Recettes ---
  } else if (act === "filtre") { L.filtre = id; saveLocal(); rendre(); }
  else if (act === "exemples") ajouterExemples();
  else if (act === "rec-new") editer(null);
  else if (act === "rec-voir") voir(id);
  else if (act === "rec-modif") editer(id);
  else if (act === "ing-plus") {
    $("e-ing").insertAdjacentHTML("beforeend", ligneIng({ q: "", u: "g", nom: "", rayon: RAYONS[0] }));
    $("e-ing").lastElementChild.querySelector("input").focus();
  } else if (act === "ing-suppr") b.closest(".ing").remove();
  else if (act === "rec-save") enregistrer();
  else if (act === "rec-suppr") confirmer(b, () => {
    const lot = writeBatch(db);
    lot.delete(ref("recettes", edition));
    lot.delete(ref("photos", edition));
    S.menu.filter((e) => e.rid === edition).forEach((e) => lot.delete(ref("menu", e.id)));
    lot.commit().catch(signaler);
    fermer();
  });
  else if (act === "fermer") fermer();
  else if (act === "photo-suppr") confirmer(b, () => {
    const lot = writeBatch(db);
    lot.delete(ref("photos", id));
    lot.update(ref("recettes", id), { mini: "" });
    lot.commit().catch(signaler);
    fermer();
  }, "Sûr ?");

  // --- Catégories ---
  else if (act === "cats") gererCats();
  else if (act === "cat-haut" || act === "cat-bas") {
    const i = +id, j = act === "cat-haut" ? i - 1 : i + 1;
    if (j < 0 || j >= S.categories.length) return;
    const c = [...S.categories];
    [c[i], c[j]] = [c[j], c[i]];
    sauverCats(c);
  } else if (act === "cat-suppr") confirmer(b, () => {
    const c = [...S.categories];
    const [supprimee] = c.splice(+id, 1);
    if (L.filtre === supprimee) { L.filtre = "Toutes"; saveLocal(); }
    sauverCats(c, { de: supprimee, vers: "Autre" });
  }, "Sûr ?");
  else if (act === "cat-ajout") {
    const nv = $("c-new").value.trim();
    if (!nv) { $("c-new").focus(); return; }
    if (S.categories.includes(nv)) { gererCats("« " + nv + " » existe déjà."); return; }
    const c = [...S.categories];
    c.splice(c.length - 1, 0, nv);
    sauverCats(c);
  }

  // --- Menu ---
  else if (act === "menu-choisir") choisir(+b.dataset.j, b.dataset.m);
  else if (act === "pers-moins") { choix.pers = Math.max(1, choix.pers - 1); choix.dessiner(); }
  else if (act === "pers-plus") { choix.pers = Math.min(20, choix.pers + 1); choix.dessiner(); }
  else if (act === "menu-ajout") {
    const lot = writeBatch(db);
    S.menu.filter((e) => e.j === choix.j && e.r === choix.m).forEach((e) => lot.delete(ref("menu", e.id)));
    lot.set(ref("menu", uid()), { j: choix.j, r: choix.m, rid: id, pers: choix.pers });
    lot.commit().catch(signaler);
    fermer();
  } else if (act === "menu-suppr") deleteDoc(ref("menu", id)).catch(signaler);
  else if (act === "menu-vider") confirmer(b, () => {
    const lot = writeBatch(db);
    S.menu.forEach((e) => lot.delete(ref("menu", e.id)));
    Object.keys(S.coches).forEach((k) => lot.delete(ref("coches", encodeURIComponent(k))));
    lot.commit().catch(signaler);
  });

  // --- Compte ---
  else if (act === "deco") confirmer(b, () => signOut(auth), "Sûr ?");
});

// Ajout d'un article à la main
$("a-ray").innerHTML = opts(RAYONS, RAYONS[0]);
$("f-art").addEventListener("submit", (ev) => {
  ev.preventDefault();
  const nom = $("a-nom").value.trim();
  if (!nom) { $("a-nom").focus(); return; }
  setDoc(ref("articles", uid()), { nom, qte: $("a-q").value.trim(), rayon: $("a-ray").value, coche: false }).catch(signaler);
  $("a-nom").value = "";
  $("a-q").value = "";
  $("a-nom").focus();
});

// Champs qui changent (renommer une catégorie, nouvelle catégorie, repère calories)
document.addEventListener("change", (ev) => {
  const t = ev.target;
  if (t.dataset.cat !== undefined && !t.readOnly) { renommer(+t.dataset.cat, t.value); return; }
  if (t.id === "e-cat") {
    $("e-newcat-l").hidden = t.value !== "__new";
    if (t.value === "__new") $("e-newcat").focus();
  }
  if (t.id === "f-fichier" && t.files && t.files[0]) { ajouterPhoto(t.dataset.id, t.files[0]); return; }
  if (t.id === "repere") { L.repere = t.value; saveLocal(); rendre(); }
});
document.addEventListener("keydown", (ev) => {
  if (ev.key === "Enter" && ev.target.id === "c-new") {
    ev.preventDefault();
    document.querySelector("[data-act=cat-ajout]").click();
  }
});

// Tirer vers le bas pour actualiser : l'iPhone ne le fait pas dans une app installée,
// alors on le programme nous-mêmes (seulement quand l'app est ouverte depuis l'écran d'accueil).
const installee = window.matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
if (installee) {
  const ind = document.createElement("div");
  ind.style.cssText = "position:fixed;left:50%;top:0;z-index:30;transform:translate(-50%,-70px);padding:12px 20px;border-radius:0 0 16px 16px;background:#1f5a40;color:#fff;font-weight:800;font-size:15px;transition:transform .15s";
  document.body.append(ind);
  const cacher = () => { ind.style.transition = "transform .15s"; ind.style.transform = "translate(-50%,-70px)"; };
  let depart = null, distance = 0;
  addEventListener("touchstart", (e) => {
    // on ne démarre que si on est tout en haut de la page et qu'aucune fenêtre n'est ouverte
    depart = window.scrollY <= 0 && $("voile").hidden ? e.touches[0].clientY : null;
    distance = 0;
  }, { passive: true });
  addEventListener("touchmove", (e) => {
    if (depart === null) return;
    distance = e.touches[0].clientY - depart;
    if (distance <= 0) { cacher(); return; }
    ind.style.transition = "none";
    ind.style.transform = `translate(-50%,${Math.min(distance / 2, 70) - 70}px)`;
    ind.textContent = distance > 140 ? "Relâche pour actualiser" : "Tire pour actualiser";
  }, { passive: true });
  addEventListener("touchend", () => {
    if (depart === null) return;
    if (distance > 140) {
      ind.style.transition = "transform .15s";
      ind.style.transform = "translate(-50%,0)";
      ind.textContent = "Actualisation…";
      location.reload();
    } else cacher();
    depart = null;
  });
}

// Rend l'app installable et utilisable sans réseau
if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js");
