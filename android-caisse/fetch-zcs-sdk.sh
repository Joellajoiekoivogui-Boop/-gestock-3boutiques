#!/usr/bin/env bash
# Récupère le kit ZCS (SmartPos) depuis le paquet Flutter public « zcs_sdk_plugin » (pub.dev, licence MIT pour le code du paquet ;
# les fichiers .jar/.so sont ceux de ZCS). Pour un usage en production, demandez le kit officiel au vendeur ZCS.
set -euo pipefail
cd "$(dirname "$0")"
tmp=$(mktemp -d)
curl -fsSL -o "$tmp/pkg.tgz" https://pub.dev/api/archives/zcs_sdk_plugin-1.2.2.tar.gz
mkdir -p "$tmp/x" && tar xzf "$tmp/pkg.tgz" -C "$tmp/x"
mkdir -p app/libs app/src/main/jniLibs
cp "$tmp/x/android/libs/"*.jar app/libs/
cp -r "$tmp/x/android/src/main/jniLibs/"* app/src/main/jniLibs/
rm -rf "$tmp"
echo "Kit ZCS copié dans app/libs et app/src/main/jniLibs"
