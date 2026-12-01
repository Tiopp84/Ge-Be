-- 001_init.sql
-- Migration nền tảng cho Language Web (Menschen A1)
-- Idempotent: có thể chạy lại an toàn trên DB trống hoặc đã có một phần.

create extension if not exists pgcrypto;

-- ============================================================================
-- Helper functions
-- ============================================================================

create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- ============================================================================
-- 1. profiles (liên kết auth.users)
-- ============================================================================

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text,
  role text not null default 'user' check (role in ('user', 'admin')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

drop trigger if exists trg_profiles_updated_at on public.profiles;
create trigger trg_profiles_updated_at
  before update on public.profiles
  for each row execute function public.set_updated_at();

create or replace function public.handle_new_auth_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  assigned_role text;
begin
  assigned_role := case
    when (new.raw_app_meta_data ->> 'role') = 'admin' then 'admin'
    else 'user'
  end;

  insert into public.profiles (id, email, role)
  values (new.id, new.email, assigned_role)
  on conflict (id) do update
    set email = excluded.email,
        role = case
          when (new.raw_app_meta_data ->> 'role') = 'admin' then 'admin'
          else public.profiles.role
        end;

  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert or update of email, raw_app_meta_data on auth.users
  for each row execute function public.handle_new_auth_user();

-- Backfill profiles cho các tài khoản đã tồn tại trước khi chạy migration
insert into public.profiles (id, email, role)
select
  u.id,
  u.email,
  case when (u.raw_app_meta_data ->> 'role') = 'admin' then 'admin' else 'user' end
from auth.users u
on conflict (id) do update
  set email = excluded.email,
      role = case
        when excluded.role = 'admin' then 'admin'
        else public.profiles.role
      end;

create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.profiles p
    where p.id = auth.uid()
      and p.role = 'admin'
  );
$$;

-- ============================================================================
-- 2. volumes & lessons & topics
-- ============================================================================

create table if not exists public.volumes (
  id uuid primary key default gen_random_uuid(),
  public_id text not null unique,
  title text not null,
  level text not null default 'A1',
  sort_order int not null default 0,
  status text not null default 'published' check (status in ('draft', 'published', 'archived')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

drop trigger if exists trg_volumes_updated_at on public.volumes;
create trigger trg_volumes_updated_at
  before update on public.volumes
  for each row execute function public.set_updated_at();

create table if not exists public.lessons (
  id uuid primary key default gen_random_uuid(),
  public_id text not null unique,
  volume_id uuid references public.volumes(id) on delete set null,
  number int not null,
  level text not null default 'A1',
  title text not null,
  subtitle text not null default '',
  objectives jsonb not null default '[]'::jsonb,
  book_reference text,
  available boolean not null default false,
  status text not null default 'draft' check (status in ('draft', 'review', 'published', 'archived')),
  sort_order int not null default 0,
  published_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (level, number)
);

create index if not exists idx_lessons_status_order on public.lessons (status, sort_order, number);

drop trigger if exists trg_lessons_updated_at on public.lessons;
create trigger trg_lessons_updated_at
  before update on public.lessons
  for each row execute function public.set_updated_at();

create table if not exists public.topics (
  id uuid primary key default gen_random_uuid(),
  public_id text not null unique,
  lesson_id uuid references public.lessons(id) on delete cascade,
  title text not null,
  slug text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

drop trigger if exists trg_topics_updated_at on public.topics;
create trigger trg_topics_updated_at
  before update on public.topics
  for each row execute function public.set_updated_at();

-- ============================================================================
-- 3. source_documents & media_assets
-- ============================================================================

create table if not exists public.source_documents (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  storage_key text not null,
  mime_type text,
  checksum text,
  rights_status text not null default 'unknown'
    check (rights_status in ('original', 'licensed', 'reference_only', 'unknown')),
  notes text,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);

create table if not exists public.media_assets (
  id uuid primary key default gen_random_uuid(),
  public_id text not null unique,
  kind text not null check (kind in ('audio', 'image', 'pdf')),
  storage_key text not null,
  mime_type text,
  duration_ms int,
  rights_status text not null default 'unknown'
    check (rights_status in ('original', 'licensed', 'reference_only', 'unknown')),
  metadata jsonb not null default '{}'::jsonb,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);

-- ============================================================================
-- 4. content_items & content_versions
-- ============================================================================

create table if not exists public.content_items (
  id uuid primary key default gen_random_uuid(),
  public_id text not null unique,
  type text not null check (type in (
    'vocabulary', 'grammar', 'exercise', 'reading',
    'listening', 'writing', 'speaking'
  )),
  lesson_id uuid references public.lessons(id) on delete cascade,
  external_key text not null,
  sort_order int not null default 0,
  data jsonb not null,
  status text not null default 'draft'
    check (status in ('draft', 'review', 'published', 'archived')),
  rights_status text not null default 'unknown'
    check (rights_status in ('original', 'licensed', 'reference_only', 'unknown')),
  publishable boolean not null default false,
  schema_version int not null default 1,
  content_version text not null default 'v1',
  source_document_id uuid references public.source_documents(id) on delete set null,
  created_by uuid references public.profiles(id) on delete set null,
  updated_by uuid references public.profiles(id) on delete set null,
  reviewed_by uuid references public.profiles(id) on delete set null,
  published_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (type, external_key)
);

create index if not exists idx_content_items_lesson_type_status
  on public.content_items (lesson_id, type, status, sort_order);

create or replace function public.sync_content_item_publishable()
returns trigger
language plpgsql
as $$
begin
  -- Quyền xuất bản luôn suy ra từ rights_status, không tin client gửi lên
  new.publishable := (new.rights_status in ('original', 'licensed'));
  return new;
end;
$$;

drop trigger if exists trg_content_items_publishable on public.content_items;
create trigger trg_content_items_publishable
  before insert or update of rights_status on public.content_items
  for each row execute function public.sync_content_item_publishable();

drop trigger if exists trg_content_items_updated_at on public.content_items;
create trigger trg_content_items_updated_at
  before update on public.content_items
  for each row execute function public.set_updated_at();

create table if not exists public.content_versions (
  id uuid primary key default gen_random_uuid(),
  content_item_id uuid not null references public.content_items(id) on delete cascade,
  content_version text not null,
  data jsonb not null,
  status text not null,
  rights_status text not null,
  published_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);

create index if not exists idx_content_versions_item on public.content_versions (content_item_id, created_at desc);

-- ============================================================================
-- 5. import_batches & import_rows
-- ============================================================================

create table if not exists public.import_batches (
  id uuid primary key default gen_random_uuid(),
  lesson_id uuid references public.lessons(id) on delete set null,
  content_type text not null check (content_type in (
    'vocabulary', 'grammar', 'exercise', 'reading',
    'listening', 'writing', 'speaking'
  )),
  mode text not null default 'upsert' check (mode in ('insert', 'update', 'upsert')),
  status text not null default 'pending'
    check (status in ('pending', 'validated', 'committed', 'cancelled', 'failed')),
  source_document_id uuid references public.source_documents(id) on delete set null,
  summary jsonb not null default '{}'::jsonb,
  created_by uuid references public.profiles(id) on delete set null,
  committed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

drop trigger if exists trg_import_batches_updated_at on public.import_batches;
create trigger trg_import_batches_updated_at
  before update on public.import_batches
  for each row execute function public.set_updated_at();

create table if not exists public.import_rows (
  id uuid primary key default gen_random_uuid(),
  batch_id uuid not null references public.import_batches(id) on delete cascade,
  row_number int not null,
  external_key text,
  raw_data jsonb not null default '{}'::jsonb,
  normalized_data jsonb,
  errors jsonb not null default '[]'::jsonb,
  action text not null default 'pending',
  created_at timestamptz not null default now()
);

create index if not exists idx_import_rows_batch on public.import_rows (batch_id, row_number);

-- ============================================================================
-- 6. audit_logs
-- ============================================================================

create table if not exists public.audit_logs (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid references public.profiles(id) on delete set null,
  actor_email text,
  action text not null,
  entity_type text not null,
  entity_id text not null,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists idx_audit_logs_created on public.audit_logs (created_at desc);

-- ============================================================================
-- 7. Row Level Security (RLS)
-- ============================================================================

alter table public.profiles enable row level security;
alter table public.volumes enable row level security;
alter table public.lessons enable row level security;
alter table public.topics enable row level security;
alter table public.source_documents enable row level security;
alter table public.media_assets enable row level security;
alter table public.content_items enable row level security;
alter table public.content_versions enable row level security;
alter table public.import_batches enable row level security;
alter table public.import_rows enable row level security;
alter table public.audit_logs enable row level security;

-- profiles: user đọc chính mình; admin đọc tất cả
drop policy if exists "profiles_select_self_or_admin" on public.profiles;
create policy "profiles_select_self_or_admin" on public.profiles
  for select to authenticated
  using (id = auth.uid() or public.is_admin());

-- volumes: user đã đăng nhập đọc bản published; admin full
drop policy if exists "volumes_select_published" on public.volumes;
create policy "volumes_select_published" on public.volumes
  for select to authenticated
  using (status = 'published' or public.is_admin());

drop policy if exists "volumes_admin_all" on public.volumes;
create policy "volumes_admin_all" on public.volumes
  for all to authenticated
  using (public.is_admin())
  with check (public.is_admin());

-- lessons: user đọc bản published; admin full
drop policy if exists "lessons_select_published" on public.lessons;
create policy "lessons_select_published" on public.lessons
  for select to authenticated
  using (status = 'published' or public.is_admin());

drop policy if exists "lessons_admin_all" on public.lessons;
create policy "lessons_admin_all" on public.lessons
  for all to authenticated
  using (public.is_admin())
  with check (public.is_admin());

-- topics: user đọc nếu lesson published; admin full
drop policy if exists "topics_select_published" on public.topics;
create policy "topics_select_published" on public.topics
  for select to authenticated
  using (
    public.is_admin()
    or exists (
      select 1 from public.lessons l
      where l.id = topics.lesson_id and l.status = 'published'
    )
  );

drop policy if exists "topics_admin_all" on public.topics;
create policy "topics_admin_all" on public.topics
  for all to authenticated
  using (public.is_admin())
  with check (public.is_admin());

-- content_items: user chỉ đọc bản published & publishable; admin full
drop policy if exists "content_items_select_published" on public.content_items;
create policy "content_items_select_published" on public.content_items
  for select to authenticated
  using (
    public.is_admin()
    or (status = 'published' and publishable = true)
  );

drop policy if exists "content_items_admin_all" on public.content_items;
create policy "content_items_admin_all" on public.content_items
  for all to authenticated
  using (public.is_admin())
  with check (public.is_admin());

-- source_documents, media_assets, content_versions, import_batches, import_rows, audit_logs: admin only
drop policy if exists "source_documents_admin_all" on public.source_documents;
create policy "source_documents_admin_all" on public.source_documents
  for all to authenticated
  using (public.is_admin())
  with check (public.is_admin());

drop policy if exists "media_assets_admin_all" on public.media_assets;
create policy "media_assets_admin_all" on public.media_assets
  for all to authenticated
  using (public.is_admin())
  with check (public.is_admin());

drop policy if exists "content_versions_admin_all" on public.content_versions;
create policy "content_versions_admin_all" on public.content_versions
  for all to authenticated
  using (public.is_admin())
  with check (public.is_admin());

drop policy if exists "import_batches_admin_all" on public.import_batches;
create policy "import_batches_admin_all" on public.import_batches
  for all to authenticated
  using (public.is_admin())
  with check (public.is_admin());

drop policy if exists "import_rows_admin_all" on public.import_rows;
create policy "import_rows_admin_all" on public.import_rows
  for all to authenticated
  using (public.is_admin())
  with check (public.is_admin());

drop policy if exists "audit_logs_admin_all" on public.audit_logs;
create policy "audit_logs_admin_all" on public.audit_logs
  for all to authenticated
  using (public.is_admin())
  with check (public.is_admin());
