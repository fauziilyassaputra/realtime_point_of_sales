# WPU Cafe POS — Realtime Point of Sales

Aplikasi POS (point of sales) untuk kafe: kelola menu, meja, order, dan pembayaran
Midtrans, dengan pembaruan **realtime** antar perangkat lewat Supabase Realtime.

- **Demo deploy:** https://wpucafepos.vercel.app (user : guest@wpu.demo password: password123)
- **Demo video:** https://www.loom.com/share/43068289a0a547ad8c5eb25df2abe386
- **Stack:** Next.js 16 (App Router, Server Actions) · React 19 · TypeScript ·
  Tailwind CSS 4 + shadcn/ui · Supabase (Postgres + Auth + Storage + Realtime) ·
  Midtrans Snap · TanStack Query · Zustand · Zod

## Fitur

| Modul      | Isi                                                                          |
| ---------- | ---------------------------------------------------------------------------- |
| Auth       | Login email/password (Supabase Auth), sesi dijaga di proxy/middleware        |
| Dashboard  | Grafik order & pendapatan (Recharts), ringkasan bulan berjalan               |
| Menu       | CRUD menu + gambar, kategori, diskon, ketersediaan — admin                   |
| Meja       | CRUD meja + **peta meja drag & drop** (ReactFlow) — admin                    |
| Order      | Order dine-in / takeaway, reservasi dari peta, tambah item, ubah status item |
| Realtime   | Perubahan `orders` & `tables` langsung tersinkron di semua klien             |
| Pembayaran | Midtrans Snap, halaman status netral, webhook notifikasi                     |
| Struk      | Cetak struk (react-to-print) dengan pajak 12% + service 5%                   |
| User       | CRUD user + avatar (Supabase Storage) — admin                                |
| Mode demo  | Role `guest` dengan data demo yang bisa direset sendiri                      |

## Peran & hak akses

Hak tulis per modul didefinisikan di `src/constants/role-constant.ts`
(`canWriteModule`) dan dipakai ulang oleh server action + hook `usePermission`.

| Modul                    | admin | cashier | kitchen |     guest      |
| ------------------------ | :---: | :-----: | :-----: | :------------: |
| menu, table, user        |  ✅   |    –    |    –    | – (lihat saja) |
| order (buat order)       |  ✅   |   ✅    |    –    |   ✅ (demo)    |
| order-item, order-status |  ✅   |   ✅    |   ✅    |   ✅ (demo)    |
| reservation              |  ✅   |   ✅    |    –    |       –        |
| payment                  |  ✅   |   ✅    |    –    |       –        |
| delete (semua modul)     |  ✅   |    –    |    –    |       –        |

**Mode demo (guest)** — `src/app/(dashboard)/_components/demo-mode-banner.tsx`:

- Order guest ditandai `is_demo` + `created_by`, **tidak** mengubah status meja,
  tidak dihitung di dashboard, dan pembayaran dinonaktifkan.
- Guest hanya melihat order demo miliknya (RLS di migrasi `000`).
- Reset data demo: guest lewat banner, admin lewat tombol di dashboard
  (RPC `reset_demo_orders()` / `reset_all_demo_orders()`, migrasi `009`).

## Menjalankan proyek

```bash
npm install
cp env.example .env        # lalu isi kredensial (lihat tabel di bawah)
npm run dev                # http://localhost:3000
```

Script lain:

```bash
npm run build   # build produksi
npm run start   # jalankan hasil build
npm run lint    # eslint .
```

### Environment variable

| Variabel                          | Wajib | Keterangan                                         |
| --------------------------------- | :---: | -------------------------------------------------- |
| `NEXT_PUBLIC_SUPABASE_URL`        |  ✅   | URL proyek Supabase                                |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY`   |  ✅   | Anon key (dipakai browser & server)                |
| `SUPABASE_SERVICE_ROLE_KEY`       | ✅\*  | Hanya server: hapus user & webhook Midtrans        |
| `NEXT_PUBLIC_MIDTRANS_API_URL`    |  ⬜   | Default sandbox `https://app.sandbox.midtrans.com` |
| `NEXT_PUBLIC_MIDTRANS_CLIENT_KEY` |  ⬜   | Untuk Snap.js di browser                           |
| `MIDTRANS_SERVER_KEY`             |  ⬜   | Untuk Snap/Core API di server                      |

\* Tanpa `SUPABASE_SERVICE_ROLE_KEY`, fitur hapus user dan webhook gagal.
Tanpa kredensial Midtrans, tombol pembayaran tidak muncul (aplikasi tetap jalan).

### Setup Supabase

1. Buat proyek Supabase, lalu jalankan migrasi di `src/app/migrations/` **secara
   berurutan** dari Supabase SQL Editor (berjalan sebagai `postgres`):
   `001` → `009`. Migrasi `000-guest-role-and-demo-orders.sql` adalah versi
   lengkap untuk proyek baru (sudah memuat role guest, RLS, helper
   `is_guest()`/`is_admin()`, dan policy storage).
2. Buat bucket Storage **`images`** (public) untuk avatar user & gambar menu.
3. Tambahkan URL deploy ke **Authentication → URL Configuration** agar redirect
   login/pembayaran valid.
4. Isi **Midtrans → Settings → Payment Notification URL** dengan
   `https://<domain>/api/midtrans/notification` (wajib untuk mode produksi).

> Catatan: migrasi `001`–`004` memakai `create table` tanpa `if not exists`,
> jadi jalankan sekali saja pada database kosong. Migrasi `005`–`009` aman
> dijalankan ulang (`alter table ... if not exists`, `create or replace`).

## Struktur proyek

```
src/
├─ app/
│  ├─ (auth)/login/            # halaman login + server action
│  ├─ (dashboard)/             # layout sidebar: admin, order
│  │  ├─ admin/                # dashboard, menu, table, user (+ actions.ts)
│  │  └─ order/                # daftar order, detail, tambah item
│  ├─ payment/                 # success | failed | status (halaman netral)
│  ├─ api/midtrans/notification/  # webhook Midtrans (verifikasi signature)
│  └─ migrations/              # migrasi SQL Supabase (001–009)
├─ actions/                    # server action lintas modul (auth, demo, payment, storage)
├─ components/{ui,common}/     # shadcn/ui + komponen bersama (data-table, form-*, sidebar)
├─ configs/environment.ts      # pembacaan env terpusat
├─ constants/                  # role & permission, header tabel, opsi select
├─ hooks/                      # use-permission, use-pricing, use-data-table, use-debounce
├─ lib/                        # supabase (client/server/middleware), auth/session, midtrans, utils
├─ providers/                  # theme, react-query, auth-store
├─ stores/                     # zustand auth store (profile)
├─ types/                      # tipe domain (order, menu, table, auth, midtrans)
├─ validations/                # skema Zod per modul
└─ proxy.ts                    # pengganti middleware.ts (Next.js 16)
```

## Alur teknis penting

- **Auth & otorisasi berlapis.** `src/proxy.ts` → `updateSession()` menjaga rute
  (redirect ke `/login`, blokir `/admin*` untuk non-admin). Setiap server action
  memanggil `getCurrentProfile()` lalu `canWriteModule()` / `denyAction()`, jadi
  aturan izin tidak bergantung pada UI saja.
- **Realtime.** Klien berlangganan `postgres_changes` pada tabel `orders` dan
  `tables` (`src/app/(dashboard)/order/_components/order.tsx`,
  `admin/table/_components/table.tsx`) lalu me-refetch TanStack Query.
- **Pembayaran Midtrans.** `src/lib/midtrans.ts` menyediakan pembuatan sesi Snap,
  verifikasi `signature_key`, normalisasi status, dan `resolvePaymentState()`.
  Jika halaman Snap ditutup, sesi `pending` dipakai ulang; setelah transaksi
  gagal/kedaluwarsa percobaan berikutnya memakai order id `-R2`, `-R3`, …
  Status lunas **hanya** berasal dari Midtrans (webhook / verifikasi status),
  bukan dari query string redirect.
- **Peta meja.** Koordinat meja (`position_x`, `position_y`) disimpan saat node
  selesai di-drag; nilai non-finite tidak ditulis agar node tidak hilang.
- **Harga.** `usePricing()` menghitung subtotal + pajak 12% + service 5%.

## Verifikasi database (opsional)

`db-verify/` berisi harness untuk membuktikan migrasi `009` (guard role, urutan
hapus anak → induk, tidak ada item orphan) berjalan di Postgres sungguhan:

```bash
bash db-verify/run.sh     # butuh Docker
```

Detail skenario: `db-verify/README.md`.

## Dokumentasi tambahan

- `docs/laporan-perubahan.md` — catatan perubahan & troubleshooting (pembayaran
  Midtrans, reset data demo, upgrade dependency).
- `db-verify/README.md` — cara menjalankan uji migrasi.

## Checklist sebelum deploy

1. Semua env terisi (termasuk `SUPABASE_SERVICE_ROLE_KEY`).
2. Migrasi `001`–`009` sudah dijalankan dan bucket `images` sudah dibuat.
3. Notification URL Midtrans mengarah ke `/api/midtrans/notification`.
4. `npm run lint` dan `npm run build` lolos.
5. `src/lib/midtrans.ts` masih `MIDTRANS_IS_PRODUCTION = false` → ubah ke `true`
   dan pakai kredensial produksi saat go-live.
