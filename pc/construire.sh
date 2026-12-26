#!/bin/bash
# Fabrique OregieView.exe depuis Linux. Il faut Go et binutils-mingw-w64-x86-64.
# La première fois : go mod tidy (télécharge les bibliothèques WebSocket et WebRTC).
set -euo pipefail
cd "$(dirname "$0")"
x86_64-w64-mingw32-windres --preprocessor=cat -O coff -o ressources_windows_amd64.syso oregie.rc
GOOS=windows GOARCH=amd64 CGO_ENABLED=0 go build -trimpath -ldflags "-H windowsgui" -o OregieView.exe .
ls -l OregieView.exe
