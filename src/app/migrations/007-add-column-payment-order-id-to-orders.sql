-- Midtrans mengunci satu order_id untuk satu transaksi. Supaya tombol "pay"
-- bisa dipakai ulang setelah pembayaran gagal (mis. halaman Snap ditutup),
-- order_id Midtrans yang terakhir dipakai dicatat. Jika order_id tersebut sudah
-- terpakai transaksi yang gagal/kedaluwarsa, percobaan berikutnya memakai
-- order_id baru: WPUCAFE-xxx-R2, WPUCAFE-xxx-R3, dst.
alter table orders
  add column payment_order_id text;

-- pencarian order lewat order_id Midtrans percobaan terakhir (webhook & verify)
create index if not exists orders_payment_order_id_idx
  on orders (payment_order_id);
