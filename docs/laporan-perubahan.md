# Laporan Singkat Perubahan

## 1. Perbaikan: pembayaran Midtrans bisa diulang setelah gagal / halaman ditutup

**Masalah**

Saat pembayaran lewat Midtrans gagal (terutama ketika halaman Snap ditutup user),
tombol **pay** tidak bisa dipakai lagi dan muncul error:

```
Generate Payment Failed
transaction_details.order_id has already been taken
```

**Akar masalah**

`generatePayment()` selalu membuat transaksi Snap dengan `order_id` yang sama
(`WPUCAFE-<timestamp>`), padahal Midtrans mengunci satu `order_id` untuk satu
transaksi. Percobaan kedua dengan `order_id` tersebut selalu ditolak.

**Solusi**

| Perubahan | Keterangan |
| --- | --- |
| Reuse sesi pembayaran | Jika transaksi di Midtrans masih `pending` (kasus halaman Snap ditutup), token Snap yang tersimpan dibuka kembali — tanpa error dan tanpa tagihan ganda |
| `order_id` per percobaan | Setelah transaksi `failed`/`expired`, percobaan berikutnya memakai `WPUCAFE-xxx-R2`, `-R3`, dst. |
| `resolvePaymentState()` | Status dibaca dari order id asli **dan** order id percobaan ulang, prioritas `settled > pending > unknown > failed` |
| Deteksi `expiry_time` | Transaksi `pending` yang sudah lewat masa berlaku dianggap gagal |
| Tombol pay bisa diulang | Setelah Snap ditutup/gagal tombol menjadi **“pay again”** + keterangan retry; request ganda dicegah |
| Webhook & verifikasi status | Mengenali order id percobaan ulang sehingga order yang benar tetap diperbarui |

**File yang berubah**

- `src/lib/midtrans.ts` — helper order id percobaan, deteksi error `order_id` terpakai,
  `resolvePaymentState()`, `isTransactionExpired()`, `createSnapPaymentSession()`,
  `expireTransaction()`, `findLatestPaymentOrderId()`
- `src/app/(dashboard)/order/actions.ts` — `generatePayment()`: reuse sesi `pending`,
  order id berikutnya untuk `failed`, simpan `payment_token` + `payment_order_id`
- `src/app/(dashboard)/order/[id]/_components/summary.tsx` — tombol pay bisa diulang
- `src/actions/payment-action.ts` — `verifyPayment()` memakai resolver
- `src/app/api/midtrans/notification/route.ts` — webhook mencari order via order id percobaan
- `src/app/migrations/007-add-column-payment-order-id-to-orders.sql` — kolom `payment_order_id`

**Migrasi database (jalankan sekali di Supabase SQL Editor)**

```sql
alter table orders add column payment_order_id text;

create index if not exists orders_payment_order_id_idx
  on orders (payment_order_id);
```

Tanpa migrasi aplikasi tetap jalan (ada fallback menanyakan order id percobaan
terakhir langsung ke Midtrans), tetapi migrasi membuat pencarian lebih andal.

## 2. Verifikasi status pembayaran ke Midtrans

- Halaman netral `/payment/status` (dipakai juga oleh `/payment/success` dan `/payment/failed`).
- Status lunas **hanya** dari Midtrans, bukan dari query string redirect Snap.
- `src/actions/payment-action.ts` + `src/lib/midtrans.ts` (signature, get status, normalisasi).
- Webhook `src/app/api/midtrans/notification/route.ts` dengan verifikasi `signature_key`.

## 3. Infrastruktur & dependency

- `src/middleware.ts` diganti `src/proxy.ts` (mengikuti Next.js 16), `src/lib/supabase/middleware.ts` disesuaikan.
- Upgrade dependency: Next.js 16.4, React 19.3, `@xyflow/react` 13, `@hookform/resolvers` 7,
  Radix UI, Supabase, TanStack Query, Zod 4, lucide-react 1.x.
- `package.json`: script `lint` menjadi `eslint .`; `eslint.config.mjs` disesuaikan.
- `src/lib/utils.ts`: helper `formatDate` / `formatDateTime` dengan locale & timezone tetap.

## 4. Reset data demo (akun guest)

**Masalah**

Sejak mode demo (migrasi 008/000) ada akun `guest` yang ordernya ditandai
`is_demo` + `created_by`. Data demo ini tidak pernah dibersihkan:

- Order demo menumpuk di daftar order (`/order`) dan ikut tersubscribe realtime.
- Guest tidak punya cara sendiri untuk menghapusnya, karena RLS `orders` dan
  `orders_menus` memang **tidak** memberi izin `delete` kepada guest
  (policy `for delete using (not public.is_guest())`).

**Solusi**

| Perubahan | Keterangan |
| --- | --- |
| `public.reset_demo_orders()` | Guest menghapus order demo **miliknya sendiri**; guard `public.is_guest()` |
| `public.reset_all_demo_orders()` | Admin menghapus **seluruh** order demo dari semua akun guest; guard `public.is_admin()` |
| `security definer` | Izin delete tetap tertutup untuk guest di RLS, operasi reset dibungkus satu function sempit + atomik (satu transaksi) |
| Urutan hapus anak → induk | FK `orders_menus.order_id` memakai `ON DELETE SET NULL`, jadi item dihapus lebih dulu agar tidak meninggalkan orphan (`order_id` null) yang masih terlihat staf |
| Tombol reset di banner demo | `RotateCcw` + dialog konfirmasi, hanya tampil untuk guest (banner sudah guest-only) |
| Tombol reset di dashboard admin | Admin-only (rute `/admin` sudah dikunci middleware), dengan konfirmasi eksplisit karena sifatnya destruktif lintas akun |

**File yang berubah**

- `src/app/migrations/009-reset-demo-orders.sql` — function `reset_demo_orders()` dan `reset_all_demo_orders()`
- `src/actions/demo-action.ts` — server action `resetDemoOrders()` / `resetAllDemoOrders()` + `revalidatePath`
- `src/app/(dashboard)/_components/dialog-reset-demo.tsx` — dialog konfirmasi (dipakai dua scope)
- `src/app/(dashboard)/_components/demo-mode-banner.tsx` — tombol reset untuk guest
- `src/app/(dashboard)/admin/_components/dashboard.tsx` — tombol reset untuk admin
- `src/types/order.d.ts` — tipe `ResetDemoState`
- `db-verify/` — harness uji migrasi 009 (skema+RLS tiruan Supabase, 8 skenario, `run.sh`) — bukan bagian aplikasi

**Migrasi database (jalankan sekali di Supabase SQL Editor)**

```sql
-- lihat isi lengkap: src/app/migrations/009-reset-demo-orders.sql
-- setelah dijalankan, pastikan tidak ada item orphan:
select count(*) from public.orders_menus where order_id is null;
```

Penting: function ini `security definer`, jadi harus dibuat oleh role pemilik
tabel `public.orders` (SQL Editor berjalan sebagai `postgres`). Bila dibuat oleh
role yang tunduk RLS, `delete` di dalamnya akan tersaring RLS dan hanya
menghapus 0 baris tanpa error.

**Troubleshooting: "Could not find the function public.reset_demo_orders
without parameters in the schema cache"**

Error ini **bukan** bug kode aplikasi — artinya PostgREST (Supabase) belum
mengenal function `reset_demo_orders()`. Penyebab & urutan pengecekan:

1. **Migrasi 009 belum dijalankan.** Cek di SQL Editor:
   ```sql
   select proname, pg_get_function_identity_arguments(oid)
   from pg_proc where proname like 'reset%';
   ```
   Harus muncul 2 baris (`reset_demo_orders`, `reset_all_demo_orders`) dengan
   argumen kosong. Kalau kosong → jalankan `009-reset-demo-orders.sql`.
2. **Schema cache PostgREST belum reload.** Migrasi 009 sudah diakhiri
   `notify pgrst, 'reload schema'` supaya reload otomatis. Bila masih muncul,
   reload manual: Dashboard Supabase → **Project Settings → API → Reload
   schema**, atau tunggu beberapa detik.
3. **Function dibuat di schema yang salah.** `supabase.rpc("reset_demo_orders")`
   mencari di schema `public`. Pastikan pembuatan memakai `public.` (sudah ada
   di migrasi).
4. **Function dibuat dengan parameter.** `supabase.rpc("reset_demo_orders")`
   tanpa argumen hanya cocok dengan function **tanpa parameter**; kalau `create`
   dijalankan ulang dengan signature berbeda, muncul overload yang tidak cocok
   (bentuk pesannya "... without parameters ..."). Migrasi memakai
   `create or replace` tanpa parameter, jadi jalankan ulang file apa adanya.

Aplikasi sekarang menerjemahkan error ini menjadi pesan yang lebih jelas:
_"Fitur reset belum aktif. Jalankan migrasi 009-reset-demo-orders.sql di
Supabase, lalu coba lagi."_

**Batasan**

- Reset hanya menyentuh `orders` dan `orders_menus`. `tables.status` tidak ikut
  dipulihkan karena order demo memang tidak pernah mengubah status meja.
- Transaksi Midtrans tidak perlu di-expire karena guest tidak bisa membuat
  pembayaran (modul `payment` hanya untuk admin/cashier).
- `reset_all_demo_orders()` tidak bisa di-undo dan berlaku lintas akun guest.

## Validasi

- `npx tsc --noEmit` → 0 error
- `npx eslint src` → 0 error / 0 warning
- `npx next build` → compiled successfully
- Uji reset data demo (migrasi 009) di **Postgres 16 sungguhan** lewat Docker:
  `bash db-verify/run.sh` → 8 asersi PASS, plus counter-example yang membuktikan
  urutan hapus anak → induk memang wajib:

  | # | Skenario | Hasil |
  | --- | --- | --- |
  | 0 | Guest melihat order lewat RLS | 3 order (hanya demo miliknya) — PASS |
  | 1 | Admin panggil `reset_demo_orders()` | ditolak `raise exception` — PASS |
  | 2 | Guest1 reset | 3 order + 6 item terhapus, order asli utuh, 0 orphan — PASS |
  | 2b | Guest1 lihat order setelah reset | 0 baris (tidak ada sisa bocor) — PASS |
  | 3 | Guest1 reset ulang | 0 (idempotent) — PASS |
  | 4 | Admin `reset_all_demo_orders()` | 1 order demo terhapus, order asli + 2 item utuh — PASS |
  | 5 | Guest2 `delete` langsung | 0 baris (RLS memblokir) — PASS |
  | 6 | Guest2 reset setelah data dihapus admin | 0 — PASS |
  | — | Counter-example: hapus induk lebih dulu | 2 item orphan — membuktikan urutan di migrasi diperlukan |

  Detail & cara menjalankan: `db-verify/README.md`
- Migrasi 009 dijalankan **dua kali** berturut-turut di Postgres bersih →
  tidak error (aman dijalankan ulang; memakai `create or replace` + `notify
  pgrst, 'reload schema'`), dan tetap hanya menghasilkan 2 function nol-argumen.
- Uji ke Midtrans sandbox dengan database proyek:

| Skenario | Hasil |
| --- | --- |
| Pay #1, belum ada transaksi | Sesi baru dibuat |
| Pay #2 setelah pilih QRIS lalu tutup halaman | `reused=true`, tanpa error |
| Pay #3 tutup lagi | `reused=true` |
| Transaksi `deny` lalu pay lagi | Order id baru `-R2` |
| Order sudah lunas lalu pay | `paid` |
| Parsing `expiry_time` (WIB & `+0700`) | Semua test PASS |
