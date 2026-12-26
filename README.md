# Orégie View

Contrôle OBS à distance depuis un téléphone ou une tablette, même depuis un autre pays.

    Téléphone / tablette  <-- Internet -->  Relais (Cloudflare)  <-- Internet -->  Panneau dans OBS

La machine qui a OBS n'a aucun port à ouvrir : c'est son panneau qui appelle le relais.

## 1. Mettre le relais en ligne (une seule fois)

1. Le code est dans le dépôt GitHub `KNGPA/Oregie`.
2. Dans Cloudflare : **Workers**, **Créer**, **Importer un dépôt**, choisis ce dépôt, puis **Déployer**. Il n'y a rien à régler (commande de déploiement : `npx wrangler deploy`).
3. Garde l'adresse obtenue, du type `https://oregie.TON-COMPTE.workers.dev`.

Depuis un PC avec Node.js, on peut aussi faire `npm install`, puis `npx wrangler deploy`.

## 2. Installer dans OBS (une seule fois par machine)

Il faut OBS 28 ou plus récent.

1. **Outils > Paramètres du serveur WebSocket** : coche « Activer le serveur WebSocket », garde l'authentification, affiche les informations de connexion et copie le mot de passe.
2. **Docks > Docks de navigateur personnalisés** : nom `Orégie View`, adresse `https://oregie.TON-COMPTE.workers.dev/obs`, puis Appliquer.
3. Dans le panneau Orégie View, colle le mot de passe et clique « Connecter à OBS ». OBS et Internet doivent passer au vert.

Laisse ce panneau ouvert (il peut être rangé en onglet derrière un autre). Il se rouvre tout seul avec OBS.

Si OBS reste rouge alors que le mot de passe est bon : ouvre `https://oregie.TON-COMPTE.workers.dev/panneau-obs.html` dans un navigateur, enregistre le fichier sur le PC, et mets son chemin comme adresse du dock (`file:///C:/OregieView/panneau-obs.html`). Un nouveau code sera créé.

## 3. Installer sur le téléphone et la tablette

- **Android** : installe `OregieView.apk` (voir « Application Android »), ou ouvre l'adresse dans Chrome, puis « Installer l'app ».
- **iPhone / iPad** : ouvre l'adresse dans Safari, Partager, « Sur l'écran d'accueil ». Ouvre ensuite Orégie View **depuis son icône**, et seulement là, scanne le code.

Dans OBS, « Afficher le code » ; dans l'app, « Scanner le code ». C'est mémorisé des deux côtés.

## Avant de partir en voyage

- PC branché, mise en veille désactivée.
- OBS au démarrage de Windows : `Windows + R`, tape `shell:startup`, et glisse un raccourci d'OBS dans le dossier. Orégie View ne peut pas ouvrir OBS s'il est fermé.
- Fais un essai complet avec le téléphone en 4G, Wi-Fi coupé.

## Sécurité

- Le code de liaison donne le contrôle d'OBS. Ne le montre pas à l'antenne. Téléphone perdu : Réglages du panneau, « Délier tous les appareils ».
- Le relais ne reçoit que des empreintes du code, mais les commandes et les images du moniteur passent par lui (chiffrées pendant le transport, pas de bout en bout).
- Le mot de passe d'OBS reste sur la machine, et la clé de stream n'est pas lisible à distance.

## Application Android

Le dossier `android/` contient l'application. Elle affiche les écrans du relais et gère ce qui dépend du téléphone : caméra pour scanner, choix d'images, bouton Retour, écran toujours allumé. Quand le site est mis à jour, l'application l'est aussi, sans nouvel APK.

L'adresse du relais est dans `android/res/values/valeurs.xml`. Si elle change, il faut refaire l'APK avec `android/construire.sh`, avec la même clé de signature. Cette clé n'est pas dans le dépôt et ne doit jamais y être.

## Pour un développeur

`src/worker.js` : relais et images envoyées (Durable Object). `public/obs.*` : panneau OBS, avec la liste des commandes permises. `public/app.*` et `lien.js` : télécommande.
Après une modification de `public/obs.*` ou `shared.js` : `npm run prepare-fichiers`.
