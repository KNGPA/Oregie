// Code de liaison : 16 caractères sans ambiguïté (80 bits). Seules ses empreintes quittent l'appareil.
const ALPHA = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
const Lien = {
  nouveau() {
    return Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => ALPHA[b & 31]).join("");
  },
  // Accepte minuscules, tirets, espaces, et corrige O→0, I/L→1.
  lire(s) {
    const c = String(s).toUpperCase().replace(/[^0-9A-Z]/g, "").replace(/O/g, "0").replace(/[IL]/g, "1");
    return c.length === 16 && [...c].every((x) => ALPHA.includes(x)) ? c : null;
  },
  joli: (c) => c.match(/.{4}/g).join("-"),
  async cles(code) {
    const h = async (s) => {
      const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
      return Array.from(new Uint8Array(d), (b) => b.toString(16).padStart(2, "0")).join("").slice(0, 32);
    };
    return { salle: await h("regie-salle:" + code), preuve: await h("regie-preuve:" + code) };
  },
};
// Stockage local tolérant (certaines navigations privées le refusent).
const Memo = {
  get(k, d) { try { const v = localStorage.getItem("oregie." + k); return v === null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem("oregie." + k, JSON.stringify(v)); } catch {} },
};
