#!/usr/bin/env bash
# =============================================================================
# check_design.sh - pagar design system Bookinaja mobile.
#
# Tujuan: seluruh app pakai TOKEN (BK.* / BKText.*) dari lib/theme.dart, supaya
# ganti tema/warna/bentuk cukup di satu tempat.
#
#   WARNA  (strict) : `Color(0x…)` literal DILARANG di lib/ (kecuali theme.dart).
#                     Pakai token BK.*. Kalau memang one-off sah (brand, scrim,
#                     permukaan gelap), beri penanda `// design-ok: <alasan>` di
#                     baris itu.
#   RADIUS (warn)   : `circular(<angka>)` literal → sebaiknya BK.rSm/r14/... .
#   TEKS   (warn)   : `TextStyle(fontSize:` inline → sebaiknya BKText.* .
#
# Exit 1 hanya bila ada pelanggaran WARNA. Jalankan dari mobile/bookinaja/.
#   ./tool/check_design.sh
# =============================================================================
set -euo pipefail
cd "$(dirname "$0")/.."
LIB="lib"

# --- WARNA (strict) ----------------------------------------------------------
color_viol=$(grep -rn --include='*.dart' 'Color(0x' "$LIB" \
  | grep -v 'lib/theme.dart' \
  | grep -v 'design-ok' || true)

# --- RADIUS (warn) -----------------------------------------------------------
radius_n=$(grep -rhoE 'circular\([0-9]+' --include='*.dart' "$LIB" \
  | grep -v 'lib/theme.dart' | wc -l | tr -d ' ')

# --- TEKS (warn) -------------------------------------------------------------
text_n=$(grep -rl --include='*.dart' 'TextStyle(fontSize' "$LIB" \
  | grep -v 'lib/theme.dart' \
  | xargs grep -c 'TextStyle(fontSize' 2>/dev/null | awk -F: '{s+=$2} END{print s+0}')

echo "── Design guard ──────────────────────────────────────────────"
printf "  radius literal  : %s  (warn - target BK.r*)\n" "$radius_n"
printf "  TextStyle inline: %s  (warn - target BKText.*)\n" "$text_n"

if [ -n "$color_viol" ]; then
  cviol_n=$(printf '%s\n' "$color_viol" | wc -l | tr -d ' ')
  printf "  warna mentah    : %s  \033[31m(GAGAL)\033[0m\n" "$cviol_n"
  echo "──────────────────────────────────────────────────────────────"
  echo "Color(0x…) tanpa token & tanpa // design-ok:"
  printf '%s\n' "$color_viol"
  echo
  echo "Perbaiki: pakai token BK.* dari lib/theme.dart, atau bila one-off sah"
  echo "tambahkan '// design-ok: <alasan>' di baris tsb."
  exit 1
fi

printf "  warna mentah    : 0  \033[32m(OK)\033[0m\n"
echo "──────────────────────────────────────────────────────────────"
echo "OK - tidak ada warna mentah tak-bertoken."
