#!/usr/bin/env bash
# =====================================================================
# Verifikasi migration 009 (reset data demo) di Postgres lokal.
#
# Menjalankan: harness -> migration 009 ASLI -> kasus uji, lalu menampilkan
# semua NOTICE/ERROR. Keluar dengan status 1 bila ada FAIL atau ERROR.
#
# Pakai:
#   bash db-verify/run.sh
# =====================================================================
set -uo pipefail

CONTAINER="${PGTEST_CONTAINER:-pos-pgtest}"
IMAGE="${PGTEST_IMAGE:-postgres:16}"
cd "$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

# Git Bash/MSYS mengubah argumen mirip-path (mis. "/tmp/x.sql") menjadi path
# Windows. Nonaktifkan supaya path DI DALAM container tetap "/tmp/...".
export MSYS_NO_PATHCONV=1

echo "== siapkan container $CONTAINER ($IMAGE) =="
docker rm -f "$CONTAINER" >/dev/null 2>&1
docker run --name "$CONTAINER" -e POSTGRES_PASSWORD=postgres -d "$IMAGE" >/dev/null

for i in $(seq 1 60); do
  docker exec "$CONTAINER" pg_isready -U postgres >/dev/null 2>&1 && break
  sleep 1
done

# path sumber sengaja RELATIF (hindari konversi path MSYS pada docker cp)
docker cp db-verify/01-harness.sql "$CONTAINER:/tmp/01-harness.sql" >/dev/null
docker cp src/app/migrations/009-reset-demo-orders.sql "$CONTAINER:/tmp/02-migration009.sql" >/dev/null
docker cp db-verify/02-cases.sql "$CONTAINER:/tmp/03-cases.sql" >/dev/null

echo "== 01 harness (skema + RLS tiruan Supabase) =="
docker exec "$CONTAINER" psql -U postgres -q -v ON_ERROR_STOP=1 -f /tmp/01-harness.sql \
  || { echo "HARNESS GAGAL"; exit 1; }

echo "== 02 migration 009 (file asli) =="
docker exec "$CONTAINER" psql -U postgres -q -v ON_ERROR_STOP=1 -f /tmp/02-migration009.sql \
  || { echo "MIGRASI 009 GAGAL"; exit 1; }

echo "== 03 kasus uji =="
OUT="$(docker exec "$CONTAINER" psql -U postgres -q -v ON_ERROR_STOP=1 -f /tmp/03-cases.sql 2>&1)"
echo "$OUT" | grep -E 'NOTICE|ERROR'

if echo "$OUT" | grep -qE 'ERROR|FAIL'; then
  echo
  echo "HASIL: ADA KEGAGALAN"
  exit 1
fi

echo
echo "HASIL: SEMUA PASS"

echo "== counter-example: urutan hapus SALAH (induk dulu) =="
docker exec "$CONTAINER" psql -U postgres -q -c "
insert into public.orders (id, order_id, customer_name, status, is_demo, created_by)
values (99, 'DEMO-CEX', 'Demo', 'process', true, '00000000-0000-0000-0000-0000000000a1');
insert into public.orders_menus (order_id, menu_id, status, quantity, nominal)
values (99, 1, 'pending', 1, 1000), (99, 2, 'pending', 1, 2000);
delete from public.orders where id = 99;
select count(*) as item_orphan_urutan_salah from public.orders_menus where order_id is null;
delete from public.orders_menus where order_id is null;
"

echo "== bersihkan container =="
docker rm -f "$CONTAINER" >/dev/null 2>&1
echo "selesai"
