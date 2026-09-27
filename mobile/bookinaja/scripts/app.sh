#!/usr/bin/env bash
# Run / build aplikasi mobile Bookinaja untuk STAGING atau PRODUCTION.
#
#   staging -> API https://dev-api.bookinaja.com/api/v1 , link dev.bookinaja.com
#   prod    -> API https://bookinaja.com/api/v1         , link bookinaja.com
#
# Pemakaian:
#   ./scripts/app.sh <run|apk|aab|ios> <staging|prod>
# Contoh:
#   ./scripts/app.sh run staging      # jalankan di device (debug) -> staging
#   ./scripts/app.sh apk staging      # APK release -> staging
#   ./scripts/app.sh aab prod         # App Bundle release (Play) -> prod
set -euo pipefail

ACTION="${1:-}"
ENVN="${2:-}"

case "$ACTION" in run|apk|aab|ios) ;; *)
  echo "action harus: run | apk | aab | ios" >&2; exit 1;; esac
case "$ENVN" in staging|prod) ;; *)
  echo "env harus: staging | prod" >&2; exit 1;; esac

# Jalankan dari root proyek Flutter (folder pubspec.yaml).
cd "$(dirname "$0")/.."

# Lokasi flutter: PATH dulu, fallback ke /d/src/flutter/bin.
FLUTTER="$(command -v flutter || true)"
[ -z "$FLUTTER" ] && FLUTTER="/d/src/flutter/bin/flutter"
[ -x "$FLUTTER" ] || { echo "flutter tidak ditemukan (PATH / /d/src/flutter/bin)" >&2; exit 1; }

if [ "$ENVN" = "staging" ]; then
  API_BASE="https://dev-api.bookinaja.com/api/v1"
  LINK_HOST="dev.bookinaja.com"
else
  API_BASE="https://bookinaja.com/api/v1"
  LINK_HOST="bookinaja.com"
fi

DEFINES=(--dart-define=API_BASE_URL="$API_BASE" --dart-define=LINK_HOST="$LINK_HOST")

echo "== Bookinaja mobile =="
echo "  action : $ACTION"
echo "  env    : $ENVN"
echo "  api    : $API_BASE"
echo "  link   : $LINK_HOST"
echo

case "$ACTION" in
  run) "$FLUTTER" run "${DEFINES[@]}" ;;
  apk) "$FLUTTER" build apk --release "${DEFINES[@]}"
       echo "APK: build/app/outputs/flutter-apk/app-release.apk" ;;
  aab) "$FLUTTER" build appbundle --release "${DEFINES[@]}"
       echo "AAB: build/app/outputs/bundle/release/app-release.aab" ;;
  ios) "$FLUTTER" build ios --release --no-codesign "${DEFINES[@]}" ;;
esac
