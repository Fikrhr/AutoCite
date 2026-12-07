#!/usr/bin/env bash
# Membuat paket untuk diunggah ke Chrome Web Store: salinan extension/ tanpa field "key".
# Jalankan dari folder autocite:  bash store/build-store.sh
set -e
rm -rf store/dist && mkdir -p store/dist
cp -r extension store/dist/autocite
node -e '
const fs=require("fs"),p="store/dist/autocite/manifest.json",m=JSON.parse(fs.readFileSync(p));
delete m.key; fs.writeFileSync(p,JSON.stringify(m,null,2));'
(cd store/dist/autocite && zip -qr ../autocite-store.zip .)
echo "Siap diunggah: store/dist/autocite-store.zip"
