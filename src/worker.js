// Orégie View : relais entre le panneau installé dans OBS (« host ») et les télécommandes (« client »).
// Une « salle » (Durable Object) par machine OBS. Le code secret ne passe jamais ici :
// seulement deux empreintes SHA-256 (l'adresse de la salle, et une preuve de connaissance du code).
import { DurableObject } from "cloudflare:workers";

const HEX32 = /^[0-9a-f]{32}$/;
const TYPES = ["image/png", "image/jpeg", "image/webp", "image/gif"];
const MAX_FILE = 8 * 1024 * 1024;
const MAX_ROOM = 300 * 1024 * 1024;
const CHUNK = 1024 * 1024;

const text = (msg, status) =>
  new Response(msg, { status, headers: { "content-type": "text/plain; charset=utf-8" } });

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    const p = url.pathname.split("/").filter(Boolean);

    // /ws/<salle>/<host|client> · /media/<salle> (envoi) · /m/<salle>/<id>[/raw] (affichage dans OBS)
    if (["ws", "media", "m"].includes(p[0])) {
      if (!HEX32.test(p[1] || "")) return text("Adresse invalide", 400);
      return env.ROOM.get(env.ROOM.idFromName(p[1])).fetch(req);
    }

    // Version « fichier » du panneau OBS, avec l'adresse de ce serveur déjà inscrite dedans.
    if (url.pathname === "/panneau-obs.html") {
      const page = await env.ASSETS.fetch(new URL("/dock-local.html", url));
      const html = (await page.text()).replace("__SERVEUR__", url.origin);
      return new Response(html, {
        headers: {
          "content-type": "text/html; charset=utf-8",
          "content-disposition": 'attachment; filename="panneau-obs.html"',
        },
      });
    }
    return env.ASSETS.fetch(req);
  },
};

export class Room extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.sql.exec(`CREATE TABLE IF NOT EXISTS conf (k TEXT PRIMARY KEY, v TEXT);
      CREATE TABLE IF NOT EXISTS media (id TEXT PRIMARY KEY, type TEXT, size INTEGER, used INTEGER);
      CREATE TABLE IF NOT EXISTS chunk (id TEXT, n INTEGER, data BLOB, PRIMARY KEY (id, n));`);
    // Réponse automatique, sans réveiller la salle.
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair("ping", "pong"));
  }

  proof() {
    return this.sql.exec("SELECT v FROM conf WHERE k='proof'").toArray()[0]?.v;
  }

  async fetch(req) {
    const p = new URL(req.url).pathname.split("/").filter(Boolean);
    if (p[0] === "ws") return this.join(req, p[2]);
    if (p[0] === "media") return this.upload(req, p[1]);
    return this.show(p[1], p[2], p[3]);
  }

  // ---------- connexions ----------
  join(req, role) {
    if (req.headers.get("Upgrade") !== "websocket") return text("WebSocket attendu", 426);
    if (role !== "host" && role !== "client") return text("Rôle inconnu", 400);
    const proof = (req.headers.get("Sec-WebSocket-Protocol") || "").trim();
    const [out, ws] = Object.values(new WebSocketPair());
    const reply = new Response(null, {
      status: 101, webSocket: out, headers: { "Sec-WebSocket-Protocol": proof },
    });
    const refuse = (code, why) => { ws.accept(); ws.close(code, why); return reply; };

    if (!HEX32.test(proof)) return refuse(4401, "preuve invalide");
    const known = this.proof();
    if (!known && role === "client") return refuse(4404, "machine inconnue");
    if (known && known !== proof) return refuse(4401, "code refusé");
    if (!known) this.sql.exec("INSERT INTO conf VALUES ('proof', ?)", proof);

    if (role === "host") {
      for (const old of this.ctx.getWebSockets("host")) old.close(4409, "remplacé");
      this.ctx.acceptWebSocket(ws, ["host"]);
      ws.serializeAttachment({ host: true });
      ws.send("!" + JSON.stringify({ clients: this.clients().map((c) => c.id) }));
      this.toClients(JSON.stringify({ r: "host", on: true }));
    } else {
      const id = crypto.randomUUID().slice(0, 8);
      this.ctx.acceptWebSocket(ws, ["client", "c:" + id]);
      ws.serializeAttachment({ id });
      const host = this.host();
      ws.send(JSON.stringify({ r: "host", on: !!host }));
      host?.send("!" + JSON.stringify({ join: id }));
    }
    return reply;
  }

  host() {
    return this.ctx.getWebSockets("host").filter((w) => w.readyState === 1).at(-1);
  }
  clients() {
    return this.ctx.getWebSockets("client")
      .filter((w) => w.readyState === 1)
      .map((ws) => ({ ws, id: ws.deserializeAttachment().id }));
  }
  toClients(msg) {
    for (const c of this.clients()) try { c.ws.send(msg); } catch {}
  }

  webSocketMessage(ws, msg) {
    if (typeof msg !== "string") return;
    const me = ws.deserializeAttachment();
    if (!me.host) return void this.host()?.send(me.id + "|" + msg);
    if (ws !== this.host()) return;
    const cut = msg.indexOf("|");
    const to = msg.slice(0, cut), body = msg.slice(cut + 1);
    if (to === "*") this.toClients(body);
    else for (const c of this.ctx.getWebSockets("c:" + to)) try { c.send(body); } catch {}
  }

  webSocketClose(ws, code) {
    const me = ws.deserializeAttachment();
    try { ws.close(code === 1005 || code === 1006 ? 1000 : code); } catch {}
    if (!me) return;
    if (!me.host) this.host()?.send("!" + JSON.stringify({ leave: me.id }));
    else if (!this.ctx.getWebSockets("host").some((w) => w !== ws && w.readyState === 1))
      this.toClients(JSON.stringify({ r: "host", on: false }));
  }
  webSocketError(ws) { this.webSocketClose(ws, 1011); }

  // ---------- images envoyées depuis le téléphone ----------
  async upload(req, room) {
    if (req.method !== "POST") return text("Méthode refusée", 405);
    if (!this.proof() || req.headers.get("authorization") !== this.proof()) return text("Code refusé", 401);
    const type = req.headers.get("content-type") || "";
    if (!TYPES.includes(type)) return text("Format d'image non pris en charge", 415);
    if (+req.headers.get("content-length") > MAX_FILE) return text("Image trop lourde (8 Mo maximum)", 413);
    const buf = await req.arrayBuffer();
    if (!buf.byteLength || buf.byteLength > MAX_FILE) return text("Image trop lourde (8 Mo maximum)", 413);

    // Au-delà de 300 Mo, les images affichées il y a le plus longtemps laissent la place.
    let total = this.sql.exec("SELECT COALESCE(SUM(size),0) s FROM media").one().s;
    for (const old of this.sql.exec("SELECT id,size FROM media ORDER BY used").toArray()) {
      if (total + buf.byteLength <= MAX_ROOM) break;
      this.sql.exec("DELETE FROM chunk WHERE id=?", old.id);
      this.sql.exec("DELETE FROM media WHERE id=?", old.id);
      total -= old.size;
    }
    const id = crypto.randomUUID().replaceAll("-", "");
    this.sql.exec("INSERT INTO media VALUES (?,?,?,?)", id, type, buf.byteLength, Date.now());
    for (let n = 0; n * CHUNK < buf.byteLength; n++)
      this.sql.exec("INSERT INTO chunk VALUES (?,?,?)", id, n, buf.slice(n * CHUNK, (n + 1) * CHUNK));
    return Response.json({ path: `/m/${room}/${id}` });
  }

  show(room, id, raw) {
    const m = this.sql.exec("SELECT type FROM media WHERE id=?", id || "").toArray()[0];
    if (!m) return text("Image introuvable", 404);
    if (raw !== "raw") {
      this.sql.exec("UPDATE media SET used=? WHERE id=?", Date.now(), id);
      return new Response(
        `<!doctype html><meta charset="utf-8"><style>html,body{margin:0;height:100%;background:transparent;overflow:hidden}img{width:100%;height:100%;object-fit:contain;display:block}</style><img src="/m/${room}/${id}/raw" alt="">`,
        { headers: { "content-type": "text/html; charset=utf-8" } });
    }
    const parts = this.sql.exec("SELECT data FROM chunk WHERE id=? ORDER BY n", id).toArray().map((r) => r.data);
    return new Response(new Blob(parts).stream(), {
      headers: {
        "content-type": m.type, "x-content-type-options": "nosniff",
        "cache-control": "public, max-age=31536000, immutable",
      },
    });
  }
}
