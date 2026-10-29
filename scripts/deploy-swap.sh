#!/usr/bin/env bash
# =============================================================================
# deploy-swap.sh — Zero-downtime blue-green swap untuk Bookinaja
#
# Alur:
#   1. Deteksi slot yang sedang LIVE dari file penunjuk nginx (sumber kebenaran).
#   2. Target = slot lawan (yang nganggur). Build + start container baru di slot
#      itu. Slot lama TETAP melayani (user tidak terganggu).
#   3. Tunggu health container baru SEHAT (endpoint /health/ready yang beneran
#      cek Postgres+Redis, bukan /healthz statis).
#   4. Health OK  -> flip penunjuk nginx ke port baru + `nginx -s reload`
#                    (reload = zero-drop), drain sebentar, lalu matikan slot lama.
#      Health GAGAL-> batal flip, matikan slot baru = auto-rollback, nginx tetap
#                     menunjuk slot lama. User tidak pernah kena 502.
#
# Prasyarat: migrasi WAJIB backward-compatible (expand/contract), karena sesaat
# ada 2 versi app hidup bareng dan migrasi jalan saat boot.
# =============================================================================
set -euo pipefail

APP_DIR="${APP_DIR:-$HOME/bookinaja}"
ACTIVE_BE="/etc/nginx/bookinaja_active_be.conf"
ACTIVE_FE="/etc/nginx/bookinaja_active_fe.conf"
HEALTH_RETRIES="${HEALTH_RETRIES:-40}"   # 40 x 2s = maks ~80s tunggu sehat
HEALTH_INTERVAL="${HEALTH_INTERVAL:-2}"
DRAIN_SECONDS="${DRAIN_SECONDS:-8}"      # beri waktu koneksi in-flight (WS/req) selesai
DC="sudo docker compose"

cd "$APP_DIR"

# --- 1. Tentukan slot live sekarang dari penunjuk nginx -----------------------
# Baca port backend aktif; 8081 => blue live, selain itu => green live.
CUR_BE_PORT="$(grep -oE '[0-9]+' "$ACTIVE_BE" 2>/dev/null | tail -1 || true)"
if [ "$CUR_BE_PORT" = "8082" ]; then
  CURRENT="green"; NEW="blue";  NEW_BE=8081; NEW_FE=3001
else
  # default / first-run: anggap live = blue (port 8081), deploy ke green
  CURRENT="blue";  NEW="green"; NEW_BE=8082; NEW_FE=3002
fi
echo ">> LIVE saat ini: $CURRENT (be:$CUR_BE_PORT) -> deploy ke slot: $NEW (be:$NEW_BE fe:$NEW_FE)"

# --- 2. Build + start slot nganggur (slot lama tetap melayani) -----------------
echo ">> Build image slot $NEW ..."
if ! $DC --profile "$NEW" build; then
  echo "!! Build pertama gagal. Bersihkan cache BuildKit yang rusak lalu coba sekali lagi tanpa cache ..."
  # BuildKit sesekali meninggalkan metadata snapshot tanpa layer aktif
  # ("failed to stat active key ... snapshot ... does not exist"). Cache build
  # aman dibuang karena image/container yang sedang LIVE tidak ikut terhapus.
  sudo docker builder prune -af || true
  $DC --profile "$NEW" build --no-cache
fi

echo ">> Start container slot $NEW ..."
$DC --profile "$NEW" up -d --no-deps --force-recreate "backend_$NEW" "frontend_$NEW"

# --- 3. Tunggu SEHAT (gating pakai /health/ready + / frontend) -----------------
echo ">> Tunggu health slot $NEW ..."
OK=0
for i in $(seq 1 "$HEALTH_RETRIES"); do
  if curl -fs "http://127.0.0.1:$NEW_BE/health/ready" >/dev/null 2>&1 \
     && curl -fs "http://127.0.0.1:$NEW_FE/" >/dev/null 2>&1; then
    OK=1; echo ">> Slot $NEW SEHAT (percobaan ke-$i)"; break
  fi
  sleep "$HEALTH_INTERVAL"
done

if [ "$OK" != "1" ]; then
  echo "!! Health slot $NEW GAGAL -> BATAL flip (auto-rollback). Slot lama tetap live."
  $DC --profile "$NEW" logs --tail=40 "backend_$NEW" || true
  sudo docker stop "bookinaja_api_$NEW" "bookinaja_fe_$NEW" 2>/dev/null || true
  sudo docker rm   "bookinaja_api_$NEW" "bookinaja_fe_$NEW" 2>/dev/null || true
  exit 1
fi

# --- 4. Flip penunjuk nginx -> reload (zero-drop) ------------------------------
echo ">> Flip nginx ke slot $NEW ..."
echo "server 127.0.0.1:$NEW_BE;" | sudo tee "$ACTIVE_BE" >/dev/null
echo "server 127.0.0.1:$NEW_FE;" | sudo tee "$ACTIVE_FE" >/dev/null
if ! sudo nginx -t; then
  echo "!! nginx -t GAGAL -> kembalikan penunjuk ke slot lama, batal."
  echo "server 127.0.0.1:$([ "$CURRENT" = green ] && echo 8082 || echo 8081);" | sudo tee "$ACTIVE_BE" >/dev/null
  echo "server 127.0.0.1:$([ "$CURRENT" = green ] && echo 3002 || echo 3001);" | sudo tee "$ACTIVE_FE" >/dev/null
  sudo docker stop "bookinaja_api_$NEW" "bookinaja_fe_$NEW" 2>/dev/null || true
  sudo docker rm   "bookinaja_api_$NEW" "bookinaja_fe_$NEW" 2>/dev/null || true
  exit 1
fi
sudo nginx -s reload
echo ">> nginx sekarang menunjuk slot $NEW."

# --- 5. Drain lalu matikan slot lama ------------------------------------------
echo ">> Drain ${DRAIN_SECONDS}s sebelum matikan slot lama ($CURRENT) ..."
sleep "$DRAIN_SECONDS"
sudo docker stop "bookinaja_api_$CURRENT" "bookinaja_fe_$CURRENT" 2>/dev/null || true
sudo docker rm   "bookinaja_api_$CURRENT" "bookinaja_fe_$CURRENT" 2>/dev/null || true
# Bersihkan container legacy single-slot (hanya ada saat migrasi pertama)
sudo docker stop bookinaja_api bookinaja_fe 2>/dev/null || true
sudo docker rm   bookinaja_api bookinaja_fe 2>/dev/null || true

sudo docker image prune -f >/dev/null 2>&1 || true
echo ">> SELESAI. Live sekarang: $NEW (be:$NEW_BE fe:$NEW_FE). Zero-downtime."
