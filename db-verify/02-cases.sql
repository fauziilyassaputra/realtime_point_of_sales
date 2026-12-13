-- Kasus uji untuk migration 009 (reset data demo).
--
-- Cara menjalankan (lihat db-verify/README.md):
--   1. create database -> 01-harness.sql (meniru skema + RLS Supabase)
--   2. ../src/app/migrations/009-reset-demo-orders.sql (file migrasi ASLI)
--   3. 02-cases.sql (file ini)
--
-- Asersi dilakukan sebagai owner tabel, karena `security definer` memang
-- berjalan sebagai owner (RLS dilewati) — persis seperti `postgres` di Supabase
-- SQL Editor. Asersi sebagai guest hanya dipakai untuk membuktikan RLS
-- menyembunyikan data yang bukan miliknya.

-- Data uji: 2 akun guest + 1 admin, order demo campur, 1 order asli.
insert into auth.users (id) values
  ('00000000-0000-0000-0000-0000000000a1'),  -- guest1
  ('00000000-0000-0000-0000-0000000000a2'),  -- guest2
  ('00000000-0000-0000-0000-0000000000ad');  -- admin

insert into public.profiles (id, name, role) values
  ('00000000-0000-0000-0000-0000000000a1', 'Guest Satu', 'guest'),
  ('00000000-0000-0000-0000-0000000000a2', 'Guest Dua', 'guest'),
  ('00000000-0000-0000-0000-0000000000ad', 'Admin', 'admin');

insert into public.tables (id, name, status) values (1, 'Meja 1', 'reserved');
insert into public.menus (id, name) values (1, 'Kopi'), (2, 'Teh');

-- order asli (milik staf, bukan demo)
insert into public.orders (id, order_id, customer_name, status, is_demo, created_by, table_id)
values (10, 'WPUCAFE-ASLI', 'Pelanggan Asli', 'process', false, '00000000-0000-0000-0000-0000000000ad', 1);

-- order demo guest1 (3 order), guest2 (1 order)
insert into public.orders (id, order_id, customer_name, status, is_demo, created_by)
values
  (11, 'DEMO-G1-A', 'Demo G1 A', 'process', true, '00000000-0000-0000-0000-0000000000a1'),
  (12, 'DEMO-G1-B', 'Demo G1 B', 'process', true, '00000000-0000-0000-0000-0000000000a1'),
  (13, 'DEMO-G1-C', 'Demo G1 C', 'settled', true, '00000000-0000-0000-0000-0000000000a1'),
  (14, 'DEMO-G2-A', 'Demo G2 A', 'process', true, '00000000-0000-0000-0000-0000000000a2');

-- item: 6 item milik order demo guest1, 1 item guest2, 2 item order asli
insert into public.orders_menus (order_id, menu_id, status, quantity, nominal) values
  (11, 1, 'served', 2, 20000),
  (11, 2, 'pending', 1, 8000),
  (12, 1, 'pending', 1, 10000),
  (12, 2, 'ready', 3, 24000),
  (13, 1, 'served', 1, 10000),
  (13, 2, 'served', 1, 8000),
  (14, 1, 'pending', 4, 40000),
  (10, 1, 'served', 2, 20000),
  (10, 2, 'served', 1, 8000);

do $$
begin
  raise notice 'SEBELUM: orders total=% demo=% asli=% | items total=%',
    (select count(*) from public.orders),
    (select count(*) from public.orders where is_demo),
    (select count(*) from public.orders where not is_demo),
    (select count(*) from public.orders_menus);
end;
$$;


-- =====================================================================
-- SKENARIO 0: guest1 TIDAK boleh melihat data non-demo / demo akun lain
--            (harus melihat tepat 3 order demo miliknya sendiri)
-- =====================================================================
set role authenticated;
select set_config('test.uid', '00000000-0000-0000-0000-0000000000a1', false);

do $$
declare
  visible integer;
begin
  select count(*) into visible from public.orders;
  raise notice 'SKENARIO 0: guest1 melihat % order lewat RLS (harap 3 = demo miliknya saja)', visible;
  if visible = 3 then
    raise notice 'SKENARIO 0 PASS (order asli & demo guest lain tersembunyi)';
  else
    raise notice 'SKENARIO 0 FAIL';
  end if;
end;
$$;

-- kembali ke admin untuk skenario 1
select set_config('test.uid', '00000000-0000-0000-0000-0000000000ad', false);

-- =====================================================================
-- SKENARIO 1: admin mencoba reset_demo_orders() (khusus guest) -> HARUS ditolak
-- =====================================================================
select set_config('test.uid', '00000000-0000-0000-0000-0000000000ad', false);

do $$
declare
  rejected boolean := false;
  res integer;
begin
  begin
    select public.reset_demo_orders() into res;
  exception when others then
    rejected := true;
    raise notice 'SKENARIO 1 PASS (admin ditolak): %', sqlerrm;
  end;
  if not rejected then
    raise notice 'SKENARIO 1 FAIL (admin malah bisa reset, terhapus=%)', res;
  end if;
end;
$$;

-- =====================================================================
-- SKENARIO 2: guest1 reset -> hanya order/item demo MILIKNYA yang hilang
-- =====================================================================
select set_config('test.uid', '00000000-0000-0000-0000-0000000000a1', false);

do $$
declare
  res integer;
begin
  select public.reset_demo_orders() into res;
  raise notice 'SKENARIO 2: guest1 reset -> % order dihapus (harap 3)', res;
end;
$$;

-- guest1 melihat daftar order lewat RLS setelah reset:
-- sisa demo guest lain + order asli harus TETAP tidak terlihat
do $$
declare
  visible integer;
begin
  select count(*) into visible from public.orders;
  raise notice 'SKENARIO 2b: guest1 melihat % order lewat RLS (harap 0)', visible;
  if visible = 0 then
    raise notice 'SKENARIO 2b PASS (tidak ada sisa data yang bocor ke guest1)';
  else
    raise notice 'SKENARIO 2b FAIL';
  end if;
end;
$$;

-- Verifikasi sisi "staf" (security definer berjalan sebagai pemilik tabel, jadi
-- RLS dilewati). Karena itu asersi dilakukan sebagai owner, bukan sebagai guest.
reset role;
select set_config('test.uid', '', false);

do $$
begin
  raise notice '  orders sisa=% demo_sisa=% asli_sisa=% | items sisa=% orphan=%',
    (select count(*) from public.orders),
    (select count(*) from public.orders where is_demo),
    (select count(*) from public.orders where not is_demo),
    (select count(*) from public.orders_menus),
    (select count(*) from public.orders_menus where order_id is null);

  if (select count(*) from public.orders where is_demo) = 1
     and (select count(*) from public.orders where not is_demo) = 1
     and (select count(*) from public.orders o where o.is_demo
            and o.created_by = '00000000-0000-0000-0000-0000000000a1') = 0
     and (select count(*) from public.orders_menus) = 3
     and (select count(*) from public.orders_menus where order_id is null) = 0
  then
    raise notice 'SKENARIO 2 PASS (hanya demo guest1 yang terhapus)';
  else
    raise notice 'SKENARIO 2 FAIL';
  end if;
end;
$$;

-- =====================================================================
-- SKENARIO 3: guest1 reset lagi -> idempotent, 0 order
-- =====================================================================
set role authenticated;
select set_config('test.uid', '00000000-0000-0000-0000-0000000000a1', false);

do $$
declare
  res integer;
begin
  select public.reset_demo_orders() into res;
  raise notice 'SKENARIO 3: guest1 reset ulang -> % dihapus (harap 0)', res;
  if res = 0 then
    raise notice 'SKENARIO 3 PASS (idempotent)';
  else
    raise notice 'SKENARIO 3 FAIL';
  end if;
end;
$$;

-- =====================================================================
-- SKENARIO 4: admin reset_all_demo_orders -> demo guest2 + itemnya hilang,
--             order asli tetap utuh
-- =====================================================================
reset role;
select set_config('test.uid', '', false);
set role authenticated;
select set_config('test.uid', '00000000-0000-0000-0000-0000000000ad', false);

do $$
declare
  res integer;
begin
  select public.reset_all_demo_orders() into res;
  raise notice 'SKENARIO 4: admin reset semua -> % order demo dihapus (harap 1)', res;
end;
$$;

do $$
begin
  raise notice '  orders sisa=% demo_sisa=% asli_sisa=% | items sisa=% orphan=%',
    (select count(*) from public.orders),
    (select count(*) from public.orders where is_demo),
    (select count(*) from public.orders where not is_demo),
    (select count(*) from public.orders_menus),
    (select count(*) from public.orders_menus where order_id is null);

  if (select count(*) from public.orders) = 1
     and (select count(*) from public.orders where not is_demo) = 1
     and (select count(*) from public.orders_menus) = 2
     and (select count(*) from public.orders_menus where order_id is null) = 0
  then
    raise notice 'SKENARIO 4 PASS (order asli utuh, tanpa orphan)';
  else
    raise notice 'SKENARIO 4 FAIL';
  end if;
end;
$$;

-- =====================================================================
-- SKENARIO 5: guest TIDAK punya izin delete langsung.
-- RLS `orders_delete` = using(not is_guest()) menyaring semua baris untuk
-- guest, jadi delete berhasil dijalankan tapi 0 baris terpengaruh.
-- =====================================================================
reset role;
select set_config('test.uid', '', false);
set role authenticated;
select set_config('test.uid', '00000000-0000-0000-0000-0000000000a2', false);

do $$
declare
  affected integer;
begin
  begin
    delete from public.orders where is_demo = true;
    get diagnostics affected = row_count;
  exception when insufficient_privilege then
    affected := 0;
  end;

  raise notice 'SKENARIO 5: guest2 mencoba delete langsung -> % baris (harap 0)', affected;
  if affected = 0 then
    raise notice 'SKENARIO 5 PASS (RLS memblokir delete langsung oleh guest)';
  else
    raise notice 'SKENARIO 5 FAIL (guest berhasil delete %)', affected;
  end if;
end;
$$;

-- =====================================================================
-- SKENARIO 6: guest2 reset -> 0 karena data demo guest2 sudah dihapus admin
-- =====================================================================
do $$
declare
  res integer;
begin
  select public.reset_demo_orders() into res;
  raise notice 'SKENARIO 6: guest2 reset -> % (harap 0)', res;
end;
$$;

reset role;
select set_config('test.uid', '', false);

-- Hasil akhir: hanya order asli (id=10) + 2 itemnya yang tersisa.
do $$
begin
  raise notice 'AKHIR: orders=% items=% orphan=%',
    (select count(*) from public.orders),
    (select count(*) from public.orders_menus),
    (select count(*) from public.orders_menus where order_id is null);
  if (select count(*) from public.orders) = 1
     and (select count(*) from public.orders_menus) = 2
     and (select count(*) from public.orders_menus where order_id is null) = 0
  then
    raise notice 'AKHIR PASS';
  else
    raise notice 'AKHIR FAIL';
  end if;
end;
$$;
