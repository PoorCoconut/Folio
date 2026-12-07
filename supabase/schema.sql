-- Folio database setup.
-- Paste this whole file into Supabase > SQL Editor > New query, then press Run.
-- It is safe to run more than once.
--
-- Every table has Row Level Security switched on. The browser only ever holds the public "anon" key,
-- so these policies are what keep one person's boards away from everyone else.

-- ---------------------------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------------------------

create table if not exists public.folders (
  id          uuid primary key default gen_random_uuid(),
  owner_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  parent_id   uuid references public.folders (id) on delete cascade,
  name        text not null,
  sort_order  integer not null default 0,
  created_at  timestamptz not null default now()
);

create table if not exists public.boards (
  id          uuid primary key default gen_random_uuid(),
  owner_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  folder_id   uuid references public.folders (id) on delete set null,
  name        text not null,
  description text,
  sort_order  integer not null default 0,
  view        jsonb not null default '{"x":0,"y":0,"zoom":1}',
  grid        jsonb not null default '{"style":"dots","size":24,"snap":true}',
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

-- One row per item on a board. Everything specific to a kind of block (text, picture paths...) is in "data".
create table if not exists public.blocks (
  id          uuid primary key,
  board_id    uuid not null references public.boards (id) on delete cascade,
  kind        text not null,
  x           double precision not null default 0,
  y           double precision not null default 0,
  w           double precision not null default 100,
  h           double precision not null default 100,
  rotation    double precision not null default 0,
  z           integer not null default 0,
  locked      boolean not null default false,
  data        jsonb,
  updated_at  timestamptz not null default now()
);

create index if not exists blocks_board_idx on public.blocks (board_id);
create index if not exists boards_owner_idx on public.boards (owner_id);
create index if not exists folders_owner_idx on public.folders (owner_id);

-- Who else may open a board. Ready for sharing; the app does not show a share button yet.
create table if not exists public.board_shares (
  board_id    uuid not null references public.boards (id) on delete cascade,
  user_id     uuid not null references auth.users (id) on delete cascade,
  role        text not null check (role in ('viewer', 'editor')),
  created_at  timestamptz not null default now(),
  primary key (board_id, user_id)
);

-- ---------------------------------------------------------------------------------------------
-- Helpers used by the policies. "security definer" lets them look at boards and shares without
-- the policies calling each other in a loop.
-- ---------------------------------------------------------------------------------------------

create or replace function public.can_view_board(b uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (select 1 from public.boards where id = b and owner_id = auth.uid())
      or exists (select 1 from public.board_shares where board_id = b and user_id = auth.uid());
$$;

create or replace function public.can_edit_board(b uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (select 1 from public.boards where id = b and owner_id = auth.uid())
      or exists (select 1 from public.board_shares where board_id = b and user_id = auth.uid() and role = 'editor');
$$;

-- ---------------------------------------------------------------------------------------------
-- Privileges. Postgres checks two things: may this role touch the table at all (GRANT), and which
-- rows may it see (the policies below). Newer Supabase projects do not grant the first part
-- automatically, so it is done here. Only signed-in people get access; anonymous visitors get nothing.
-- ---------------------------------------------------------------------------------------------

grant usage on schema public to anon, authenticated;

grant select, insert, update, delete
  on public.folders, public.boards, public.blocks, public.board_shares
  to authenticated;

grant execute on function public.can_view_board(uuid), public.can_edit_board(uuid)
  to authenticated;

-- ---------------------------------------------------------------------------------------------
-- Row Level Security
-- ---------------------------------------------------------------------------------------------

alter table public.folders       enable row level security;
alter table public.boards        enable row level security;
alter table public.blocks        enable row level security;
alter table public.board_shares  enable row level security;

-- folders: yours only
drop policy if exists "folders: owner all" on public.folders;
create policy "folders: owner all" on public.folders
  for all to authenticated
  using (owner_id = auth.uid())
  with check (owner_id = auth.uid());

-- boards: you see your own and ones shared with you; only you change or delete yours
drop policy if exists "boards: view" on public.boards;
create policy "boards: view" on public.boards
  for select to authenticated
  using (public.can_view_board(id));

drop policy if exists "boards: insert own" on public.boards;
create policy "boards: insert own" on public.boards
  for insert to authenticated
  with check (owner_id = auth.uid());

drop policy if exists "boards: update own" on public.boards;
create policy "boards: update own" on public.boards
  for update to authenticated
  using (owner_id = auth.uid())
  with check (owner_id = auth.uid());

drop policy if exists "boards: delete own" on public.boards;
create policy "boards: delete own" on public.boards
  for delete to authenticated
  using (owner_id = auth.uid());

-- blocks: anyone who can open the board can read them; owners and editors can change them
drop policy if exists "blocks: view" on public.blocks;
create policy "blocks: view" on public.blocks
  for select to authenticated
  using (public.can_view_board(board_id));

drop policy if exists "blocks: insert" on public.blocks;
create policy "blocks: insert" on public.blocks
  for insert to authenticated
  with check (public.can_edit_board(board_id));

drop policy if exists "blocks: update" on public.blocks;
create policy "blocks: update" on public.blocks
  for update to authenticated
  using (public.can_edit_board(board_id))
  with check (public.can_edit_board(board_id));

drop policy if exists "blocks: delete" on public.blocks;
create policy "blocks: delete" on public.blocks
  for delete to authenticated
  using (public.can_edit_board(board_id));

-- board_shares: the board's owner manages them; the person shared with can see their own row
drop policy if exists "shares: owner manages" on public.board_shares;
create policy "shares: owner manages" on public.board_shares
  for all to authenticated
  using (exists (select 1 from public.boards where id = board_id and owner_id = auth.uid()))
  with check (exists (select 1 from public.boards where id = board_id and owner_id = auth.uid()));

drop policy if exists "shares: see own" on public.board_shares;
create policy "shares: see own" on public.board_shares
  for select to authenticated
  using (user_id = auth.uid());

-- ---------------------------------------------------------------------------------------------
-- Storage: pictures and videos go in a private bucket, each person in a folder named after them
-- ---------------------------------------------------------------------------------------------

insert into storage.buckets (id, name, public)
values ('media', 'media', false)
on conflict (id) do nothing;

drop policy if exists "media: read own" on storage.objects;
create policy "media: read own" on storage.objects
  for select to authenticated
  using (bucket_id = 'media' and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists "media: upload own" on storage.objects;
create policy "media: upload own" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'media' and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists "media: replace own" on storage.objects;
create policy "media: replace own" on storage.objects
  for update to authenticated
  using (bucket_id = 'media' and (storage.foldername(name))[1] = auth.uid()::text)
  with check (bucket_id = 'media' and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists "media: delete own" on storage.objects;
create policy "media: delete own" on storage.objects
  for delete to authenticated
  using (bucket_id = 'media' and (storage.foldername(name))[1] = auth.uid()::text);
