-- Job cost items include lines on customer orders, vendor orders (POs), invoices, and bills,
-- not just the job budget. Record which document a line is on (null = budget line) and the
-- budget line a document line belongs to, so totals stop double counting.
-- Safe before code: the sync skips these columns until this migration is applied.

alter table public.jt_cost_items
  add column if not exists document_id text,
  add column if not exists document_type text,
  add column if not exists document_status text,
  add column if not exists job_cost_item_id text;

create index if not exists jt_cost_items_budget_idx
  on public.jt_cost_items (job_id)
  where removed_at is null and document_id is null;

create index if not exists jt_cost_items_job_cost_item_idx
  on public.jt_cost_items (job_cost_item_id)
  where job_cost_item_id is not null;
