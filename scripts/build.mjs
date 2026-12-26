// Prépare public/ : bibliothèques, polices, icônes et version « fichier » du panneau OBS. À relancer seulement après une modification.
import { copyFileSync, readFileSync, writeFileSync } from "node:fs";
const nm = "node_modules/", pub = "public/";
copyFileSync(nm + "jsqr/dist/jsQR.js", pub + "vendor/jsQR.js");
copyFileSync(nm + "qrcode-generator/dist/qrcode.js", pub + "vendor/qrcode.js");
copyFileSync(nm + "@fontsource/barlow/files/barlow-latin-400-normal.woff2", pub + "fonts/barlow-400.woff2");
copyFileSync(nm + "@fontsource/barlow/files/barlow-latin-600-normal.woff2", pub + "fonts/barlow-600.woff2");
copyFileSync(nm + "@fontsource/barlow-condensed/files/barlow-condensed-latin-600-normal.woff2", pub + "fonts/barlow-condensed-600.woff2");
const lire = (f) => readFileSync(pub + f, "utf8");
const js = (f) => "<script>\n" + lire(f).replaceAll("</script", "<\\/script") + "\n</script>";
let p = lire("obs.html")
  .replace('<link rel="stylesheet" href="obs.css">', () => "<style>\n" + lire("obs.css") + "</style>\n<script>window.REGIE_SERVEUR=\"__SERVEUR__\"</script>");
for (const f of ["vendor/qrcode.js", "shared.js", "obs.js"]) p = p.replace(`<script src="${f}"></script>`, () => js(f));
writeFileSync(pub + "dock-local.html", p);
