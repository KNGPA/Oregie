#!/bin/bash
# Fabrique OregieView.apk. Outils (Ubuntu/Debian) :
#   apt install default-jdk-headless aapt apksigner zipalign dalvik-exchange android-sdk-platform-23
# Clé : CLE=/chemin/oregie-view.jks CLE_MDP=... ./construire.sh
# La clé ne doit JAMAIS aller sur GitHub ; sans elle, impossible de publier une mise à jour qui s'installe par-dessus.
set -euo pipefail
cd "$(dirname "$0")"
: "${CLE:?Chemin de la clé manquant}" "${CLE_MDP:?Mot de passe de la clé manquant}"
SDK=/usr/lib/android-sdk/platforms/android-23/android.jar
T=$(mktemp -d); trap 'rm -rf "$T"' EXIT
mkdir -p "$T"/{gen,cls,stub}
aapt package -f -m -J "$T/gen" -M AndroidManifest.xml -S res -A assets -I "$SDK" -0 arsc -F "$T/base.apk"
javac -nowarn -source 8 -target 8 -encoding UTF-8 -bootclasspath "$SDK" -d "$T/stub" $(find stubs -name '*.java')
javac -nowarn -source 8 -target 8 -encoding UTF-8 -bootclasspath "$SDK" -cp "$T/stub" -d "$T/cls" $(find src "$T/gen" -name '*.java')
dalvik-exchange --dex --min-sdk-version=24 --output="$T/classes.dex" "$T/cls"
(cd "$T" && aapt add base.apk classes.dex >/dev/null)
zipalign -f 4 "$T/base.apk" "$T/aligne.apk"
apksigner sign --ks "$CLE" --ks-pass env:CLE_MDP --out OregieView.apk "$T/aligne.apk"
rm -f OregieView.apk.idsig
apksigner verify --verbose OregieView.apk
