-- Harness UJI saja (bukan bagian aplikasi).
-- Meniru skema & RLS dari migration 001/004/000 lalu menjalankan migration 009
-- apa adanya untuk membuktikan: guard role, urutan hapus anak->induk, dan
-- tidak adanya item orphan.

-- role aplikasi yang ada di Supabase (harness lokal tidak punya).
-- Dibungkus DO supaya harness bisa dijalankan ulang di database yang sama.
do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then
    create role authenticated nologin;
  end if;
end;
$$;

-- --- tiruan Supabase ---
create schema if not exists auth;

create table auth.users (id uuid primary key);

create or replace function auth.uid()
returns uuid
language sql
stable
as $$
  select nullif(current_setting('test.uid', true), '')::uuid;
$$;

-- --- tables (disederhanakan) ---
create table public.tables (
  id serial primary key,
  name text,
  status text
);

-- --- profiles (dari migration 001, disederhanakan) ---
create table public.profiles (
  id uuid primary key references auth.users on delete cascade,
  name text,
  role text,
  created_at timestamptz default now()
);
alter table public.profiles enable row level security;

-- --- menus (disederhanakan) ---
create table public.menus (
  id serial primary key,
  name text
);

-- --- orders (dari migration 004 + 000) ---
create table public.orders (
  id serial not null,
  order_id text,
  customer_name text,
  status text,
  payment_token text,
  table_id integer references public.tables on delete set null,
  created_at timestamptz default now(),
  updated_at timestamptz default now(),
  is_demo boolean not null default false,
  created_by uuid references auth.users on delete set null,
  primary key (id)
);
alter table public.orders enable row level security;

create index orders_is_demo_idx on public.orders (is_demo);
create index orders_created_by_idx on public.orders (created_by);

-- --- orders_menus (dari migration 004 + 005), FK tetap ON DELETE SET NULL ---
create table public.orders_menus (
  id serial not null,
  order_id integer references public.orders on delete set null,
  menu_id integer references public.menus on delete set null,
  status text,
  quantity integer,
  notes text,
  nominal integer,
  created_at timestamptz default now(),
  updated_at timestamptz default now(),
  primary key (id)
);
alter table public.orders_menus enable row level security;

-- --- helper dari migration 000 ---
create or replace function public.is_guest()
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.profiles where id = auth.uid() and role = 'guest'
  );
$$;

create or replace function public.is_admin()
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.profiles where id = auth.uid() and role = 'admin'
  );
$$;

grant execute on function public.is_guest() to authenticated;
grant execute on function public.is_admin() to authenticated;

-- --- policy yang relevan dari migration 000 (persis) ---
create policy "orders_select" on public.orders
  for select to authenticated
  using (
    not public.is_guest()
    or (is_demo = true and created_by = auth.uid())
  );

create policy "orders_delete" on public.orders
  for delete to authenticated
  using (not public.is_guest());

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

create policy "orders_menus_delete" on public.orders_menus
  for delete to authenticated
  using (not public.is_guest());

grant usage on schema public to authenticated;

-- Di Supabase, tabel public diberi GRANT penuh ke `authenticated`; penyaringan
-- dilakukan RLS, bukan privilege tabel. Harness harus sama supaya uji RLS valid.
grant select, insert, update, delete on public.orders to authenticated;
grant select, insert, update, delete on public.orders_menus to authenticated;
grant select on public.profiles, public.menus, public.tables to authenticated;
grant usage, select on all sequences in schema public to authenticated;

grant execute on function auth.uid() to public, authenticated;
