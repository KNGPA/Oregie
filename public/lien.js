// Liaison avec une machine OBS à travers le relais : requêtes, événements, reconnexion automatique.
class Machine {
  constructor(code, sur) { this.code = code; this.sur = sur; this.attente = new Map(); this.n = 0; this.pause = 600; this.hote = false; this.obs = false; }

  async ouvrir() {
    clearTimeout(this.t); clearInterval(this.b);
    const g = (this.gen = (this.gen || 0) + 1);
    const vieux = this.ws; this.ws = null; vieux?.close();
    this.sur.etat("connexion");
    const { salle, preuve } = await Lien.cles(this.code);
    if (g !== this.gen) return;
    this.preuve = preuve; this.salle = salle;
    const ws = (this.ws = new WebSocket(`${location.origin.replace(/^http/, "ws")}/ws/${salle}/client`, preuve));
    this.vu = Date.now();
    this.t = setTimeout(() => { if (ws.readyState === 0) { this.sur.etat("coupe"); this.t = setTimeout(() => this.ouvrir(), 1500); } }, 10000); // réseau muet : ne pas attendre sans fin
    ws.onopen = () => {
      clearTimeout(this.t);
      this.pause = 600;
      this.battre();
      this.b = setInterval(() => this.battre(), 4000);
    };
    ws.onmessage = ({ data }) => {
      this.vu = Date.now();
      if (data === "pong") return;
      const m = JSON.parse(data);
      if (m.i !== undefined) {
        const a = this.attente.get(m.i);
        if (!a) return;
        this.attente.delete(m.i); clearTimeout(a.t);
        m.ok ? a.ok(m.d || {}) : a.ko(Object.assign(new Error(m.m || "Refusé par OBS"), { code: m.c }));
      } else if (m.e) this.sur.evenement(m.e, m.d || {});
      else if (m.t === "pong") this.sur.delai(Math.round(performance.now() - m.n));
      else if (m.t === "niv") this.sur.niveaux(m.l);
      else if (m.t === "revoque") { this.fermer(); this.sur.etat("revoque"); }
      else if (m.r === "host") { if (m.on) { this.dire({ t: "salut", nom: this.sur.monNom }); return; } this.hote = this.obs = false; this.vider(); this.sur.etat("absent"); }
      else if (m.t === "bonjour") {
        this.hote = true; this.obs = m.obs;
        this.sur.nom(m.nom);
        this.sur.etat(m.obs ? "pret" : "sansobs", m);
      } else if (m.t === "ouvert") {
        this.sur.ouvert(m);
      }
    };
    ws.onclose = ({ code }) => {
      if (ws !== this.ws) return;
      clearInterval(this.b); this.vider(); this.hote = this.obs = false;
      if (code === 4404) return this.sur.etat("inconnue");
      if (code === 4401) return this.sur.etat("revoque");
      this.sur.etat("coupe");
      this.t = setTimeout(() => this.ouvrir(), this.pause);
      this.pause = Math.min(this.pause * 1.6, 8000);
    };
  }
  battre() {
    if (Date.now() - this.vu > 13000) return this.ouvrir();
    if (this.ws?.readyState !== 1) return;
    if (this.hote) this.dire({ t: "ping", n: performance.now() }); else this.ws.send("ping");
  }
  dire(o) { if (this.ws?.readyState === 1) this.ws.send(JSON.stringify(o)); }
  // Appelle une commande OBS et attend sa réponse.
  q(nom, d) {
    return new Promise((ok, ko) => {
      if (this.ws?.readyState !== 1 || !this.obs) return ko(new Error("Pas de liaison avec OBS"));
      const i = ++this.n;
      const t = setTimeout(() => { this.attente.delete(i); ko(new Error("OBS n'a pas répondu à temps")); }, 12000);
      this.attente.set(i, { ok, ko, t });
      this.dire({ i, q: nom, d });
    });
  }
  vider() { for (const a of this.attente.values()) { clearTimeout(a.t); a.ko(new Error("Liaison coupée")); } this.attente.clear(); }
  fermer() { this.gen++; clearTimeout(this.t); clearInterval(this.b); const w = this.ws; this.ws = null; w?.close(); this.vider(); }
}
