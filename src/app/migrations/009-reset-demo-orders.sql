-- =====================================================================
-- 009: reset data demo
--   * guest -> hapus order demo miliknya sendiri (bisa diulang sendiri)
--   * admin -> hapus SELURUH order demo dari semua akun guest
--
-- Kenapa lewat function security definer dan bukan policy delete?
--   RLS orders/orders_menus (migration 000) memberi izin delete HANYA untuk
--   bukan guest. Menambah policy delete untuk guest akan membuka penghapusan
--   bebas lewat PostgREST, padahal yang dibutuhkan hanya satu operasi reset
--   yang sempit. Function di bawah menjaga izin tetap tertutup sekaligus
--   membuat reset berjalan atomik (satu transaksi).
--
-- Urutan hapus WAJIB anak dulu (orders_menus), lalu induk (orders):
--   foreign key orders_menus.order_id memakai ON DELETE SET NULL (migration
--   004), jadi menghapus orders lebih dulu meninggalkan item orphan
--   (order_id null) yang tetap terlihat oleh staf.
--
-- CATATAN PENTING (ownership):
--   security definer membuat function berjalan sebagai owner-nya. RLS tidak
--   berlaku bagi pemilik tabel, jadi function ini HARUS dibuat oleh role yang
--   sama dengan pemilik tabel public.orders. Jalankan file ini di Supabase SQL
--   Editor (berjalan sebagai `postgres`, pemilik tabel) seperti migration
--   sebelumnya. Jika dibuat oleh role yang tunduk RLS, delete di bawah akan
--   tersaring RLS dan hanya menghapus 0 baris tanpa error.
-- =====================================================================

-- ---------- reset untuk akun guest (data demo sendiri) ----------
create or replace function public.reset_demo_orders()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  deleted_orders integer;
begin
  if not public.is_guest() then
    raise exception 'Reset data demo hanya untuk akun guest.';
  end if;

  -- 1) item order demo milik sendiri
  delete from public.orders_menus om
  using public.orders o
  where om.order_id = o.id
    and o.is_demo = true
    and o.created_by = auth.uid();

  -- 2) order demo milik sendiri
  delete from public.orders o
  where o.is_demo = true
    and o.created_by = auth.uid();

  get diagnostics deleted_orders = row_count;

  return deleted_orders;
end;
$$;

-- ---------- reset untuk admin (seluruh data demo) ----------
create or replace function public.reset_all_demo_orders()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  deleted_orders integer;
begin
  if not public.is_admin() then
    raise exception 'Reset seluruh data demo hanya untuk admin.';
  end if;

  -- 1) item dari semua order demo
  delete from public.orders_menus om
  using public.orders o
  where om.order_id = o.id
    and o.is_demo = true;

  -- 2) semua order demo
  delete from public.orders o
  where o.is_demo = true;

  get diagnostics deleted_orders = row_count;

  return deleted_orders;
end;
$$;

grant execute on function public.reset_demo_orders() to authenticated;
grant execute on function public.reset_all_demo_orders() to authenticated;

-- PostgREST (Supabase) menyimpan cache schema sendiri. Setelah create function
-- baru, cache itu perlu di-reload supaya `supabase.rpc('reset_demo_orders')`
-- mengenali fungsinya. Kalau tidak, muncul error:
--   "Could not find the function public.reset_demo_orders without parameters
--    in the schema cache"
-- Perintah di bawah memaksa reload. Cara manual lain: Dashboard Supabase ->
-- Project Settings -> API -> Restart/Reload schema, atau tunggu beberapa detik.
notify pgrst, 'reload schema';

-- Verifikasi setelah reset (tidak boleh ada item orphan):
--   select count(*) from public.orders_menus where order_id is null;
