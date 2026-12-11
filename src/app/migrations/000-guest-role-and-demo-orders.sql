-- =====================================================================
-- 008: akun guest (mode demo)
--   * role 'guest' diizinkan di profiles
--   * order demo ditandai is_demo + created_by
--   * RLS policy eksplisit: guest hanya menyentuh data demo miliknya
-- =====================================================================

-- 1. Batasi nilai role --------------------------------------------------
alter table public.profiles
  drop constraint if exists profiles_role_check;

alter table public.profiles
  add constraint profiles_role_check
  check (role is null or role in ('admin', 'kitchen', 'cashier', 'guest'));

-- 2. Penanda data demo --------------------------------------------------
alter table public.orders
  add column if not exists is_demo boolean not null default false,
  add column if not exists created_by uuid references auth.users on delete set null;

create index if not exists orders_is_demo_idx on public.orders (is_demo);
create index if not exists orders_created_by_idx on public.orders (created_by);

-- 3. Helper -------------------------------------------------------------
-- security definer + search_path kosong: fungsi membaca profiles tanpa
-- memicu rekursi RLS pada tabel profiles itu sendiri.
create or replace function public.is_guest()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.profiles
    where id = auth.uid()
      and role = 'guest'
  );
$$;

create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.profiles
    where id = auth.uid()
      and role = 'admin'
  );
$$;

grant execute on function public.is_guest() to authenticated;
grant execute on function public.is_admin() to authenticated;

-- =====================================================================
-- 4. POLICY
--    PENTING: jalankan query pg_policies dulu (Tahap 0). Policy permisif
--    yang sudah ada (mis. for all using(true)) akan di-OR dengan policy
--    di bawah, sehingga guest tetap bisa menulis. Drop dulu policy lama.
-- =====================================================================

-- ---------- menus ----------
drop policy if exists "menus_read_all" on public.menus;
create policy "menus_read_all" on public.menus
  for select to authenticated
  using (true);

drop policy if exists "menus_write_staff" on public.menus;
create policy "menus_write_staff" on public.menus
  for all to authenticated
  using (not public.is_guest())
  with check (not public.is_guest());

-- ---------- tables ----------
drop policy if exists "tables_read_all" on public.tables;
create policy "tables_read_all" on public.tables
  for select to authenticated
  using (true);

drop policy if exists "tables_write_staff" on public.tables;
create policy "tables_write_staff" on public.tables
  for all to authenticated
  using (not public.is_guest())
  with check (not public.is_guest());

-- ---------- orders ----------
-- guest: hanya order demo miliknya. staff: semua.
drop policy if exists "orders_select" on public.orders;
create policy "orders_select" on public.orders
  for select to authenticated
  using (
    not public.is_guest()
    or (is_demo = true and created_by = auth.uid())
  );

drop policy if exists "orders_insert" on public.orders;
create policy "orders_insert" on public.orders
  for insert to authenticated
  with check (
    not public.is_guest()
    or (is_demo = true and created_by = auth.uid())
  );

drop policy if exists "orders_update" on public.orders;
create policy "orders_update" on public.orders
  for update to authenticated
  using (
    not public.is_guest()
    or (is_demo = true and created_by = auth.uid())
  )
  with check (
    not public.is_guest()
    or (is_demo = true and created_by = auth.uid())
  );

drop policy if exists "orders_delete" on public.orders;
create policy "orders_delete" on public.orders
  for delete to authenticated
  using (not public.is_guest());

-- ---------- orders_menus ----------
-- Guest hanya boleh menyentuh item milik order demo-nya sendiri.
drop policy if exists "orders_menus_select" on public.orders_menus;
create policy "orders_menus_select" on public.orders_menus
  for select to authenticated
  using (
    not public.is_guest()
    or exists (
      select 1 from public.orders o
      where o.id = orders_menus.order_id
        and o.is_demo = true
        and o.created_by = auth.uid()
    )
  );

drop policy if exists "orders_menus_insert" on public.orders_menus;
create policy "orders_menus_insert" on public.orders_menus
  for insert to authenticated
  with check (
    not public.is_guest()
    or exists (
      select 1 from public.orders o
      where o.id = orders_menus.order_id
        and o.is_demo = true
        and o.created_by = auth.uid()
    )
  );

drop policy if exists "orders_menus_update" on public.orders_menus;
create policy "orders_menus_update" on public.orders_menus
  for update to authenticated
  using (
    not public.is_guest()
    or exists (
      select 1 from public.orders o
      where o.id = orders_menus.order_id
        and o.is_demo = true
        and o.created_by = auth.uid()
    )
  )
  with check (
    not public.is_guest()
    or exists (
      select 1 from public.orders o
      where o.id = orders_menus.order_id
        and o.is_demo = true
        and o.created_by = auth.uid()
    )
  );

drop policy if exists "orders_menus_delete" on public.orders_menus;
create policy "orders_menus_delete" on public.orders_menus
  for delete to authenticated
  using (not public.is_guest());

-- ---------- profiles ----------
-- Hanya boleh membaca profil sendiri; daftar semua user hanya untuk admin.
-- guest TIDAK boleh melihat daftar user sama sekali.
drop policy if exists "profiles_select_own_or_admin" on public.profiles;
create policy "profiles_select_own_or_admin" on public.profiles
  for select to authenticated
  using (id = auth.uid() or public.is_admin());

drop policy if exists "profiles_update_admin" on public.profiles;
create policy "profiles_update_admin" on public.profiles
  for update to authenticated
  using (public.is_admin())
  with check (public.is_admin());

-- insert/delete profil tidak diberi policy untuk "authenticated":
--   * insert  -> ditangani trigger public.handle_new_user() (security definer)
--   * delete  -> ditangani service role (admin action)

-- ---------- storage: bucket images ----------
drop policy if exists "images_read_all" on storage.objects;
create policy "images_read_all" on storage.objects
  for select to authenticated
  using (bucket_id = 'images');

drop policy if exists "images_write_staff" on storage.objects;
create policy "images_write_staff" on storage.objects
  for all to authenticated
  using (bucket_id = 'images' and not public.is_guest())
  with check (bucket_id = 'images' and not public.is_guest());
