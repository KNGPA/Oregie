(() => {
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
// Petit constructeur d'éléments : h("button.classe", {onclick}, "texte")
function h(sel, props, ...enfants) {
  if (props instanceof Node || typeof props !== "object" || props === null) { enfants.unshift(props); props = {}; }
  const [tag, ...cls] = sel.split(".");
  const el = document.createElement(tag || "div");
  el.className = cls.join(" ");
  for (const [k, v] of Object.entries(props)) {
    if (k.startsWith("on") || k in el) el[k] = v; else el.setAttribute(k, v);
  }
  el.append(...enfants.flat().filter((x) => x !== null && x !== undefined && x !== false));
  return el;
}
const ICONES = {
  oeil: "M2 12s3.6-6.5 10-6.5S22 12 22 12s-3.6 6.5-10 6.5S2 12 2 12zM12 9a3 3 0 100 6 3 3 0 000-6z",
  cache: "M3 3l18 18M6.5 7C3.600 8.900 2 12 2 12s3.600 6.500 10 6.500c1.800 0 3.400-.5 4.700-1.200M10 5.700c.6-.1 1.300-.2 2-.2 6.400 0 10 6.500 10 6.500s-.9 1.700-2.700 3.300",
  haut: "M6 15l6-6 6 6", bas: "M6 9l6 6 6-6", plus: "M12 5v14M5 12h14", retour: "M15 5l-7 7 7 7",
  muet: "M4 9.500v5h3.500L12 18.500v-13L7.500 9.500zM16 9.500l5 5M21 9.500l-5 5", son: "M4 9.500v5h3.500L12 18.500v-13L7.500 9.500zM15.500 9a4 4 0 010 6M18 6.500a8 8 0 010 11",
  points: "M12 5.500v.01M12 12v.01M12 18.500v.01", verrou: "M6 11h12v9H6zM8.500 11V8a3.500 3.500 0 017 0v3", ouvert: "M6 11h12v9H6zM8.500 11V8a3.500 3.500 0 016.700-1.400",
};
const ico = (n) => {
  const s = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  s.setAttribute("viewBox", "0 0 24 24"); s.setAttribute("aria-hidden", "true");
  s.innerHTML = `<path d="${ICONES[n]}"/>`;
  return s;
};

// ---------- état ----------
let M = null; // machine liée
const vide = () => ({ scenes: [], prog: "", prev: "", studio: false, items: [], inputs: [], transitions: [], tr: null, duree: 300, vw: 1920, vh: 1080, sel: null,
  live: null, rec: null, cam: false, tampon: null, collections: [], collection: "", profils: [], profil: "", kinds: [], stats: null, memo: {} });
let S = vide();
let pret = false, onglet = Memo.get("onglet", "scenes"), moniteur = "prev";
const machines = () => Memo.get("machines", []);
const sauver = (l) => Memo.set("machines", l);
const scene = () => (S.studio ? S.prev : S.prog); // scène en cours de modification
const large = matchMedia("(min-width: 900px) and (min-height: 560px)");

function bulle(txt, mal) {
  const b = h("div.bulle" + (mal ? ".mal" : ""), txt);
  $("#bulles").append(b);
  setTimeout(() => b.remove(), mal ? 5000 : 2500);
}
const FR = { 600: "Introuvable dans OBS : la liste vient peut-être de changer.", 601: "Ce nom est déjà utilisé dans OBS.", 207: "OBS est occupé, réessaie dans un instant." };
const dire = (e) => bulle(FR[e.code] || e.message, true);
const q = (n, d) => M.q(n, d);
// Montre le résultat tout de suite ; si OBS refuse, on relit la vérité.
async function vite(montrer, n, d) { montrer(); presser(); if (!(await fais(n, d)) && pret) { try { poserScenes(await q("GetSceneList")); } catch {} tout(); chargerItems(); chargerAudio(); } }
let touchee = { nom: "", t: 0 }; // dernière scène touchée : ignore l'écho des précédentes
const perime = (n) => n !== touchee.nom && performance.now() - touchee.t < 1500;
function prendreScene(n) {
  vibre(); touchee = { nom: n, t: performance.now() };
  vite(() => { S.studio ? (S.prev = n) : (S.prog = n); S.sel = null; S.items = S.memo[n] || []; rScenes(); rMoniteurs(); rElements(); chargerItems(); },
    S.studio ? "SetCurrentPreviewScene" : "SetCurrentProgramScene", { sceneName: n });
}
const voirItem = (x) => { vibre(); vite(() => { x.on = !x.on; rElements(); rCalque(); }, "SetSceneItemEnabled", dItem(x, { sceneItemEnabled: !x.on })); };
const fais = async (n, d, okTxt) => { try { const r = await q(n, d); if (okTxt) bulle(okTxt); return r; } catch (e) { dire(e); return null; } };
const vibre = () => navigator.vibrate?.(12);

// ---------- feuilles (fenêtres) ----------
const F = $("#feuille");
function feuille(titre, ...corps) {
  F.replaceChildren(h("div.f-tete", h("h2", titre), h("button.f-fermer", { type: "button", onclick: () => F.close() }, "Fermer")), h("div.f-corps", ...corps));
  if (!F.open) F.showModal();
}
F.addEventListener("click", (e) => { if (e.target === F) F.close(); });
F.addEventListener("close", () => { arreterCam(); F.replaceChildren(); });
function confirmer(titre, texte, bouton, danger) {
  return new Promise((ok) => {
    let r = false;
    feuille(titre, h("p", texte), h("div.rang.fin",
      h("button.sec", { onclick: () => F.close() }, "Annuler"),
      h("button" + (danger ? ".danger" : ".plein"), { onclick: () => { r = true; F.close(); } }, bouton)));
    F.addEventListener("close", () => ok(r), { once: true });
  });
}
function demander(titre, valeur, bouton, libelle = "Nom") {
  return new Promise((ok) => {
    let r = null;
    const i = h("input", { value: valeur || "", autocomplete: "off" });
    feuille(titre, h("form", { onsubmit: (e) => { e.preventDefault(); if (i.value.trim()) { r = i.value.trim(); F.close(); } } },
      h("label.champ", libelle, i), h("div.rang.fin", h("button.plein", bouton))));
    i.focus(); i.select();
    F.addEventListener("close", () => ok(r), { once: true });
  });
}

// ---------- accueil et liaison ----------
const ios = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
const installee = matchMedia("(display-mode: standalone)").matches || navigator.standalone;
const monNom = /iPad/.test(navigator.userAgent) || (ios && !/iPhone/.test(navigator.userAgent)) ? "iPad" : /iPhone/.test(navigator.userAgent) ? "iPhone"
  : /Android/.test(navigator.userAgent) ? (/Mobile/.test(navigator.userAgent) ? "Téléphone Android" : "Tablette Android") : "Navigateur";

function accueil() {
  M?.fermer(); M = null; pret = false;
  Memo.set("active", null);
  $("#regie").hidden = true; $("#accueil").hidden = false;
  $("#note-ios").hidden = !(ios && !installee);
  $("#machines").replaceChildren(...machines().map((m) => h("div.machine",
    h("button.m-ouvrir", { onclick: () => connecter(m.code) }, h("b", m.nom), h("small", "Ouvrir")),
    h("button.ib", { ariaLabel: "Oublier " + m.nom, onclick: async () => {
      if (await confirmer("Oublier cette machine ?", `Pour reprendre le contrôle de « ${m.nom} », il faudra scanner de nouveau son code.`, "Oublier", true)) { sauver(machines().filter((x) => x.code !== m.code)); accueil(); }
    } }, ico("points")))));
}
function lier(brut) {
  const c = Lien.lire(String(brut).split("#lier=").pop());
  if (!c) return false;
  if (!machines().some((m) => m.code === c)) sauver([...machines(), { code: c, nom: "Mon OBS" }]);
  connecter(c);
  return true;
}
$("#f-code").onsubmit = (e) => {
  e.preventDefault();
  $("#err-code").textContent = lier($("#saisie").value) ? "" : "Ce code n'est pas complet : il compte 16 caractères.";
};
$("#saisie").oninput = (e) => {
  const v = e.target.value.toUpperCase().replace(/[^0-9A-Z]/g, "").slice(0, 16);
  e.target.value = v.replace(/(.{4})(?=.)/g, "$1-");
};

let flux = null;
function arreterCam() { flux?.getTracks().forEach((t) => t.stop()); flux = null; }
async function scanner() {
  const v = h("video", { playsInline: true, muted: true });
  feuille("Scanner le code", h("p", "Vise le code affiché par Orégie View sur ton PC."), v);
  try {
    if (!window.jsQR) await new Promise((ok, ko) => document.head.append(h("script", { src: "vendor/jsQR.js", onload: ok, onerror: ko })));
    flux = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" } });
    if (!F.open) return arreterCam();
    v.srcObject = flux; await v.play();
  } catch { F.close(); $("#err-code").textContent = "La caméra n'est pas accessible. Autorise-la, ou saisis le code à la main."; return void (M && bulle("La caméra n'est pas accessible : saisis le code à la main.", true)); }
  const c = document.createElement("canvas"), x = c.getContext("2d", { willReadFrequently: true });
  const lire = () => {
    if (!flux) return;
    if (v.videoWidth) {
      const k = Math.min(1, 640 / v.videoWidth);
      c.width = v.videoWidth * k; c.height = v.videoHeight * k;
      x.drawImage(v, 0, 0, c.width, c.height);
      const r = jsQR(x.getImageData(0, 0, c.width, c.height).data, c.width, c.height);
      if (r && r.data.includes("#lier=") && Lien.lire(r.data.split("#lier=").pop())) { vibre(); F.close(); return lier(r.data); }
    }
    setTimeout(lire, 120);
  };
  lire();
}
$("#scanner").onclick = scanner;
let invite;
addEventListener("beforeinstallprompt", (e) => { e.preventDefault(); invite = e; $("#installer").hidden = false; });
$("#installer").onclick = async () => { await invite?.prompt(); $("#installer").hidden = true; };

// ---------- connexion ----------
const MOTS = {
  connexion: ["Connexion…", ""],
  coupe: ["Liaison coupée", "Reconnexion automatique en cours. Vérifie la connexion Internet de cet appareil."],
  absent: ["PC injoignable", "Le PC est éteint, en veille ou sans Internet. Dès qu'il revient, tu reprends la main ici sans que personne n'ait rien à faire."],
  ferme: ["OBS est fermé", "Le PC est bien en ligne. Tu peux ouvrir OBS d'ici."],
  muet: ["OBS s'ouvre…", "La main te revient dès qu'il est prêt."],
  sansobs: ["OBS refuse la connexion", "Le PC est en ligne, mais l'accès à distance est éteint dans OBS ou son mot de passe a changé. Il faut le corriger dans Orégie View, sur le PC."],
  inconnue: ["Machine introuvable", "Aucun PC n'utilise ce code. Vérifie-le, et assure-toi qu'Orégie View est installé et en marche sur le PC."],
  revoque: ["Cet appareil a été délié", "Le code a été changé sur la machine. Scanne le nouveau code pour reprendre le contrôle."],
};
function connecter(code) {
  M?.fermer(); pret = false; S = vide();
  Memo.set("active", code);
  $("#accueil").hidden = true; $("#regie").hidden = false;
  $("#nom-machine").textContent = machines().find((m) => m.code === code)?.nom || "Mon OBS";
  M = new Machine(code, {
    monNom, evenement,
    etat(e, info) {
      if (e === "pret") return charger();
      if (e === "sansobs" && (info?.etat === "ferme" || info?.etat === "muet")) e = info.etat;
      pret = false;
      const [t, p] = MOTS[e];
      document.body.dataset.lien = e;
      $("#info-lien").textContent = t;
      $("#absent").hidden = false; $("#plan").inert = true; $("#plan").hidden = !S.scenes.length;
      $("#absent > h2").textContent = t; $("#absent > p").textContent = p;
      etape = e; rDiag();
      if (!$("#options").childElementCount) $("#options").replaceChildren(...options());
      const b = $("#absent > button");
      b.hidden = e === "connexion" || e === "muet" || (e === "ferme" && !info.peutOuvrir);
      b.disabled = false; b.className = e === "ferme" ? "plein" : "sec";
      b.textContent = e === "revoque" || e === "inconnue" ? "Retour" : "Réessayer";
      b.onclick = () => (e === "revoque" || e === "inconnue" ? accueil() : M.ouvrir());
      if (e === "ferme") {
        b.textContent = "Ouvrir OBS";
        b.onclick = () => { vibre(); b.disabled = true; b.textContent = "Ouverture…"; M.dire({ t: "ouvrir" }); };
      }
      if (e === "revoque") sauver(machines().filter((m) => m.code !== code));
    },
    nom(n) { $("#nom-machine").textContent = n; sauver(machines().map((m) => (m.code === code ? { ...m, nom: n } : m))); },
    ouvert(m) {
      if (m.ok) return;
      dire(new Error(m.m || "OBS n'a pas pu s'ouvrir."));
      const b = $("#absent > button"); b.disabled = false; b.textContent = "Ouvrir OBS";
    },
    direct() { presser(); },
    delai(ms) { S.delai = ms; if (pret) { $("#info-lien").textContent = ms + " ms" + (M.direct ? " · direct" : ""); document.body.dataset.lien = ms > 600 ? "lent" : "pret"; } },
    niveaux(l) {
      for (const f of $$("#p-audio [data-nom]")) {
        const db = l[f.dataset.nom] ?? -100;
        f.querySelector(".niv i").style.transform = `scaleX(${Math.max(0, Math.min(1, (db + 60) / 60))})`;
      }
    },
  });
  M.ouvrir();
}
// ---------- options : disponibles avec ou sans connexion ----------
let etape = "connexion"; // où en est la liaison
function diagnostic() {
  const net = navigator.onLine && etape !== "coupe" && etape !== "connexion";
  const pc = net && !["absent", "inconnue", "revoque"].includes(etape);
  const l = [
    ["Internet sur cet appareil", net ? "ok" : etape === "connexion" ? "att" : "ko", net ? "connecté" : etape === "connexion" ? "connexion…" : "coupé"],
    ["PC", !net ? "off" : pc ? "ok" : "ko", !net ? "en attente" : pc ? "en ligne" : etape === "revoque" ? "lien réinitialisé" : etape === "inconnue" ? "code inconnu" : "injoignable"],
    ["OBS", !pc ? "off" : pret ? "ok" : etape === "muet" ? "att" : "ko", !pc ? "en attente" : pret ? "connecté" : { ferme: "fermé", muet: "s'ouvre…" }[etape] || "refuse la connexion"]];
  return h("ul.diag", ...l.map(([n, c, t]) => h("li." + c, h("i"), h("span", n), h("b", t))));
}
function rDiag() { for (const d of $$(".diag")) d.replaceWith(diagnostic()); }
addEventListener("offline", rDiag);

async function delier() {
  const c = M?.code;
  F.close();
  if (c && (await confirmer("Délier cet appareil ?", "Pour reprendre le contrôle, il faudra scanner de nouveau le code sur le PC.", "Délier", true))) { sauver(machines().filter((x) => x.code !== c)); accueil(); }
}
async function saisirCode() {
  F.close();
  await new Promise((r) => setTimeout(r));
  const v = await demander("Saisir un code", "", "Lier", "Code affiché sur le PC (16 caractères)");
  if (v && !lier(v)) bulle("Ce code n'est pas complet : il compte 16 caractères.", true);
}
function choixImage() {
  const qual = Memo.get("image", "auto");
  feuille("Image du moniteur", h("div.liste-choix", ...Object.entries(QUAL).map(([k, v]) => h("label.choix",
    h("input", { type: "radio", name: "ql", checked: k === qual, onchange: () => { Memo.set("image", k); relancerImages(); } }), h("span", h("b", v.nom), h("small", v.txt))))));
}
function aide() {
  const lien = location.origin + "/telecharger";
  feuille("Ça ne se connecte pas ?",
    h("ol.aide",
      h("li", h("b", "Le PC est-il allumé ?"), " Il doit avoir Internet, et la session Windows doit être ouverte."),
      h("li", h("b", "Orégie View est-il lancé sur le PC ?"), " Menu Démarrer, cherche « Orégie View ». Sa page doit indiquer « Internet : connecté »."),
      h("li", h("b", "OBS est-il relié ?"), " Sur cette même page, « OBS » doit être vert. Sinon, suis le bouton affiché."),
      h("li", h("b", "Toujours rien ?"), " Affiche le code sur le PC et scanne-le de nouveau ici.")),
    h("h3", "Installer Orégie View sur le PC"),
    h("p", "Ouvre cette adresse sur le PC, ou envoie-la à la personne qui est devant :"),
    h("output.adresse", lien),
    h("button.plein", { onclick: async () => {
      try { if (navigator.share) return await navigator.share({ title: "Orégie View", url: lien }); } catch (e) { if (e.name === "AbortError") return; }
      try { await navigator.clipboard.writeText(lien); bulle("Adresse copiée"); } catch { bulle("Garde le doigt sur l'adresse pour la copier."); }
    } }, navigator.share ? "Envoyer l'adresse" : "Copier l'adresse"));
}
function options() {
  const o = (t, s, onclick, cl = "") => h("button.option" + cl, { onclick }, h("b", t), h("small", s));
  return [diagnostic(), h("div.options",
    o("Reconnecter", "Relancer la liaison maintenant", () => { F.close(); M?.ouvrir(); }),
    o("Scanner un code", "Lier un PC, ou refaire le lien", () => { F.close(); setTimeout(scanner); }),
    o("Saisir un code", "Si la caméra ne marche pas", saisirCode),
    o("Image du moniteur", "Qualité et consommation d'Internet", choixImage),
    o("Aide", "Vérifier point par point, installer le PC", aide),
    o("Se déconnecter", "Revenir à la liste des PC, le lien est gardé", () => { F.close(); accueil(); }),
    o("Délier cet appareil", "Effacer le lien avec ce PC", delier, ".rouge"))];
}
$("#b-machine").onclick = $("#b-options").onclick = () =>
  feuille("Options", h("p", $("#nom-machine").textContent + (pret && S.delai ? ` : ${S.delai} ms aller-retour` : "")), ...options());
$("#aide-accueil").onclick = aide;

async function charger() {
  try {
    const [v, sc, st, tr, col, prf, live, rec, cam, k] = await Promise.all([
      q("GetVideoSettings"), q("GetSceneList"), q("GetStudioModeEnabled"), q("GetSceneTransitionList"), q("GetSceneCollectionList"), q("GetProfileList"),
      q("GetStreamStatus"), q("GetRecordStatus"), q("GetVirtualCamStatus").catch(() => null), q("GetInputKindList", { unversioned: false })]);
    S.vw = v.baseWidth; S.vh = v.baseHeight;
    S.studio = st.studioModeEnabled;
    poserScenes(sc);
    S.transitions = tr.transitions; S.tr = tr.currentSceneTransitionName; S.duree = tr.currentSceneTransitionDuration || S.duree;
    S.collections = col.sceneCollections; S.collection = col.currentSceneCollectionName;
    S.profils = prf.profiles; S.profil = prf.currentProfileName;
    S.live = chrono(live); S.rec = chrono(rec); S.cam = cam ? cam.outputActive : null; S.kinds = k.inputKinds;
    S.tampon = await q("GetReplayBufferStatus").then((r) => r.outputActive).catch(() => null);
    pret = true; etape = "pret"; rDiag(); preparerScenes();
    document.body.dataset.lien = "pret";
    $("#absent").hidden = true; $("#plan").inert = $("#plan").hidden = false;
    $("#info-lien").textContent = S.delai ? S.delai + " ms" : "Connecté";
    document.documentElement.style.setProperty("--ratio", S.vw / S.vh);
    tout(); chargerItems(); chargerAudio(); majNiveaux(); relancerImages(); eveil();
  } catch (e) { if (M?.obs) { dire(e); setTimeout(() => M?.obs && !pret && charger(), 2000); } }
}
const chrono = (s) => (s.outputActive ? { debut: Date.now() - s.outputDuration, pause: !!s.outputPaused, fige: s.outputDuration, ...s } : null);
function poserScenes(r) {
  S.scenes = r.scenes.slice().sort((a, b) => b.sceneIndex - a.sceneIndex).map((s) => s.sceneName);
  S.prog = r.currentProgramSceneName; S.prev = r.currentPreviewSceneName || "";
}
const plusTard = {};
const bientot = (k, f, ms = 120) => { clearTimeout(plusTard[k]); plusTard[k] = setTimeout(f, ms); };

function evenement(e, d) {
  if (!pret && e !== "CurrentSceneCollectionChanged") return;
  switch (e) {
    case "CurrentProgramSceneChanged": presser(); if (!S.studio && perime(d.sceneName)) break; S.prog = d.sceneName; if (!S.studio) S.sel = null; rScenes(); rMoniteurs(); if (!S.studio) chargerItems(); break;
    case "CurrentPreviewSceneChanged": presser(); if (perime(d.sceneName)) break; if (S.prev !== d.sceneName) { S.prev = d.sceneName; S.sel = null; } rScenes(); rMoniteurs(); chargerItems(); break;
    case "StudioModeStateChanged": case "SceneListChanged": case "SceneCreated": case "SceneRemoved": case "SceneNameChanged":
      if (e === "StudioModeStateChanged") S.studio = d.studioModeEnabled;
      bientot("sc", async () => { try { poserScenes(await q("GetSceneList")); tout(); chargerItems(); relancerImages(); } catch {} }); break;
    case "SceneItemEnableStateChanged": case "SceneItemLockStateChanged": {
      if (d.sceneName !== scene()) break;
      const i = S.items.find((x) => x.id === d.sceneItemId);
      if (i) { if (e === "SceneItemEnableStateChanged") i.on = d.sceneItemEnabled; else i.verrou = d.sceneItemLocked; rElements(); rCalque(); } break;
    }
    case "SceneItemTransformChanged": {
      if (d.sceneName !== scene()) break;
      const i = S.items.find((x) => x.id === d.sceneItemId);
      if (i && !geste) { i.t = d.sceneItemTransform; rCalque(); } break;
    }
    case "SceneItemCreated": case "SceneItemRemoved": case "SceneItemListReindexed": if (d.sceneName === scene()) chargerItems(); break;
    case "InputCreated": case "InputRemoved": case "InputNameChanged": bientot("au", chargerAudio, 300); if (e === "InputNameChanged") chargerItems(); break;
    case "InputMuteStateChanged": { const i = S.inputs.find((x) => x.nom === d.inputName); if (i) { i.muet = d.inputMuted; majPiste(i); } break; }
    case "InputVolumeChanged": { const i = S.inputs.find((x) => x.nom === d.inputName); if (i) { i.mul = d.inputVolumeMul; i.db = d.inputVolumeDb; majPiste(i); } break; }
    case "StreamStateChanged": case "RecordStateChanged": case "VirtualcamStateChanged": case "ReplayBufferStateChanged": bientot("out", sorties, 60); break;
    case "ReplayBufferSaved": bulle("Replay enregistré"); break;
    case "CurrentSceneTransitionChanged": case "CurrentSceneTransitionDurationChanged":
      bientot("tr", async () => { try { const t = await q("GetSceneTransitionList"); S.transitions = t.transitions; S.tr = t.currentSceneTransitionName; S.duree = t.currentSceneTransitionDuration || S.duree; rDirect(); } catch {} }); break;
    case "CurrentSceneCollectionChanged": case "CurrentProfileChanged": case "SceneCollectionListChanged": case "ProfileListChanged": S.sel = null; bientot("col", charger, 500); break;
    case "ExitStarted": pret = false; break;
  }
}
async function sorties() {
  try {
    const [l, r, c, t] = await Promise.all([q("GetStreamStatus"), q("GetRecordStatus"), q("GetVirtualCamStatus").catch(() => null), q("GetReplayBufferStatus").catch(() => null)]);
    S.live = chrono(l); S.rec = chrono(r); S.cam = c && c.outputActive; S.tampon = t && t.outputActive;
    rDirect(); rChronos();
  } catch {}
}
setInterval(async () => {
  if (!pret || document.hidden) return;
  try { S.stats = await q("GetStats"); if (S.live || S.rec) await sorties(); else rStats(); } catch {}
}, 4000);
setInterval(() => pret && rChronos(), 1000);

// ---------- rendu ----------
function tout() { rScenes(); rElements(); rAudio(); rDirect(); rMoniteurs(); rChronos(); rOnglets(); }
const hms = (ms) => { const s = Math.max(0, Math.floor(ms / 1000)); return [Math.floor(s / 3600), Math.floor(s / 60) % 60, s % 60].map((x) => String(x).padStart(2, "0")).join(":"); };
function rChronos() {
  const c = [];
  if (S.live) c.push(h("span.puce.live", S.live.outputReconnecting ? "RECONNEXION" : "EN DIRECT", h("b", hms(Date.now() - S.live.debut))));
  if (S.rec) c.push(h("span.puce.rec", S.rec.pause ? "PAUSE" : "REC", h("b", hms(S.rec.pause ? S.rec.fige : Date.now() - S.rec.debut))));
  $("#chronos").replaceChildren(...c);
}
function rOnglets() {
  for (const b of $$("nav button")) b.setAttribute("aria-current", b.dataset.p === onglet);
  for (const p of $$(".panneau")) p.classList.toggle("actif", p.id === "p-" + onglet);
}
$$("nav button").forEach((b) => (b.onclick = () => { onglet = b.dataset.p; Memo.set("onglet", onglet); rOnglets(); majNiveaux(); }));

const titre = (t, ...actions) => h("div.p-tete", h("h2", t), ...actions);

function rScenes() {
  $("#p-scenes").replaceChildren(
    titre("Scènes",
      h("button.petitb", { ariaLabel: "Renommer ou supprimer la scène", onclick: menuScene }, ico("points")),
      h("button.petitb", { ariaLabel: "Ajouter une scène", onclick: async () => { const n = await demander("Nouvelle scène", "", "Créer"); if (n) { if (await fais("CreateScene", { sceneName: n })) { if (S.studio) fais("SetCurrentPreviewScene", { sceneName: n }); bulle("Scène créée"); } } } }, ico("plus"))),
    h("div.touches", ...S.scenes.map((n) => h("button.touche" + (n === S.prog ? ".prog" : "") + (S.studio && n === S.prev ? ".prev" : ""), {
      onclick: () => prendreScene(n), ariaPressed: String(n === (S.studio ? S.prev : S.prog)),
    }, h("span", n)))),
    h("label.bascule", h("span", h("b", "Préparer avant d'envoyer"), h("small", "Mode studio : tu modifies en aperçu, puis tu envoies à l'antenne.")),
      h("input", { type: "checkbox", role: "switch", checked: S.studio, onchange: (e) => vite(() => { S.studio = e.target.checked; if (S.studio) S.prev ||= S.prog; tout(); chargerItems(); relancerImages(); }, "SetStudioModeEnabled", { studioModeEnabled: e.target.checked }) })));
}
function menuScene() {
  const n = scene();
  feuille(n,
    h("div.pile",
      h("button.sec", { onclick: async () => { const v = await demanderApres("Renommer la scène", n, "Renommer"); if (v && v !== n) fais("SetSceneName", { sceneName: n, newSceneName: v }); } }, "Renommer"),
      h("button.danger", { onclick: async () => {
        F.close();
        if (S.scenes.length < 2) return bulle("OBS garde toujours au moins une scène.", true);
        if (await confirmer("Supprimer la scène ?", `« ${n} » sera supprimée d'OBS avec sa disposition. On ne peut pas l'annuler d'ici.`, "Supprimer", true)) fais("RemoveScene", { sceneName: n }, "Scène supprimée");
      } }, "Supprimer")));
}
const demanderApres = async (...a) => { F.close(); await new Promise((r) => setTimeout(r)); return demander(...a); };

// ---------- moniteurs ----------
const QUAL = {
  auto: { nom: "Automatique", txt: "S'adapte au réseau : fluide en Wi-Fi, plus légère en données mobiles", w: 480, ms: 200, c: 45 },
  fluide: { nom: "Fluide", txt: "Jusqu'à 10 images par seconde, consomme beaucoup", w: 640, ms: 100, c: 50 },
  normal: { nom: "Légère", txt: "1 image par seconde", w: 480, ms: 1000, c: 50 },
  eco: { nom: "Économe", txt: "1 image toutes les 4 secondes, pour un petit forfait", w: 320, ms: 4000, c: 40 },
  non: { nom: "Aucune image", txt: "Seulement les commandes" },
};
function rMoniteurs() {
  $("#mon-prev").hidden = !S.studio || (!large.matches && moniteur !== "prev");
  $("#mon-prog").hidden = S.studio && !large.matches && moniteur !== "prog";
  $("#choix-moniteur").hidden = !S.studio || large.matches;
  $$("#choix-moniteur button").forEach((b) => b.setAttribute("aria-pressed", b.dataset.m === moniteur));
  $("#ecrans").classList.toggle("deux", S.studio);
  $("#envoi").hidden = !S.studio;
  $("#mon-prev figcaption b").textContent = S.prev; $("#mon-prog figcaption b").textContent = S.prog;
  rCalque();
}
$$("#choix-moniteur button").forEach((b) => (b.onclick = () => { moniteur = b.dataset.m; rMoniteurs(); relancerImages(); }));
$("#b-envoyer").onclick = () => { vibre(); touchee = { nom: "", t: 0 }; vite(() => { S.prog = S.prev; rScenes(); rMoniteurs(); rElements(); }, "TriggerStudioModeTransition"); };
large.addEventListener("change", () => pret && (rMoniteurs(), relancerImages(), majNiveaux()));

// Demande les images en continu, sans attendre la précédente : le délai du réseau ne réduit plus leur nombre.
// Si elles se mettent à tarder, on en demande moins, pour que les commandes restent prioritaires.
let tour = 0, prochaine = {};
const mobile = () => navigator.connection?.type === "cellular" || navigator.connection?.saveData;
function presser() { prochaine = {}; } // une image tout de suite, puis encore après la transition
function relancerImages() {
  const moi = ++tour, choix = Memo.get("image", "auto"), ql = QUAL[choix];
  presser();
  for (const k of ["prev", "prog"]) {
    const fig = $("#mon-" + k), img = $("img", fig), msg = $("em", fig);
    if (!ql.w) { img.removeAttribute("src"); msg.textContent = "Image désactivée"; continue; }
    if (fig.hidden) continue;
    let vol = 0, num = 0, vu = 0, frein = 1, mini = Infinity;
    const cadence = () => {
      const base = choix === "auto" ? (M.direct ? 100 : mobile() ? 350 : 170) : ql.ms;
      return base * frein * (k === "prev" && base < 500 ? 1.6 : 1); // l'antenne d'abord
    };
    const demander = async () => {
      const n = ++num, s = S[k], t = performance.now();
      vol++;
      try {
        const r = await q("GetSourceScreenshot", { sourceName: s, imageFormat: "jpg", imageWidth: ql.w, imageCompressionQuality: ql.c });
        const d = performance.now() - t;
        mini = Math.min(mini * 1.01, d);
        frein = d > mini * 2 + 150 ? Math.min(8, frein * 1.35) : Math.max(1, frein * 0.93);
        if (moi === tour && n > vu && s === S[k]) { vu = n; img.src = r.imageData; msg.textContent = ""; }
      } catch (e) { if (moi === tour && pret && n > vu && e.code) msg.textContent = "Image indisponible"; frein = Math.min(8, frein * 1.6); }
      vol--;
    };
    const tic = () => {
      if (moi !== tour || !pret) return;
      const t = performance.now();
      if (!document.hidden && !fig.hidden && S[k] && vol < 4 && t >= (prochaine[k] || 0)) {
        const urgente = !prochaine[k];
        prochaine[k] = t + (urgente ? Math.min(cadence(), 250) : cadence());
        demander();
      }
      setTimeout(tic, 30);
    };
    tic();
  }
}

// ---------- éléments ----------
// Lit d'avance les éléments de chaque scène, pour les montrer dès qu'on la touche.
async function preparerScenes() {
  for (const n of [...S.scenes]) {
    if (!pret) return;
    if (!S.memo[n]) try { S.memo[n] = lireItems(await q("GetSceneItemList", { sceneName: n })); } catch {}
  }
}
const lireItems = (r) => r.sceneItems.sort((a, b) => b.sceneItemIndex - a.sceneItemIndex).map((i) => ({
      id: i.sceneItemId, nom: i.sourceName, on: i.sceneItemEnabled, verrou: i.sceneItemLocked, idx: i.sceneItemIndex, kind: i.inputKind, groupe: i.isGroup, estScene: !i.inputKind && !i.isGroup, t: i.sceneItemTransform }));
async function chargerItems() {
  const s = scene();
  if (!s) return;
  try {
    const r = await q("GetSceneItemList", { sceneName: s });
    if (s !== scene()) return;
    S.items = lireItems(r);
    S.memo[s] = S.items;
    if (!S.items.some((i) => i.id === S.sel)) S.sel = null;
    rElements(); rCalque();
  } catch {}
}
const GENRES = [[/^text_/, "Texte"], [/^browser/, "Web ou image"], [/^image/, "Image"], [/^slideshow/, "Diaporama"], [/^color/, "Couleur"], [/^(ffmpeg|vlc)/, "Vidéo"], [/^(dshow|av_capture|macos-avcapture|v4l2)/, "Caméra"],
  [/^(monitor|display|xshm|screen)/, "Écran"], [/^(window|game|xcomposite)/, "Fenêtre"], [/(wasapi|pulse|coreaudio|alsa|sck_audio)/, "Son"]];
const genre = (i) => (i.groupe ? "Groupe" : i.estScene ? "Scène" : (GENRES.find(([r]) => r.test(i.kind))?.[1] || "Source"));
const item = () => S.items.find((i) => i.id === S.sel);
const dItem = (i, plus) => ({ sceneName: scene(), sceneItemId: i.id, ...plus });

function rElements() {
  const p = $("#p-elements"), i = item();
  if (p.contains(document.activeElement) && /INPUT|TEXTAREA/.test(document.activeElement.tagName) && i && p.dataset.sel == i.id) return; // ne pas couper une saisie
  const tag = h("span.tag" + (S.studio && S.prev !== S.prog ? ".prep" : ".air"), S.studio && S.prev !== S.prog ? "En préparation" : "À l'antenne");
  if (i) {
    const memeFiche = p.dataset.sel == i.id && $("#contenu", p);
    p.dataset.sel = i.id;
    const ancien = memeFiche || h("div", { id: "contenu" });
    p.replaceChildren(
      h("div.p-tete", h("button.petitb", { ariaLabel: "Retour à la liste", onclick: () => choisir(null) }, ico("retour")), h("h2", i.nom), tag),
      h("div.actions",
        h("button.sec", { onclick: () => voirItem(i) }, ico(i.on ? "cache" : "oeil"), i.on ? "Masquer" : "Afficher"),
        h("button.sec", { onclick: () => fais("SetSceneItemLocked", dItem(i, { sceneItemLocked: !i.verrou })) }, ico(i.verrou ? "ouvert" : "verrou"), i.verrou ? "Déverrouiller" : "Verrouiller"),
        h("button.sec", { disabled: i === S.items[0], onclick: () => fais("SetSceneItemIndex", dItem(i, { sceneItemIndex: i.idx + 1 })) }, ico("haut"), "Devant"),
        h("button.sec", { disabled: i === S.items.at(-1), onclick: () => fais("SetSceneItemIndex", dItem(i, { sceneItemIndex: i.idx - 1 })) }, ico("bas"), "Derrière")),
      ancien,
      i.verrou ? h("p.note", "Élément verrouillé : déverrouille-le pour le déplacer.") : place(i),
      h("div.actions",
        h("button.sec", { onclick: async () => { const n = await demander("Renommer", i.nom, "Renommer"); if (n && n !== i.nom) fais(i.estScene ? "SetSceneName" : "SetInputName", i.estScene ? { sceneName: i.nom, newSceneName: n } : { inputName: i.nom, newInputName: n }); } }, "Renommer"),
        h("button.sec", { onclick: () => fais("DuplicateSceneItem", dItem(i), "Dupliqué") }, "Dupliquer"),
        h("button.danger", { onclick: async () => { if (await confirmer("Supprimer l'élément ?", `« ${i.nom} » sera retiré de la scène « ${scene()} ».`, "Supprimer", true)) fais("RemoveSceneItem", dItem(i), "Supprimé"); } }, "Supprimer")));
    if (!memeFiche) contenu(i, ancien);
    return;
  }
  p.dataset.sel = "";
  p.replaceChildren(
    titre("Éléments", tag),
    h("button.ajout", { onclick: ajouter }, ico("plus"), "Ajouter un élément"),
    S.items.length ? h("ul.elements", ...S.items.map((x) => h("li" + (x.on ? "" : ".off"),
      h("button.ib", { ariaLabel: (x.on ? "Masquer " : "Afficher ") + x.nom, ariaPressed: String(x.on), onclick: () => voirItem(x) }, ico(x.on ? "oeil" : "cache")),
      h("button.nom", { onclick: () => choisir(x.id) }, h("b", x.nom), h("small", genre(x) + (x.verrou ? " · verrouillé" : ""))))))
      : h("p.note", "Cette scène est vide. Ajoute un texte, une image de ton téléphone ou une caméra."));
}
function choisir(id) { S.sel = id; rElements(); rCalque(); if (id && !large.matches && onglet !== "elements") { onglet = "elements"; rOnglets(); majNiveaux(); } }

// Position et taille
function boite(i) {
  const t = i.t, b = t.boundsType && t.boundsType !== "OBS_BOUNDS_NONE";
  let w = b ? t.boundsWidth : (t.sourceWidth - t.cropLeft - t.cropRight) * t.scaleX;
  let hh = b ? t.boundsHeight : (t.sourceHeight - t.cropTop - t.cropBottom) * t.scaleY;
  w = Math.abs(w); hh = Math.abs(hh);
  const a = t.alignment, ax = a & 1 ? 0 : a & 2 ? 1 : 0.5, ay = a & 4 ? 0 : a & 8 ? 1 : 0.5;
  return { w, h: hh, ax, ay, x: t.positionX - ax * w, y: t.positionY - ay * hh, rot: t.rotation, b };
}
// Envoie toujours la dernière position, une requête à la fois, pour rester réactif sur un réseau lent.
let envoiT = null, enCours = false;
async function transformer(i, ch) {
  Object.assign(i.t, ch); rCalque();
  envoiT = { d: dItem(i), ch: { ...(envoiT?.d.sceneItemId === i.id ? envoiT.ch : {}), ...ch } };
  if (enCours) return;
  enCours = true;
  while (envoiT) { const e = envoiT; envoiT = null; try { await q("SetSceneItemTransform", { ...e.d, sceneItemTransform: e.ch }); } catch (x) { dire(x); envoiT = null; } }
  enCours = false;
}
const agrandir = (i, k) => { const t = i.t; return boite(i).b ? { boundsWidth: Math.max(4, t.boundsWidth * k), boundsHeight: Math.max(4, t.boundsHeight * k) } : { scaleX: t.scaleX * k, scaleY: t.scaleY * k }; };
function place(i) {
  const b = boite(i);
  if (!b.w || !b.h) return h("p.note", "Pas encore d'image à placer pour cet élément.");
  const poser = (px, py) => {
    const c = boite(i), m = px === 0.5 && py === 0.5 ? 0 : Math.round(S.vh * 0.04);
    const x = px === 0 ? m : px === 1 ? S.vw - c.w - m : (S.vw - c.w) / 2, y = py === 0 ? m : py === 1 ? S.vh - c.h - m : (S.vh - c.h) / 2;
    transformer(i, { positionX: x + c.ax * c.w, positionY: y + c.ay * c.h });
  };
  const pc = (v) => Math.round((v / S.vw) * 100);
  const sortie = h("output", pc(b.w) + " %");
  return h("div.place",
    h("div", h("h3", "Position"), h("div.grille9", ...[0, 0.5, 1].flatMap((y) => [0, 0.5, 1].map((x) => h("button", { ariaLabel: `Placer ${["en haut", "au milieu", "en bas"][y * 2]} ${["à gauche", "au centre", "à droite"][x * 2]}`, onclick: () => poser(x, y) }, h("i")))))),
    h("div", h("h3", "Largeur ", sortie),
      h("input", { type: "range", min: 3, max: 150, value: pc(b.w), ariaLabel: "Largeur", oninput: (e) => {
        const c = boite(i), k = (e.target.value / 100) * S.vw / c.w; sortie.textContent = e.target.value + " %";
        transformer(i, { ...agrandir(i, k), positionX: i.t.positionX + (0.5 - c.ax) * c.w * (1 - k), positionY: i.t.positionY + (0.5 - c.ay) * c.h * (1 - k) });
      } }),
      h("button.sec", { onclick: () => transformer(i, { alignment: 5, positionX: 0, positionY: 0, rotation: 0, boundsType: "OBS_BOUNDS_SCALE_INNER", boundsAlignment: 0, boundsWidth: S.vw, boundsHeight: S.vh }) }, "Plein écran"),
      h("p.note", "Tu peux aussi le déplacer du doigt sur l'image et tirer ses coins.")));
}

// ---------- calque tactile ----------
let geste = null;
function rCalque() {
  for (const k of ["prev", "prog"]) {
    const c = $(`#mon-${k} .calque`);
    const actif = pret && (S.studio ? k === "prev" : k === "prog");
    const i = actif && item();
    c.classList.toggle("actif", !!actif);
    if (!i) { c.replaceChildren(); continue; }
    const b = boite(i), pc = (v, t) => (v / t) * 100 + "%";
    let el = c.firstElementChild;
    if (!el) c.append((el = h("div.cible", ...["hg", "hd", "bg", "bd"].map((x) => h("i." + x, { "data-coin": x })))));
    el.classList.toggle("verrou", i.verrou);
    Object.assign(el.style, { left: pc(b.x, S.vw), top: pc(b.y, S.vh), width: pc(b.w, S.vw), height: pc(b.h, S.vh), transform: `rotate(${b.rot}deg)`, transformOrigin: `${b.ax * 100}% ${b.ay * 100}%` });
  }
}
function dansBoite(i, x, y) {
  const b = boite(i), r = (-b.rot * Math.PI) / 180, px = i.t.positionX, py = i.t.positionY;
  const dx = x - px, dy = y - py, lx = dx * Math.cos(r) - dy * Math.sin(r) + px, ly = dx * Math.sin(r) + dy * Math.cos(r) + py;
  return lx >= b.x && lx <= b.x + b.w && ly >= b.y && ly <= b.y + b.h;
}
for (const c of $$(".calque")) {
  const point = (e) => { const r = c.getBoundingClientRect(); return [((e.clientX - r.left) / r.width) * S.vw, ((e.clientY - r.top) / r.height) * S.vh]; };
  c.onpointerdown = (e) => {
    if (!c.classList.contains("actif")) return;
    const [x, y] = point(e), i = item(), coin = e.target.dataset?.coin;
    geste = { x, y, bouge: false };
    if (i && !i.verrou && (coin || dansBoite(i, x, y))) {
      e.preventDefault(); c.setPointerCapture(e.pointerId);
      Object.assign(geste, { i, t: { ...i.t }, b: boite(i), coin });
      if (coin) {
        // Le coin opposé reste fixe, même si l'élément est tourné.
        const b = geste.b, ox = coin[1] === "g" ? 1 : 0, oy = coin[0] === "h" ? 1 : 0, r = (b.rot * Math.PI) / 180;
        const lx = (ox - b.ax) * b.w, ly = (oy - b.ay) * b.h;
        geste.o = [i.t.positionX + lx * Math.cos(r) - ly * Math.sin(r), i.t.positionY + lx * Math.sin(r) + ly * Math.cos(r)];
      }
    }
  };
  c.onpointermove = (e) => {
    if (!geste) return;
    const [x, y] = point(e);
    if (Math.hypot(x - geste.x, y - geste.y) > S.vw * 0.012) geste.bouge = true;
    const { i, t, b, o } = geste;
    if (!i || !geste.bouge) return;
    if (o) {
      const k = Math.max(0.03, ((x - o[0]) * (geste.x - o[0]) + (y - o[1]) * (geste.y - o[1])) / ((geste.x - o[0]) ** 2 + (geste.y - o[1]) ** 2));
      const g = b.b ? { boundsWidth: Math.max(4, t.boundsWidth * k), boundsHeight: Math.max(4, t.boundsHeight * k) } : { scaleX: t.scaleX * k, scaleY: t.scaleY * k };
      return transformer(i, { ...g, positionX: o[0] + (t.positionX - o[0]) * k, positionY: o[1] + (t.positionY - o[1]) * k });
    }
    let nx = b.x + x - geste.x, ny = b.y + y - geste.y;
    if (!b.rot) { // aimantation sur les bords et le centre
      const s = S.vw * 0.012;
      for (const v of [0, (S.vw - b.w) / 2, S.vw - b.w]) if (Math.abs(nx - v) < s) nx = v;
      for (const v of [0, (S.vh - b.h) / 2, S.vh - b.h]) if (Math.abs(ny - v) < s) ny = v;
    }
    transformer(i, { positionX: nx + b.ax * b.w, positionY: ny + b.ay * b.h });
  };
  c.onpointerup = () => {
    const g = geste; geste = null;
    if (!g) return;
    if (!g.bouge) { // simple toucher : choisir l'élément visible le plus haut ; retoucher passe à celui du dessous
      const ici = S.items.filter((i) => i.on && dansBoite(i, g.x, g.y)), n = ici.findIndex((i) => i.id === S.sel);
      choisir(ici.length ? ici[(n + 1) % ici.length].id : null);
    } else if (g.i) rElements();
  };
  c.onpointercancel = () => { geste = null; };
}

// ---------- contenu d'un élément ----------
const abgr = (hex, a = 255) => ((a << 24) | (parseInt(hex.slice(5, 7), 16) << 16) | (parseInt(hex.slice(3, 5), 16) << 8) | parseInt(hex.slice(1, 3), 16)) >>> 0;
const hexa = (n) => "#" + [n & 255, (n >>> 8) & 255, (n >>> 16) & 255].map((x) => x.toString(16).padStart(2, "0")).join("");
const LISTES = { dshow_input: "video_device_id", v4l2_input: "device_id", av_capture_input: "device", "macos-avcapture": "device", wasapi_input_capture: "device_id", wasapi_output_capture: "device_id",
  coreaudio_input_capture: "device_id", pulse_input_capture: "device_id", pulse_output_capture: "device_id", monitor_capture: "monitor_id", window_capture: "window", xshm_input: "screen" };
const baseKind = (k) => k?.replace(/_v\d+$/, "") || "";

async function contenu(i, ou) {
  const k = baseKind(i.kind);
  if (!i.kind || i.groupe) return;
  const r = await q("GetInputSettings", { inputName: i.nom }).catch(() => null);
  if (!r || item()?.id !== i.id) return;
  const s = r.inputSettings;
  const regler = (inputSettings) => fais("SetInputSettings", { inputName: i.nom, inputSettings });
  if (k.startsWith("text_")) {
    const gdi = k.includes("gdi");
    const zone = h("textarea", { value: s.text || "", rows: 2, ariaLabel: "Texte" });
    const maj = () => regler({ text: zone.value });
    ou.replaceChildren(h("div.champ", h("div.rang", zone, h("button.plein", { onclick: async () => { zone.blur(); if (await maj()) bulle("Texte mis à jour"); } }, "Mettre à jour"))),
      h("div.actions",
        h("label.coul", "Couleur", h("input", { type: "color", value: hexa((gdi ? s.color : s.color1) ?? 0xffffffff), onchange: (e) => regler(gdi ? { color: abgr(e.target.value) } : { color1: abgr(e.target.value), color2: abgr(e.target.value) }) })),
        gdi && h("label.coul", "Fond", h("input", { type: "color", value: hexa(s.bk_color ?? 0), onchange: (e) => regler({ bk_color: abgr(e.target.value), bk_opacity: 100 }) })),
        gdi && h("button.sec", { onclick: () => regler({ bk_opacity: 0 }) }, "Sans fond"),
        h("button.sec", { onclick: () => { const f = s.font || { face: "Arial", size: 96, style: "", flags: 0 }; f.flags ^= 1; f.style = f.flags & 1 ? "Bold" : "Regular"; s.font = f; regler({ font: f }); } }, "Gras")));
  } else if (k === "browser_source") {
    if (/\/m\/[0-9a-f]{32}\//.test(s.url || "")) {
      ou.replaceChildren(h("label.fichier", "Remplacer l'image", h("input", { type: "file", accept: "image/*", onchange: async (e) => { const f = e.target.files[0]; if (!f) return; const im = await envoyerImage(f).catch(dire); if (im && (await regler({ url: im.url, width: im.w, height: im.h }))) bulle("Image remplacée"); } })));
      return;
    }
    const u = h("input", { value: s.url || "", inputMode: "url", ariaLabel: "Adresse de la page" });
    ou.replaceChildren(h("div.champ", h("div.rang", u, h("button.plein", { onclick: async () => { u.blur(); if (await regler({ url: adresse(u.value) })) bulle("Page changée"); } }, "Ouvrir"))));
  } else if (k === "color_source") {
    ou.replaceChildren(h("label.coul", "Couleur", h("input", { type: "color", value: hexa(s.color ?? 0xffd1d1d1), onchange: (e) => regler({ color: abgr(e.target.value) }) })));
  } else if (k === "ffmpeg_source" || k === "vlc_source") {
    const m = (a) => () => fais("TriggerMediaInputAction", { inputName: i.nom, mediaAction: "OBS_WEBSOCKET_MEDIA_INPUT_ACTION_" + a });
    ou.replaceChildren(h("div.actions", h("button.sec", { onclick: m("PLAY") }, "Lecture"), h("button.sec", { onclick: m("PAUSE") }, "Pause"), h("button.sec", { onclick: m("RESTART") }, "Depuis le début"), h("button.sec", { onclick: m("STOP") }, "Arrêt")));
  } else if (LISTES[k]) ou.replaceChildren(await listeAppareils(i.nom, k, s));
}
async function listeAppareils(nom, k, s) {
  const p = LISTES[k];
  try {
    const { propertyItems } = await q("GetInputPropertiesListPropertyItems", { inputName: nom, propertyName: p });
    const l = propertyItems.filter((x) => x.itemEnabled && x.itemValue !== "");
    if (!l.length) return h("p.note", "OBS ne voit aucun appareil à choisir ici.");
    return h("label.champ", "Appareil", h("select", { onchange: (e) => fais("SetInputSettings", { inputName: nom, inputSettings: { [p]: l[e.target.value].itemValue } }, "Appareil choisi") },
      ...(l.some((x) => x.itemValue === s[p]) ? [] : [h("option", { value: "", selected: true, disabled: true }, "Choisir…")]),
      ...l.map((x, n) => h("option", { value: n, selected: x.itemValue === s[p] }, x.itemName))));
  } catch { return h("p.note", "Le choix de l'appareil se fait sur la machine pour ce type de source."); }
}

// ---------- ajouter ----------
const adresse = (u) => (/^[a-z][a-z0-9+.-]*:/i.test(u.trim()) ? u.trim() : "https://" + u.trim());
const kind = (...bases) => { for (const b of bases) { const k = S.kinds.filter((x) => baseKind(x) === b).sort().at(-1); if (k) return k; } return null; };
async function nomLibre(base) {
  const { inputs } = await q("GetInputList");
  const pris = new Set([...inputs.map((i) => i.inputName), ...S.scenes]);
  let n = base, k = 2; while (pris.has(n)) n = `${base} ${k++}`;
  return n;
}
async function creer(base, inputKind, inputSettings, apres) {
  const cache = $("#cache-dabord")?.checked;
  try {
    const nom = await nomLibre(base), sceneName = scene();
    const { sceneItemId } = await q("CreateInput", { sceneName, inputName: nom, inputKind, inputSettings, sceneItemEnabled: !cache });
    if (apres) await q("SetSceneItemTransform", { sceneName, sceneItemId, sceneItemTransform: apres });
    if (F.open) F.close();
    S.sel = sceneItemId; await chargerItems(); choisir(sceneItemId);
    if (S.sel !== sceneItemId) { S.sel = sceneItemId; await chargerItems(); }
    bulle(cache ? "Ajouté, masqué pour l'instant" : "Ajouté");
  } catch (e) { dire(e); }
}
function ajouter() {
  const text = kind("text_gdiplus", "text_ft2_source"), cam = kind("dshow_input", "av_capture_input", "macos-avcapture", "v4l2_input"), web = kind("browser_source"),
    ecran = kind("monitor_capture", "screen_capture", "xshm_input"), fen = kind("window_capture"), micro = kind("wasapi_input_capture", "coreaudio_input_capture", "pulse_input_capture"), coul = kind("color_source"), vid = kind("ffmpeg_source");
  const b = (t, s, onclick) => h("button.type", { onclick }, h("b", t), h("small", s));
  const plein = { alignment: 5, positionX: 0, positionY: 0, boundsType: "OBS_BOUNDS_SCALE_INNER", boundsAlignment: 0, boundsWidth: S.vw, boundsHeight: S.vh };
  const cache = $("#cache-dabord")?.checked ?? false;
  feuille("Ajouter à « " + scene() + " »",
    h("label.bascule", h("span", h("b", "Masqué au départ"), h("small", "Tu l'affiches quand il est bien placé.")), h("input", { type: "checkbox", role: "switch", id: "cache-dabord", checked: cache || (!S.studio && !!S.live) })),
    h("div.types",
      text && b("Texte", "Nom, verset, annonce", () => formulaire("Texte", "Ton texte", "textarea", (v) => creer("Texte", text, text.includes("gdi")
        ? { text: v, font: { face: "Arial", size: 96, style: "Bold", flags: 1 }, color: 0xffffffff } : { text: v, font: { face: "Arial", size: 96, style: "Bold", flags: 1 }, color1: 0xffffffff, color2: 0xffffffff }, { positionX: S.vw * 0.06, positionY: S.vh * 0.75 }))),
      web && h("label.type", h("b", "Image"), h("small", "Depuis cet appareil"), h("input", { type: "file", accept: "image/*", onchange: async (e) => {
        const f = e.target.files[0]; if (!f) return;
        try { bulle("Envoi de l'image…"); const im = await envoyerImage(f); const k = Math.min(1, S.vw / im.w, S.vh / im.h);
          await creer(f.name.replace(/\.\w+$/, "").slice(0, 40) || "Image", web, { url: im.url, width: im.w, height: im.h, css: "" }, { scaleX: k, scaleY: k, positionX: (S.vw - im.w * k) / 2, positionY: (S.vh - im.h * k) / 2 }); } catch (x) { dire(x); }
      } })),
      web && b("Page web", "Un lien affiché dans la scène", () => formulaire("Page web", "Adresse", "url", (v) => creer("Page web", web, { url: adresse(v), width: S.vw, height: S.vh }))),
      vid && b("Vidéo ou audio", "Lien direct ou fichier du PC", () => formulaire("Vidéo ou audio", "Lien (https, rtmp, srt…) ou chemin sur la machine, ex. C:\\Videos\\intro.mp4", "text", (v) => {
        v = v.trim(); const lien = /^[a-z][a-z0-9+.-]+:\/\//i.test(v); creer("Vidéo", vid, lien ? { is_local_file: false, input: v } : { is_local_file: true, local_file: v }, plein); })),
      cam && b("Caméra", "Branchée à la machine", () => creer("Caméra", cam, {}, plein)),
      micro && b("Micro", "Branché à la machine", () => creer("Micro", micro, {})),
      ecran && b("Écran du PC", "Tout l'écran", () => creer("Écran", ecran, {}, plein)),
      fen && b("Fenêtre", "Une application ouverte", () => creer("Fenêtre", fen, {}, plein)),
      coul && b("Couleur", "Un fond uni", () => creer("Couleur", coul, { color: 0xff3a3230, width: S.vw, height: S.vh })),
      b("Source existante", "Déjà utilisée ailleurs", existante)));
}
function formulaire(t, lib, type, ok) {
  const cache = $("#cache-dabord")?.checked;
  const i = h(type === "textarea" ? "textarea" : "input", type === "textarea" ? { rows: 3 } : { inputMode: type, autocomplete: "off", autocapitalize: "off" });
  feuille(t, h("form", { onsubmit: (e) => { e.preventDefault(); if (i.value.trim()) ok(i.value); } }, h("label.champ", lib, i),
    h("label.bascule", h("span", h("b", "Masqué au départ")), h("input", { type: "checkbox", role: "switch", id: "cache-dabord", checked: !!cache })), h("div.rang.fin", h("button.plein", "Ajouter"))));
  i.focus();
}
async function existante() {
  const cache = $("#cache-dabord")?.checked;
  try {
    const { inputs } = await q("GetInputList");
    const noms = [...S.scenes.filter((n) => n !== scene()), ...inputs.map((i) => i.inputName)];
    feuille("Source existante", h("div.pile", ...noms.map((n) => h("button.sec", { onclick: async () => {
      F.close();
      const r = await fais("CreateSceneItem", { sceneName: scene(), sourceName: n, sceneItemEnabled: !cache }, "Ajouté");
      if (r) { S.sel = r.sceneItemId; await chargerItems(); }
    } }, n))));
  } catch (e) { dire(e); }
}
async function envoyerImage(f) {
  const bmp = await createImageBitmap(f).catch(() => { throw new Error("Cette image ne peut pas être lue. Essaie en JPG ou PNG."); });
  let blob = f, w = bmp.width, hh = bmp.height;
  const connu = ["image/png", "image/jpeg", "image/webp", "image/gif"].includes(f.type);
  if (f.type !== "image/gif" && (!connu || f.size > 2.5e6 || Math.max(w, hh) > 2560)) {
    const k = Math.min(1, 1920 / Math.max(w, hh));
    const c = h("canvas", { width: (w = Math.round(w * k)), height: (hh = Math.round(hh * k)) });
    c.getContext("2d").drawImage(bmp, 0, 0, w, hh);
    blob = await new Promise((r) => c.toBlob(r, f.type === "image/png" || f.type === "image/webp" ? "image/png" : "image/jpeg", 0.88));
  }
  const r = await fetch(`/media/${M.salle}`, { method: "POST", headers: { "content-type": blob.type, authorization: M.preuve }, body: blob });
  if (!r.ok) throw new Error(await r.text());
  return { url: location.origin + (await r.json()).path + "/", w, h: hh };
}

// ---------- audio ----------
const majNiveaux = () => M?.dire({ t: "niv", on: pret && !document.hidden && (large.matches || onglet === "audio") });
async function chargerAudio() {
  try {
    const { inputs } = await q("GetInputList");
    const l = await Promise.all(inputs.map(async (i) => {
      try { const [v, m] = await Promise.all([q("GetInputVolume", { inputName: i.inputName }), q("GetInputMute", { inputName: i.inputName })]); return { nom: i.inputName, mul: v.inputVolumeMul, db: v.inputVolumeDb, muet: m.inputMuted }; } catch { return null; }
    }));
    S.inputs = l.filter(Boolean); rAudio();
  } catch {}
}
const txtDb = (i) => (i.mul < 0.00002 ? "-∞ dB" : i.db.toFixed(1).replace(".", ",") + " dB");
function rAudio() {
  $("#p-audio").replaceChildren(titre("Audio"), S.inputs.length ? h("div.pistes", ...S.inputs.map((i) => {
    const el = h("div.piste", { "data-nom": i.nom },
      h("button.ib", { onclick: () => { vibre(); vite(() => { i.muet = !i.muet; majPiste(i); }, "SetInputMute", { inputName: i.nom, inputMuted: !i.muet }); } }),
      h("div", h("div.p-nom", h("b", i.nom), h("output", "")), h("div.niv", h("i")),
        h("input", { type: "range", min: 0, max: 1, step: 0.005, ariaLabel: "Volume " + i.nom, oninput: (e) => { i.mul = e.target.value ** 3; i.db = 20 * Math.log10(i.mul || 1e-9); majPiste(i, true); volume(i); }, onchange: () => { i.tient = false; } })));
    i.el = el; majPiste(i); return el;
  })) : h("p.note", "Aucune source sonore dans OBS."));
}
function majPiste(i, main) {
  if (!i.el) return;
  if (main) i.tient = true;
  i.el.classList.toggle("muet", i.muet);
  const b = $("button", i.el); b.replaceChildren(ico(i.muet ? "muet" : "son")); b.ariaLabel = (i.muet ? "Rétablir le son de " : "Couper ") + i.nom; b.ariaPressed = String(i.muet);
  $("output", i.el).textContent = i.muet ? "Coupé" : txtDb(i);
  if (!i.tient) $("input", i.el).value = Math.cbrt(i.mul);
}
async function volume(i) {
  if (i.envoi) return void (i.encore = true);
  i.envoi = true;
  do { i.encore = false; await fais("SetInputVolume", { inputName: i.nom, inputVolumeMul: Math.min(1, i.mul) }); } while (i.encore);
  i.envoi = false;
}

// ---------- direct ----------
async function sortie(nom, actif, start, stop, quoi) {
  if (actif) { if (await confirmer(`Arrêter ${quoi} ?`, nom === "live" ? "Les personnes qui regardent verront le direct se couper." : "Le fichier est enregistré sur la machine OBS.", "Arrêter", true)) fais(stop); }
  else if (nom !== "live" || (await confirmer("Lancer le direct ?", `La scène « ${S.prog} » part en diffusion tout de suite.`, "Lancer le direct"))) fais(start);
}
function rDirect() {
  const sel = (vals, v, f) => h("select", { onchange: (e) => f(e.target.value) }, ...vals.map((x) => h("option", { value: x, selected: x === v }, x)));
  const p = $("#p-direct");
  if (p.contains(document.activeElement) && /INPUT|SELECT/.test(document.activeElement.tagName)) return;
  p.replaceChildren(...[titre("Direct"),
    h("div.sorties",
      h("button.sortie" + (S.live ? ".on" : ""), { onclick: () => sortie("live", S.live, "StartStream", "StopStream", "le direct") }, h("b", S.live ? "Arrêter le direct" : "Lancer le direct")),
      h("button.sortie" + (S.rec ? ".on" : ""), { onclick: () => sortie("rec", S.rec, "StartRecord", "StopRecord", "l'enregistrement") }, h("b", S.rec ? "Arrêter l'enregistrement" : "Enregistrer")),
      S.rec && h("button.sec", { onclick: () => fais(S.rec.pause ? "ResumeRecord" : "PauseRecord") }, S.rec.pause ? "Reprendre l'enregistrement" : "Mettre en pause"),
      S.cam !== null && h("button.sec", { onclick: () => fais(S.cam ? "StopVirtualCam" : "StartVirtualCam") }, S.cam ? "Arrêter la caméra virtuelle" : "Caméra virtuelle"),
      S.tampon !== null && h("button.sec", { onclick: () => fais(S.tampon ? "SaveReplayBuffer" : "StartReplayBuffer") }, S.tampon ? "Garder le replay" : "Activer le replay")),
    h("label.champ", "Transition", sel(S.transitions.map((t) => t.transitionName), S.tr, (v) => fais("SetCurrentSceneTransition", { transitionName: v }))),
    h("label.champ", "Durée de la transition", sel(["0,3 s", "0,5 s", "1 s", "1,5 s", "2 s", "3 s"].concat([300, 500, 1000, 1500, 2000, 3000].includes(S.duree) ? [] : [S.duree / 1000 + " s"].map((x) => x.replace(".", ","))), String(S.duree / 1000).replace(".", ",") + " s",
      (v) => fais("SetCurrentSceneTransitionDuration", { transitionDuration: Math.round(parseFloat(v.replace(",", ".")) * 1000) }))),
    S.collections.length > 1 && h("label.champ", "Collection de scènes", sel(S.collections, S.collection, (v) => fais("SetCurrentSceneCollection", { sceneCollectionName: v }))),
    S.profils.length > 1 && h("label.champ", "Profil", sel(S.profils, S.profil, (v) => fais("SetCurrentProfile", { profileName: v }))),
    h("dl.stats", { id: "stats" })].filter(Boolean));
  rStats();
}
function rStats() {
  const s = S.stats, d = $("#stats");
  if (!s || !d) return;
  const l = [["Processeur", s.cpuUsage.toFixed(0) + " %"], ["Images par seconde", s.activeFps.toFixed(0)], ["Espace disque", (s.availableDiskSpace / 1024).toFixed(0) + " Go"]];
  if (S.live?.outputTotalFrames) l.push(["Images perdues", ((S.live.outputSkippedFrames / S.live.outputTotalFrames) * 100).toFixed(1).replace(".", ",") + " %"]);
  d.replaceChildren(...l.map(([a, b]) => h("div", h("dt", a), h("dd", b))));
}

// ---------- vie de l'app ----------
let verrouEcran;
async function eveil() { try { if (!document.hidden && pret && (!verrouEcran || verrouEcran.released)) verrouEcran = await navigator.wakeLock.request("screen"); } catch {} }
document.addEventListener("visibilitychange", () => {
  if (!M) return;
  if (!document.hidden) { if (Date.now() - M.vu > 6000 || M.ws?.readyState !== 1) M.ouvrir(); else if (pret) { chargerItems(); sorties(); } eveil(); }
  majNiveaux();
});
addEventListener("online", () => M?.ouvrir());
if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});

// ---------- tirer vers le bas pour actualiser ----------
const VERSION = "oregie-6"; // la même que CACHE dans sw.js
const tirette = h("div.tirette", { role: "status" });
document.body.append(tirette);
let tire = null, actualise = false;
const montrer = (d, txt) => { tirette.textContent = txt; tirette.style.transform = `translate(-50%, ${d}px)`; tirette.classList.toggle("vu", d > 0); };
async function actualiser() {
  actualise = true; montrer(64, "Actualisation…");
  try {
    // Nouvelle version en ligne : on recharge l'app. Sinon on relit OBS, sans perdre la main.
    const t = await (await fetch("/sw.js", { cache: "no-store", signal: AbortSignal.timeout?.(5000) })).text();
    const v = t.match(/CACHE = "([^"]+)"/)?.[1];
    if (v && v !== VERSION) { for (const k of await caches.keys()) await caches.delete(k); return location.reload(); }
  } catch {}
  if (M && pret) { await charger(); bulle("À jour"); } else M?.ouvrir();
  actualise = false; montrer(0, "");
}
addEventListener("touchstart", (e) => {
  tire = null;
  if (actualise || e.touches.length > 1 || F.open || e.target.closest("input,textarea,select,.calque.actif")) return;
  for (let n = e.target; n && n !== document.body; n = n.parentElement) if (n.scrollTop > 0) return; // seulement tout en haut d'une liste
  if (scrollY > 0) return;
  tire = { x: e.touches[0].clientX, y: e.touches[0].clientY, d: 0 };
}, { passive: true });
addEventListener("touchmove", (e) => {
  if (!tire) return;
  if (e.touches.length > 1) { tire = null; return montrer(0, ""); }
  const dy = e.touches[0].clientY - tire.y, dx = Math.abs(e.touches[0].clientX - tire.x);
  if (!tire.d && (dy < -6 || dx > Math.max(12, dy))) { tire = null; return; } // défilement normal
  if (dy < 14) return void (tire.d && montrer((tire.d = 0), ""));
  tire.d = dy;
  montrer(Math.min(64, dy * 0.45), dy > 130 ? "Relâche pour actualiser" : "Tire pour actualiser");
}, { passive: true });
for (const n of ["touchend", "touchcancel"]) addEventListener(n, (e) => {
  const d = tire?.d || 0; tire = null;
  if (!d) return;
  if (n === "touchend" && d > 130) { vibre(); actualiser(); } else montrer(0, "");
});

function demarrer() {
  navigator.storage?.persist?.().catch(() => {}); // demande au téléphone de ne jamais effacer le lien
  const m = location.hash.match(/#lier=(.+)/);
  if (m) { history.replaceState(null, "", location.pathname); if (lier(m[1])) return; }
  const a = Memo.get("active");
  if (a && machines().some((x) => x.code === a)) connecter(a); else accueil();
}
addEventListener("hashchange", () => location.hash.startsWith("#lier=") && demarrer());
demarrer();
})();
