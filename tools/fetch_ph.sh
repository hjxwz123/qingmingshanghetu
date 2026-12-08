#!/bin/bash
# Download CC0 PBR textures from Poly Haven (diffuse, OpenGL normal, AO/rough/metal) at 1k
OUT=raw/ph
for id in "$@"; do
  J=$(curl -s -m 20 -A "qm-build/1.0" "https://api.polyhaven.com/files/$id")
  for kind in Diffuse nor_gl arm; do
    url=$(echo "$J" | python3 -c "import json,sys; d=json.load(sys.stdin); k='$kind'; print(d.get(k,{}).get('1k',{}).get('jpg',{}).get('url',''))")
    [ -z "$url" ] && { echo "no $kind for $id"; continue; }
    curl -s -m 60 -A "qm-build/1.0" -o "$OUT/${id}_${kind}.jpg" "$url"
  done
  echo "$id done"
done
