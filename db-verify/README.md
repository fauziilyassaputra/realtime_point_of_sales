# db-verify — bukti verifikasi migration

Folder ini **bukan bagian aplikasi**. Isinya harness untuk membuktikan migration
`009-reset-demo-orders.sql` benar-benar bekerja (guard role, urutan hapus
anak → induk, tidak ada item orphan) terhadap Postgres sungguhan.

File:

| File | Isi |
| --- | --- |
| `01-harness.sql` | Meniru skema + RLS dari migration `000`/`001`/`004`/`005` di Postgres polos (butuh `auth.uid()`, `is_guest()`, `is_admin()`, FK `on delete set null`) |
| `02-cases.sql` | 7 skenario uji + counter-example, semua pakai `raise notice` PASS/FAIL |
| `run.sh` | Menjalankan semuanya di container Docker sekali jalan |

## Cara menjalankan

```bash
bash db-verify/run.sh
```

Prasyarat: Docker aktif (script otomatis pull `postgres:16`, jalan, lalu hapus
container). Bisa diarahkan ke image/nama lain:

```bash
PGTEST_IMAGE=postgres:17 PGTEST_CONTAINER=pos-pgtest2 bash db-verify/run.sh
```

Script berhenti dengan exit code `1` bila ada `ERROR` atau `FAIL`.

## Cara manual (tanpa skrip)

```bash
docker run --name pos-pgtest -e POSTGRES_PASSWORD=postgres -d postgres:16
export MSYS_NO_PATHCONV=1   # Git Bash di Windows

docker cp db-verify/01-harness.sql                    pos-pgtest:/tmp/01.sql
docker cp src/app/migrations/009-reset-demo-orders.sql pos-pgtest:/tmp/02.sql
docker cp db-verify/02-cases.sql                      pos-pgtest:/tmp/03.sql

docker exec pos-pgtest psql -U postgres -v ON_ERROR_STOP=1 -f /tmp/01.sql
docker exec pos-pgtest psql -U postgres -v ON_ERROR_STOP=1 -f /tmp/02.sql
docker exec pos-pgtest psql -U postgres -v ON_ERROR_STOP=1 -f /tmp/03.sql 2>&1 | grep NOTICE
```

## Cakupan skenario

| # | Yang diuji | Harapan |
| --- | --- | --- |
| 0 | Guest melihat daftar order lewat RLS | Hanya 3 order demo miliknya; order asli & demo guest lain tersembunyi |
| 1 | Admin memanggil `reset_demo_orders()` | Ditolak (raise exception) |
| 2 | Guest1 reset | Tepat 3 order + 6 itemnya terhapus; order asli & itemnya utuh |
| 2b | Guest1 lihat order setelah reset | 0 baris (tidak ada sisa yang bocor) |
| 3 | Guest1 reset ulang | 0 (idempotent) |
| 4 | Admin `reset_all_demo_orders()` | Sisa 1 order demo terhapus; order asli + 2 itemnya utuh |
| 5 | Guest2 `delete` langsung dari tabel | 0 baris terpengaruh (RLS memblokir) |
| 6 | Guest2 reset setelah data dihapus admin | 0 |
| akhir | Kondisi akhir | 1 order asli + 2 item, 0 orphan |

## Kenapa perlu harness tiruan?

Function `security definer` berjalan sebagai **owner**-nya, dan RLS tidak
berlaku bagi pemilik tabel. Karena itu hasil di Postgres lokal identik dengan
Supabase SQL Editor (dijalankan sebagai `postgres`). Di Supabase, RLS + helper
sudah ada dari migration `000`, jadi langkah `01-harness.sql` tidak diperlukan —
cukup jalankan migration `009` lalu `02-cases.sql` (sesuaikan `auth.uid()` dengan
cara set `request.jwt.claims`).

> Catatan: `auth.uid()` di harness dibaca dari `current_setting('test.uid')`
> supaya bisa berpindah user (`guest1` → `guest2` → `admin`) dalam satu sesi.
