# Orégie View

Contrôle OBS à distance depuis un téléphone ou une tablette, même depuis un autre pays.

    Téléphone / tablette  <-- Internet -->  Relais (Cloudflare)  <-- Internet -->  Orégie View sur le PC  -->  OBS

Le PC n'a aucun port à ouvrir : c'est lui qui appelle le relais.

Quand le réseau le permet, l'app et le PC se relient ensuite directement (WebRTC, chiffré) : l'app affiche alors « direct » à côté du délai. Sinon, tout passe par le relais.

## 1. Mettre le relais en ligne (une seule fois)

1. Le code est dans le dépôt GitHub `KNGPA/Oregie`.
2. Dans Cloudflare : **Workers**, **Créer**, **Importer un dépôt**, choisis ce dépôt, puis **Déployer**. Il n'y a rien à régler (commande de déploiement : `npx wrangler deploy`).
3. Garde l'adresse obtenue, du type `https://oregie.TON-COMPTE.workers.dev`.

Depuis un PC avec Node.js, on peut aussi faire `npm install`, puis `npx wrangler deploy`.

## 2. Installer sur le PC (une seule fois)

Il faut Windows 10 ou 11 et OBS 28 ou plus récent.

1. Télécharge `OregieView.exe` sur `https://ADRESSE-DU-RELAIS/telecharger` et lance-le. Le programme se copie dans ton dossier utilisateur, sans droits administrateur, et démarrera avec Windows. Il n'est pas signé : si Windows affiche un avertissement, « Informations complémentaires », puis « Exécuter quand même ».
2. Une page de réglages s'ouvre (`http://127.0.0.1:4466`, visible seulement sur ce PC). Orégie View lit lui-même le mot de passe du serveur WebSocket dans les réglages d'OBS. Si l'accès est éteint, ferme OBS et clique « Activer l'accès dans OBS ».
3. Ferme la page. Tout continue en arrière-plan. Pour la retrouver : menu Démarrer, « Orégie View ».

Le lien ne change plus, même après un redémarrage, jusqu'à « Réinitialiser le lien » (PC) ou « Délier » (app). Pour mettre à jour, lance simplement le nouvel `OregieView.exe` : le lien est conservé.

Sur Mac ou Linux, on peut encore utiliser l'ancien panneau : dans OBS, **Docks > Docks de navigateur personnalisés**, adresse `https://ADRESSE-DU-RELAIS/obs`. Il doit rester ouvert dans OBS.

## 3. Installer sur le téléphone et la tablette

- **Android** : télécharge `OregieView.apk` sur `https://ADRESSE-DU-RELAIS/telecharger`, ou ouvre l'adresse dans Chrome, puis « Installer l'app ».
- **iPhone / iPad** : ouvre l'adresse dans Safari, Partager, « Sur l'écran d'accueil ». Ouvre ensuite Orégie View **depuis son icône**, et seulement là, scanne le code.

Sur le PC, « Afficher le code » ; dans l'app, « Scanner le code ». C'est mémorisé des deux côtés.

## Avant de partir en voyage

- PC branché, option « Garder le PC éveillé » activée dans Orégie View.
- La session Windows doit être ouverte : après un redémarrage, Orégie View ne démarre qu'une fois la session ouverte.
- OBS peut rester fermé : le bouton « Ouvrir OBS » de l'app le lance.
- Fais un essai complet avec le téléphone en 4G, Wi-Fi coupé.

## Sécurité

- Le code de liaison donne le contrôle d'OBS. Ne le montre pas à l'antenne. Téléphone perdu : sur le PC, « Réinitialiser le lien ».
- Le relais ne reçoit que des empreintes du code, mais les commandes et les images du moniteur passent par lui (chiffrées pendant le transport, pas de bout en bout).
- Le mot de passe d'OBS reste sur la machine, et la clé de stream n'est pas lisible à distance.

## Application Android

Le dossier `android/` contient l'application. Elle affiche les écrans du relais et gère ce qui dépend du téléphone : caméra pour scanner, choix d'images, bouton Retour, écran toujours allumé. Quand le site est mis à jour, l'application l'est aussi, sans nouvel APK.

L'adresse du relais est dans `android/res/values/valeurs.xml`. Si elle change, il faut refaire l'APK avec `android/construire.sh`, avec la même clé de signature. Cette clé n'est pas dans le dépôt et ne doit jamais y être.

## Pour un développeur

Après avoir refait l'exe ou l'APK, copie-le dans `public/fichiers/` pour la page de téléchargement.

`pc/` : programme Windows (Go), `pc/construire.sh` pour le fabriquer. `src/worker.js` : relais et images envoyées (Durable Object). `public/obs.*` : panneau OBS, avec la liste des commandes permises. `public/app.*` et `lien.js` : télécommande.
Après une modification de `public/obs.*` ou `shared.js` : `npm run prepare-fichiers`.
