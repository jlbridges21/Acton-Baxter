-- Sam package 2026 (Operating Brief + Build Roadmap, 6 Nov 2026): the COO-owned task tables,
-- document register, compliance QA rules and flags, leadership facts, per-hire kit cases, and
-- the status/QA reports Sam posts.
--
--   ops_kit_versions   versioned copies of the CSV/JSON seed files; a new version becomes active
--                      only after a CEO/COO approval (ops_actions approve_item)
--   ops_kit_files      the package file Sam holds for each register row (in ops-documents), with
--                      the features Sam read from it
--   ops_qa_flags       current state of every compliance QA flag (by stable key)
--   ops_qa_events      raised / used / cleared / overridden / answered / escalated history
--   ops_kit_facts      facts leadership states (headcount, work cities, entity relationship …)
--   ops_kit_cases      one onboarding or offboarding run on the kit task table
--   ops_kit_reports    onboarding/offboarding status, QA register, and completion reports
--
-- Additive only. RLS on with no browser policies: server routes authorize every request.
-- Apply before deploying the code that uses it.

alter table public.ops_reminders drop constraint if exists ops_reminders_ref_type_check;
alter table public.ops_reminders
  add constraint ops_reminders_ref_type_check
  check (ref_type in (
    'contract', 'insurance', 'step', 'timecard', 'survey', 'lifecycle_step', 'compliance',
    'kit_case', 'kit_register'
  ));

create table if not exists public.ops_kit_versions (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in (
    'onboarding_tasks', 'offboarding_tasks', 'register', 'rules', 'backlog'
  )),
  version integer not null,
  content text not null,
  content_hash text not null,
  status text not null default 'draft'
    check (status in ('draft', 'pending_approval', 'active', 'superseded', 'rejected')),
  change_summary text not null default '',
  issues jsonb not null default '[]'::jsonb,
  action_id uuid references public.ops_actions (id) on delete set null,
  created_by uuid references public.profiles (id) on delete set null,
  created_by_label text,
  activated_at timestamptz,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  constraint ops_kit_versions_unique unique (kind, version)
);
create index if not exists ops_kit_versions_active_idx on public.ops_kit_versions (kind, status);

create table if not exists public.ops_kit_files (
  id uuid primary key default gen_random_uuid(),
  doc_id text not null,
  document_id uuid references public.ops_documents (id) on delete set null,
  filename text not null,
  sha256 text not null,
  edition_label text not null default '',
  features jsonb not null default '{}'::jsonb,
  active boolean not null default true,
  scanned_at timestamptz not null default timezone('utc', now()),
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);
create index if not exists ops_kit_files_doc_idx on public.ops_kit_files (doc_id, active);

create table if not exists public.ops_qa_flags (
  key text primary key,
  rule_id text not null,
  level text not null check (level in ('BLOCK', 'WARN', 'ASK')),
  scope text not null,
  doc_id text,
  subject text not null,
  evidence text not null,
  fix text not null default '',
  message text not null default '',
  clears_when text not null default '',
  status text not null default 'open'
    check (status in ('open', 'resolved', 'cleared', 'answered')),
  first_seen_at timestamptz not null default timezone('utc', now()),
  last_seen_at timestamptz not null default timezone('utc', now()),
  resolved_at timestamptz,
  cleared_by uuid references public.profiles (id) on delete set null,
  cleared_by_label text,
  cleared_note text,
  cleared_evidence text,
  answer jsonb,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);
create index if not exists ops_qa_flags_status_idx on public.ops_qa_flags (status, level);
create index if not exists ops_qa_flags_doc_idx on public.ops_qa_flags (doc_id);

create table if not exists public.ops_qa_events (
  id uuid primary key default gen_random_uuid(),
  flag_key text not null,
  doc_id text,
  level text,
  event text not null check (event in (
    'raised', 'resolved', 'used', 'cleared', 'reopened', 'overridden', 'answered', 'escalated'
  )),
  approval_id uuid,
  action_id uuid,
  actor_id uuid references public.profiles (id) on delete set null,
  actor_label text,
  note text,
  created_at timestamptz not null default timezone('utc', now())
);
create index if not exists ops_qa_events_flag_idx on public.ops_qa_events (flag_key, created_at desc);
create index if not exists ops_qa_events_doc_idx on public.ops_qa_events (doc_id, event, created_at desc);

create table if not exists public.ops_kit_facts (
  key text primary key,
  value jsonb not null,
  source text not null default '',
  set_by uuid references public.profiles (id) on delete set null,
  set_by_label text,
  set_at timestamptz not null default timezone('utc', now()),
  history jsonb not null default '[]'::jsonb
);

create table if not exists public.ops_kit_cases (
  id uuid primary key default gen_random_uuid(),
  instance_id uuid not null references public.ops_workflow_instances (id) on delete cascade,
  phase text not null check (phase in ('onboarding', 'offboarding')),
  reference text not null,
  person_id uuid references public.ops_people (id) on delete set null,
  entity_label text,
  task_version integer not null,
  register_version integer not null,
  facts jsonb not null default '{}'::jsonb,
  dates jsonb not null default '{}'::jsonb,
  windows jsonb not null default '{}'::jsonb,
  packet jsonb not null default '{}'::jsonb,
  filled jsonb not null default '{}'::jsonb,
  evaluation jsonb not null default '{}'::jsonb,
  last_evaluated_at timestamptz,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  constraint ops_kit_cases_instance_unique unique (instance_id),
  constraint ops_kit_cases_reference_unique unique (reference)
);

create table if not exists public.ops_kit_reports (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in (
    'onboarding_status', 'offboarding_status', 'qa_register', 'completion', 'annual'
  )),
  case_id uuid references public.ops_kit_cases (id) on delete cascade,
  period_key text not null,
  title text not null,
  content jsonb not null,
  posted jsonb,
  created_at timestamptz not null default timezone('utc', now())
);
create unique index if not exists ops_kit_reports_unique
  on public.ops_kit_reports (kind, coalesce(case_id, '00000000-0000-0000-0000-000000000000'::uuid), period_key);

do $$
declare t text;
begin
  foreach t in array array[
    'ops_kit_versions', 'ops_kit_files', 'ops_qa_flags', 'ops_kit_cases'
  ] loop
    execute format('drop trigger if exists %I on public.%I', t || '_set_updated_at', t);
    execute format('create trigger %I before update on public.%I for each row execute function public.set_updated_at()', t || '_set_updated_at', t);
  end loop;
  foreach t in array array[
    'ops_kit_versions', 'ops_kit_files', 'ops_qa_flags', 'ops_qa_events', 'ops_kit_facts',
    'ops_kit_cases', 'ops_kit_reports'
  ] loop
    execute format('alter table public.%I enable row level security', t);
  end loop;
end $$;
