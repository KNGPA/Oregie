// Panneau installé dans OBS : relie le serveur WebSocket local d'OBS au relais Internet.
(() => {
  const $ = (id) => document.getElementById(id);
  const local = location.protocol === "file:";
  const SERVEUR = local ? (window.REGIE_SERVEUR || "") : location.origin;

  // Seules ces commandes sont acceptées à distance (la clé de stream, par exemple, n'est jamais lisible).
  const PERMIS = new Set(`GetVersion GetStats GetSceneCollectionList SetCurrentSceneCollection GetProfileList SetCurrentProfile
    GetVideoSettings GetSourceScreenshot GetSceneList CreateScene RemoveScene SetSceneName SetCurrentProgramScene SetCurrentPreviewScene
    GetInputList GetInputKindList CreateInput RemoveInput SetInputName GetInputSettings SetInputSettings GetInputPropertiesListPropertyItems
    GetInputMute SetInputMute GetInputVolume SetInputVolume GetSceneTransitionList SetCurrentSceneTransition SetCurrentSceneTransitionDuration
    TriggerStudioModeTransition GetSceneItemList CreateSceneItem RemoveSceneItem DuplicateSceneItem GetSceneItemTransform SetSceneItemTransform
    SetSceneItemEnabled SetSceneItemLocked SetSceneItemIndex GetVirtualCamStatus StartVirtualCam StopVirtualCam GetReplayBufferStatus
    StartReplayBuffer StopReplayBuffer SaveReplayBuffer GetStreamStatus StartStream StopStream GetRecordStatus StartRecord StopRecord
    PauseRecord ResumeRecord GetStudioModeEnabled SetStudioModeEnabled GetMediaInputStatus TriggerMediaInputAction`.split(/\s+/));

  let code = Memo.get("code") || Lien.nouveau();
  Memo.set("code", code);
  let nom = Memo.get("nom", "Mon OBS");
  let obs, net, obsPret = false, pause = 1000, pauseObs = 1500, gen = 0;
  const appareils = new Map(); // id -> { nom, niveaux }

  const etat = (id, cls, txt) => { $(id).className = cls; $(id).querySelector("b").textContent = txt; };
  const envoyer = (a, o) => { if (net?.readyState === 1) net.send(a + "|" + JSON.stringify(o)); };
  const tous = (o) => { if (appareils.size) envoyer("*", o); };
  const bonjour = () => ({ t: "bonjour", nom, obs: obsPret });

  // ---------- côté OBS ----------
  const EVENTS = 2047 | (1 << 19); // événements courants + déplacements d'éléments
  const NIVEAUX = 1 << 16;
  const veutNiveaux = () => [...appareils.values()].some((a) => a.niveaux);
  const abonnement = () => EVENTS | (veutNiveaux() ? NIVEAUX : 0);
  let abonne = 0;
  function reabonner() {
    if (obsPret && abonne !== abonnement()) obs.send(JSON.stringify({ op: 3, d: { eventSubscriptions: (abonne = abonnement()) } }));
  }
  async function sha(s) {
    const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
    return btoa(String.fromCharCode(...new Uint8Array(d)));
  }

  function ouvrirObs() {
    clearTimeout(ouvrirObs.t);
    const ws = (obs = new WebSocket(`ws://127.0.0.1:${Memo.get("port", 4455)}`));
    etat("e-obs", "", "connexion…");
    ws.onmessage = async ({ data }) => {
      const { op, d } = JSON.parse(data);
      if (op === 0) {
        const id = { rpcVersion: 1, eventSubscriptions: (abonne = abonnement()) };
        if (d.authentication) {
          const s = await sha(Memo.get("mdp", "") + d.authentication.salt);
          id.authentication = await sha(s + d.authentication.challenge);
        }
        ws.send(JSON.stringify({ op: 1, d: id }));
      } else if (op === 2) {
        if (obsPret) return;
        obsPret = true; pauseObs = 1500;
        etat("e-obs", "ok", "connecté");
        $("f-obs").hidden = true; $("liaison").hidden = false; $("err").textContent = "";
        tous(bonjour());
        reabonner();
      } else if (op === 5) evenement(d);
      else if (op === 7) {
        const cut = d.requestId.indexOf("|");
        envoyer(d.requestId.slice(0, cut), {
          i: +d.requestId.slice(cut + 1), ok: d.requestStatus.result, d: d.responseData, c: d.requestStatus.code, m: d.requestStatus.comment,
        });
      }
    };
    ws.onclose = ({ code: c }) => {
      if (ws !== obs) return;
      const avant = obsPret;
      obsPret = false;
      if (avant) tous(bonjour());
      const refus = c === 4009;
      etat("e-obs", "ko", refus ? "mot de passe refusé" : "non connecté");
      $("f-obs").hidden = false;
      if (refus) $("err").textContent = Memo.get("mdp") ? "OBS refuse ce mot de passe. Recopie-le depuis OBS." : "OBS demande son mot de passe.";
      else if (Memo.get("essai")) { $("err").textContent = "OBS ne répond pas. Vérifie que le serveur WebSocket est activé et que le port est le bon."; $("secours").hidden = local; }
      if (!refus) { ouvrirObs.t = setTimeout(ouvrirObs, pauseObs); pauseObs = Math.min(pauseObs * 1.5, 10000); }
    };
  }

  // Déplacements et niveaux arrivent jusqu'à 60 fois par seconde : on les regroupe avant Internet.
  const deplaces = new Map();
  let niveaux = {}, dernierNiveau = 0;
  function evenement({ eventType: e, eventData: d }) {
    if (e === "InputVolumeMeters") {
      for (const i of d.inputs) {
        const pic = Math.max(0, ...i.inputLevelsMul.map((c) => c[1]));
        niveaux[i.inputName] = Math.max(niveaux[i.inputName] || 0, pic);
      }
      const now = performance.now();
      if (now - dernierNiveau < 200) return;
      dernierNiveau = now;
      const l = {};
      for (const n in niveaux) l[n] = niveaux[n] > 0.00001 ? Math.round(20 * Math.log10(niveaux[n])) : -100;
      for (const [id, a] of appareils) if (a.niveaux) envoyer(id, { t: "niv", l });
      niveaux = {};
    } else if (e === "SceneItemTransformChanged") {
      if (!deplaces.size) setTimeout(() => {
        for (const x of deplaces.values()) tous({ e, d: x });
        deplaces.clear();
      }, 150);
      deplaces.set(d.sceneName + "/" + d.sceneItemId, d);
    } else tous({ e, d });
  }

  // ---------- côté Internet ----------
  async function ouvrirNet() {
    clearTimeout(ouvrirNet.t);
    const g = ++gen;
    const vieux = net; net = null; vieux?.close();
    if (!SERVEUR) return etat("e-net", "ko", "adresse manquante");
    etat("e-net", "", "connexion…");
    const { salle, preuve } = await Lien.cles(code);
    if (g !== gen) return;
    const ws = (net = new WebSocket(`${SERVEUR.replace(/^http/, "ws")}/ws/${salle}/host`, preuve));
    let vu = Date.now();
    const battement = setInterval(() => {
      if (Date.now() - vu > 35000) ouvrirNet(); else if (ws.readyState === 1) ws.send("ping");
    }, 12000);
    ws.onopen = () => { pause = 1000; etat("e-net", "ok", "connecté"); };
    ws.onmessage = ({ data }) => {
      vu = Date.now();
      if (data === "pong") return;
      if (data[0] === "!") return salon(JSON.parse(data.slice(1)));
      const cut = data.indexOf("|");
      let m; try { m = JSON.parse(data.slice(cut + 1)); } catch { return; }
      recevoir(data.slice(0, cut), m);
    };
    let fini = false;
    ws.onclose = ({ code: c }) => {
      clearInterval(battement);
      if (fini || ws !== net) return;
      fini = true;
      appareils.clear(); compter(); reabonner();
      if (c === 4409) return etat("e-net", "ko", "panneau ouvert ailleurs");
      if (c === 4401) return etat("e-net", "ko", "code refusé");
      etat("e-net", "ko", "reconnexion…");
      ouvrirNet.t = setTimeout(ouvrirNet, pause); pause = Math.min(pause * 1.7, 15000);
    };
  }
  addEventListener("online", ouvrirNet);

  function salon(m) {
    if (m.clients) { appareils.clear(); for (const id of m.clients) appareils.set(id, {}); tous(bonjour()); }
    if (m.join) { appareils.set(m.join, {}); envoyer(m.join, bonjour()); }
    if (m.leave) appareils.delete(m.leave);
    compter(); reabonner();
  }
  function compter() {
    const noms = [...appareils.values()].map((a) => a.nom || "appareil");
    etat("e-tel", noms.length ? "ok" : "off", noms.length ? noms.join(", ") : "aucune");
  }

  function recevoir(de, m) {
    const a = appareils.get(de);
    if (!a) return;
    if (m.t === "ping") return envoyer(de, { t: "pong", n: m.n });
    if (m.t === "salut") { a.nom = String(m.nom || "").slice(0, 30); return compter(); }
    if (m.t === "niv") { a.niveaux = !!m.on; return reabonner(); }
    if (!m.q) return;
    if (!PERMIS.has(m.q)) return envoyer(de, { i: m.i, ok: false, m: "Commande non autorisée" });
    if (!obsPret) return envoyer(de, { i: m.i, ok: false, m: "OBS n'est pas connecté" });
    const d = m.d || {};
    if (m.q === "GetSourceScreenshot") d.imageWidth = Math.min(d.imageWidth || 480, 1280);
    obs.send(JSON.stringify({ op: 6, d: { requestType: m.q, requestId: de + "|" + m.i, requestData: d } }));
  }

  // ---------- interface ----------
  function dessinerCode() {
    const q = qrcode(0, "M");
    q.addData(`${SERVEUR}/#lier=${code}`);
    q.make();
    $("qr").innerHTML = q.createSvgTag({ cellSize: 4, margin: 0, scalable: true });
    $("code").textContent = Lien.joli(code);
  }
  $("voir").onclick = () => {
    const z = $("code-zone");
    z.hidden = !z.hidden;
    $("voir").textContent = z.hidden ? "Afficher le code" : "Masquer le code";
  };
  $("f-obs").onsubmit = (e) => {
    e.preventDefault();
    Memo.set("mdp", $("mdp").value); Memo.set("port", parseInt($("port").value) || 4455); Memo.set("essai", true);
    const v = obs; obs = null; obsPret = false; v?.close();
    $("err").textContent = "";
    ouvrirObs();
  };
  $("reglage-obs").onclick = () => { $("f-obs").hidden = !$("f-obs").hidden; };
  $("nom").value = nom;
  $("nom").onchange = () => { nom = $("nom").value.trim() || "Mon OBS"; Memo.set("nom", nom); tous(bonjour()); };
  let sur = 0;
  $("revoquer").onclick = () => {
    const b = $("revoquer");
    if (!sur) { b.textContent = "Confirmer : tous devront rescanner"; sur = setTimeout(() => { sur = 0; b.textContent = "Délier tous les appareils"; }, 4000); return; }
    clearTimeout(sur); sur = 0; b.textContent = "Délier tous les appareils";
    tous({ t: "revoque" });
    code = Lien.nouveau(); Memo.set("code", code);
    setTimeout(() => { appareils.clear(); compter(); dessinerCode(); ouvrirNet(); }, 300);
  };
  $("port").value = Memo.get("port", 4455);
  dessinerCode(); compter(); ouvrirObs(); ouvrirNet();
})();
