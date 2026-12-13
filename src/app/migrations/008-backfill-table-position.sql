-- Position kolom dibuat tanpa default pada migration 006, sedangkan
-- createTable versi lama melakukan insert tanpa position_x/position_y.
-- Akibatnya baris tabel tersebut memiliki koordinat NULL dan node tidak
-- dapat dirender pada peta meja ReactFlow.
--
-- 1. Beri nilai default agar insert yang tidak menyertakan posisi tidak
--    lagi menghasilkan NULL.
alter table public.tables
  alter column position_x set default 0,
  alter column position_y set default 0;

-- 2. Isi koordinat baris lama yang masih NULL memakai grid yang sama
--    dengan createTable ((index % 4) * 320, floor(index / 4) * 200) supaya
--    tabel tidak menumpuk di satu titik.
--
--    idx dihitung dari SELURUH baris (bukan hanya yang NULL) agar baris
--    hasil backfill diletakkan setelah tabel yang sudah punya posisi dan
--    tidak menimpa koordinat tabel lain.
with numbered as (
  select
    id,
    row_number() over (order by created_at, id) - 1 as idx
  from public.tables
)
update public.tables t
set
  position_x = ((n.idx % 4) * 320)::integer,
  position_y = ((n.idx / 4) * 200)::integer
from numbered n
where t.id = n.id
  and (t.position_x is null or t.position_y is null);
