-- =====================================================================
-- Portfolio contact form + admin dashboard: database setup for Supabase
-- Run this once in Supabase: Dashboard > SQL Editor > New query > paste > Run.
-- It is safe to run again: it only creates what is missing and replaces functions/policies.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Tables
-- ---------------------------------------------------------------------

-- One row per contact form submission
create table if not exists public.leads (
  id            uuid primary key default gen_random_uuid(),
  submission_id uuid not null unique,              -- made by the browser; the same id is reused on retries, so no duplicates
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  name          text not null check (char_length(name) between 1 and 100),
  email         text not null check (char_length(email) between 3 and 150),
  subject       text not null check (char_length(subject) between 1 and 150),
  message       text not null check (char_length(message) between 10 and 5000),
  status        text not null default 'new' check (status in ('new', 'read', 'replied', 'archived')),
  notes         text not null default '' check (char_length(notes) <= 5000),  -- private admin notes
  email_status  text not null default 'pending' check (email_status in ('pending', 'accepted', 'failed')),
  email_error   text check (char_length(email_error) <= 300),
  ip_hash       text,                                -- salted SHA-256 of the visitor's IP (only for rate limiting, never the IP itself)
  user_agent    text check (char_length(user_agent) <= 300)
);

create index if not exists leads_created_at_idx on public.leads (created_at desc);
create index if not exists leads_ip_hash_created_at_idx on public.leads (ip_hash, created_at desc);

-- Accounts allowed to use the dashboard (add your own user id once, see the setup guide)
create table if not exists public.admins (
  user_id    uuid primary key references auth.users (id) on delete cascade,
  created_at timestamptz not null default now()
);

-- Keep updated_at current
create or replace function public.touch_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists leads_touch_updated_at on public.leads;
create trigger leads_touch_updated_at
  before update on public.leads
  for each row execute function public.touch_updated_at();

-- ---------------------------------------------------------------------
-- 2. Who is an admin?
--    Signed in + listed in public.admins + finished the authenticator-app step (aal2).
-- ---------------------------------------------------------------------
create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(auth.jwt() ->> 'aal', '') = 'aal2'
     and exists (select 1 from public.admins a where a.user_id = auth.uid());
$$;

-- ---------------------------------------------------------------------
-- 3. Row Level Security: nobody can touch the tables except
--    - the server function (service role, bypasses RLS), and
--    - a signed-in admin who passed MFA (read, update status/notes, delete).
-- ---------------------------------------------------------------------
alter table public.leads enable row level security;
alter table public.admins enable row level security;  -- no policies: not readable or writable through the API at all

drop policy if exists "Admins can read leads" on public.leads;
create policy "Admins can read leads" on public.leads
  for select to authenticated using (public.is_admin());

drop policy if exists "Admins can update leads" on public.leads;
create policy "Admins can update leads" on public.leads
  for update to authenticated using (public.is_admin()) with check (public.is_admin());

drop policy if exists "Admins can delete leads" on public.leads;
create policy "Admins can delete leads" on public.leads
  for delete to authenticated using (public.is_admin());

-- Table permissions (RLS above decides which rows). Visitors (anon) get nothing.
-- Written out in full so it also works in projects where "automatically expose new tables" is switched off.
grant usage on schema public to anon, authenticated, service_role;
revoke all on public.leads from anon, authenticated;
revoke all on public.admins from anon, authenticated;
grant select, insert, update, delete on public.leads to service_role;  -- the server (Vercel function) only
grant select, delete on public.leads to authenticated;
grant update (status, notes) on public.leads to authenticated;  -- admins may change only these two columns

-- ---------------------------------------------------------------------
-- 4. Saving a submission (called only by the Vercel function with the service role key)
--    - same submission_id again = returns the existing lead, never a duplicate
--    - rate limits: 5 per 10 minutes per visitor, 100 per hour in total
-- ---------------------------------------------------------------------
create or replace function public.submit_lead(
  p_submission_id uuid,
  p_name text,
  p_email text,
  p_subject text,
  p_message text,
  p_ip_hash text,
  p_user_agent text
)
returns table (lead_id uuid, duplicate boolean)
language plpgsql
set search_path = ''
as $$
declare
  v_id uuid;
begin
  select l.id into v_id from public.leads l where l.submission_id = p_submission_id;
  if found then
    return query select v_id, true;
    return;
  end if;

  if p_ip_hash is not null and (
    select count(*) from public.leads l
    where l.ip_hash = p_ip_hash and l.created_at > now() - interval '10 minutes'
  ) >= 5 then
    raise exception 'rate_limited' using errcode = 'P0001', hint = 'per_visitor';
  end if;

  if (select count(*) from public.leads l where l.created_at > now() - interval '1 hour') >= 100 then
    raise exception 'rate_limited' using errcode = 'P0001', hint = 'global';
  end if;

  insert into public.leads (submission_id, name, email, subject, message, ip_hash, user_agent)
  values (p_submission_id, p_name, p_email, p_subject, p_message, p_ip_hash, left(p_user_agent, 300))
  on conflict (submission_id) do nothing
  returning id into v_id;

  if v_id is null then  -- a parallel retry inserted it a moment ago
    select l.id into v_id from public.leads l where l.submission_id = p_submission_id;
    return query select v_id, true;
    return;
  end if;

  return query select v_id, false;
end;
$$;

-- Recording what Web3Forms answered ("accepted" is not the same as delivered to the inbox).
-- Only changes a lead that is still 'pending' and less than an hour old.
create or replace function public.set_email_status(
  p_submission_id uuid,
  p_status text,
  p_error text default null
)
returns boolean
language plpgsql
set search_path = ''
as $$
begin
  if p_status not in ('accepted', 'failed') then
    raise exception 'invalid_status' using errcode = 'P0001';
  end if;

  update public.leads l
     set email_status = p_status,
         email_error  = case when p_status = 'failed' then left(p_error, 300) else null end
   where l.submission_id = p_submission_id
     and l.email_status = 'pending'
     and l.created_at > now() - interval '1 hour';

  return found;
end;
$$;

-- Function permissions: the two "write" functions are for the server only
revoke all on function public.submit_lead(uuid, text, text, text, text, text, text) from public, anon, authenticated;
revoke all on function public.set_email_status(uuid, text, text) from public, anon, authenticated;
grant execute on function public.submit_lead(uuid, text, text, text, text, text, text) to service_role;
grant execute on function public.set_email_status(uuid, text, text) to service_role;

revoke all on function public.is_admin() from public, anon;
grant execute on function public.is_admin() to authenticated;  -- the dashboard asks "am I an admin?"

revoke all on function public.touch_updated_at() from public, anon, authenticated;
