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

## Validasi

- `npx tsc --noEmit` → 0 error
- `npx eslint src` → 0 error / 0 warning
- `npx next build` → compiled successfully
- Uji ke Midtrans sandbox dengan database proyek:

| Skenario | Hasil |
| --- | --- |
| Pay #1, belum ada transaksi | Sesi baru dibuat |
| Pay #2 setelah pilih QRIS lalu tutup halaman | `reused=true`, tanpa error |
| Pay #3 tutup lagi | `reused=true` |
| Transaksi `deny` lalu pay lagi | Order id baru `-R2` |
| Order sudah lunas lalu pay | `paid` |
| Parsing `expiry_time` (WIB & `+0700`) | Semua test PASS |
