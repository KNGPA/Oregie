const $ = (id) => document.getElementById(id);
const MOTS = { connecte: ["ok", "connecté"], ferme: ["off", "fermé"], muet: ["", "démarrage…"], desactive: ["ko", "accès éteint"], refuse: ["ko", "mot de passe refusé"], inconnu: ["ko", "à relier"] };
let code = "", premier = true;
const poser = (id, [cls, txt]) => { $(id).className = cls; $(id).querySelector("b").textContent = txt; };

async function faire(o) {
  $("err").textContent = "";
  try {
    const r = await (await fetch("/api/faire", { method: "POST", headers: { "X-Oregie": "1" }, body: JSON.stringify(o) })).json();
    if (!r.ok) $("err").textContent = r.m;
    return r.ok;
  } catch { return false; }
}
async function voir() {
  let e;
  try { e = await (await fetch("/api/etat")).json(); } catch {
    poser("e-obs", ["off", "–"]); poser("e-net", ["ko", "Orégie View est arrêté"]); poser("e-tel", ["off", "–"]); $("phrase").textContent = ""; return;
  }
  poser("e-obs", MOTS[e.obs] || ["", e.obs]);
  poser("e-net", e.internet ? ["ok", "connecté"] : ["ko", "reconnexion…"]);
  poser("e-tel", e.appareils.length ? ["ok", e.appareils.join(", ")] : ["off", "aucune en ce moment"]);
  $("phrase").textContent = e.internet ? "Prêt : ce PC est joignable à distance." : "En attente d'Internet.";
  $("s-ferme").hidden = !(e.obs === "ferme" && e.peutOuvrir);
  $("s-desactive").hidden = e.obs !== "desactive";
  $("f-mdp").hidden = !["refuse", "inconnu"].includes(e.obs);
  $("t-mdp").textContent = e.obs === "refuse" ? "OBS refuse le mot de passe. Recopie-le depuis OBS : Outils, Paramètres du serveur WebSocket, Afficher les informations de connexion."
    : "Dans OBS : Outils, Paramètres du serveur WebSocket. Coche « Activer », puis copie ici le mot de passe.";
  if (e.code !== code) {
    code = e.code;
    const q = qrcode(0, "M"); q.addData(`${e.serveur}/#lier=${code}`); q.make();
    $("qr").innerHTML = q.createSvgTag({ cellSize: 4, margin: 0, scalable: true });
    $("code").textContent = code.match(/.{4}/g).join("-");
  }
  if (premier) { premier = false; $("nom").value = e.nom; $("auto").checked = e.auto; $("eveil").checked = e.eveil; $("version").textContent = "Version " + e.version + "."; }
}
$("voir").onclick = () => { $("zone").hidden = !$("zone").hidden; $("voir").textContent = $("zone").hidden ? "Afficher le code" : "Masquer le code"; };
$("f-mdp").onsubmit = async (e) => { e.preventDefault(); await faire({ a: "mdp", mdp: $("mdp").value, port: parseInt($("port").value) || 4455 }); setTimeout(voir, 700); };
$("nom").onchange = () => faire({ a: "nom", nom: $("nom").value });
for (const k of ["auto", "eveil"]) $(k).onchange = () => faire({ a: k, on: $(k).checked });
document.querySelectorAll("[data-a]").forEach((b) => {
  const txt = b.textContent; let sur = 0;
  b.onclick = async () => {
    if (b.dataset.sur && !sur) { b.textContent = b.dataset.sur; sur = setTimeout(() => { sur = 0; b.textContent = txt; }, 4000); return; }
    clearTimeout(sur); sur = 0; b.textContent = txt;
    await faire({ a: b.dataset.a }); setTimeout(voir, 500);
  };
});
voir(); setInterval(voir, 1500);
