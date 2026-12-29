-- ============================================================
-- حلاقي (Halaqi) v2 - Hardened Supabase Schema, Daily Reset & RPCs
-- Paste and run this file in Supabase -> SQL Editor.
-- Safe to run multiple times (idempotent) on a fresh OR existing v1 database.
-- ============================================================

-- Extensions (Supabase usually places pgcrypto inside `extensions` or `public`)
create extension if not exists pgcrypto;

-- ------------------------------------------------------------
-- Helper Functions
-- ------------------------------------------------------------

create or replace function public.tripoli_today()
returns date
language sql
stable
as $$
  select (now() at time zone 'Africa/Tripoli')::date;
$$;

create or replace function public.normalize_libyan_phone(p_input text)
returns text
language plpgsql
immutable
as $$
declare
  v_clean text;
begin
  if p_input is null then
    return '';
  end if;
  -- Convert Eastern Arabic & Persian numerals to Western ASCII digits
  v_clean := translate(
    p_input,
    '٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹',
    '01234567890123456789'
  );
  -- Keep digits only
  v_clean := regexp_replace(v_clean, '[^0-9]', '', 'g');
  -- Normalize international Libya prefix (00218... / 218...) to local 0...
  if v_clean like '00218%' and length(v_clean) >= 14 then
    v_clean := '0' || substring(v_clean from 6);
  elsif v_clean like '218%' and length(v_clean) >= 12 then
    v_clean := '0' || substring(v_clean from 4);
  end if;
  return v_clean;
end;
$$;

create or replace function public.build_salon_slug(p_phone text, p_id uuid)
returns text
language sql
immutable
as $$
  select coalesce(
    nullif(public.normalize_libyan_phone(p_phone), ''),
    'salon-' || substr(replace(p_id::text, '-', ''), 1, 8)
  );
$$;

-- ------------------------------------------------------------
-- 1. Salons Table
-- ------------------------------------------------------------
create table if not exists public.salons (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  phone text not null unique,
  mode text not null default 'solo' check (mode in ('solo', 'salon')),
  status text not null default 'open' check (status in ('open', 'paused', 'prayer', 'meal', 'left', 'off_today')),
  kids_price numeric(10, 2) not null default 15,
  kids_duration integer not null default 15,
  next_ticket integer not null default 1,
  created_at timestamptz not null default now()
);

alter table public.salons add column if not exists slug text;
alter table public.salons add column if not exists status_until timestamptz;
alter table public.salons add column if not exists grace_minutes integer not null default 10;
alter table public.salons add column if not exists pin_hash text;
alter table public.salons add column if not exists working_hours jsonb not null default '{"open":"09:00","close":"23:00"}'::jsonb;
alter table public.salons add column if not exists updated_at timestamptz not null default now();

-- Backfill slugs safely
update public.salons
   set slug = public.build_salon_slug(phone, id)
 where slug is null or trim(slug) = '';

create unique index if not exists idx_salons_slug_unique on public.salons(slug);

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'chk_salons_kids_price') then
    alter table public.salons add constraint chk_salons_kids_price check (kids_price >= 0);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'chk_salons_kids_duration') then
    alter table public.salons add constraint chk_salons_kids_duration check (kids_duration between 1 and 240);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'chk_salons_grace_minutes') then
    alter table public.salons add constraint chk_salons_grace_minutes check (grace_minutes between 1 and 60);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'chk_salons_next_ticket') then
    alter table public.salons add constraint chk_salons_next_ticket check (next_ticket >= 1);
  end if;
end;
$$;

-- ------------------------------------------------------------
-- 2. Salon Sessions & Daily Counters
-- ------------------------------------------------------------
create table if not exists public.salon_sessions (
  token text primary key,
  salon_id uuid not null references public.salons(id) on delete cascade,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '30 days')
);

create index if not exists idx_salon_sessions_salon on public.salon_sessions(salon_id, expires_at);

create table if not exists public.salon_daily_counters (
  salon_id uuid not null references public.salons(id) on delete cascade,
  queue_date date not null,
  next_ticket integer not null default 101 check (next_ticket >= 1),
  primary key (salon_id, queue_date)
);

-- ------------------------------------------------------------
-- 3. Barbers Table
-- ------------------------------------------------------------
create table if not exists public.barbers (
  id uuid primary key default gen_random_uuid(),
  salon_id uuid not null references public.salons(id) on delete cascade,
  name text not null,
  role text not null default 'حلاق',
  rating numeric(2, 1) not null default 4.9,
  active boolean not null default true,
  created_at timestamptz not null default now()
);

alter table public.barbers add column if not exists rating_count integer not null default 0;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'chk_barbers_rating') then
    alter table public.barbers add constraint chk_barbers_rating check (rating between 1 and 5);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'chk_barbers_rating_count') then
    alter table public.barbers add constraint chk_barbers_rating_count check (rating_count >= 0);
  end if;
end;
$$;

create index if not exists idx_barbers_salon_id on public.barbers(salon_id);

-- ------------------------------------------------------------
-- 4. Services Table
-- ------------------------------------------------------------
create table if not exists public.services (
  id uuid primary key default gen_random_uuid(),
  salon_id uuid not null references public.salons(id) on delete cascade,
  name text not null,
  price numeric(10, 2) not null,
  duration integer not null default 20,
  created_at timestamptz not null default now()
);

alter table public.services add column if not exists active boolean not null default true;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'chk_services_price') then
    alter table public.services add constraint chk_services_price check (price > 0);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'chk_services_duration') then
    alter table public.services add constraint chk_services_duration check (duration between 1 and 480);
  end if;
end;
$$;

create index if not exists idx_services_salon_id on public.services(salon_id);

-- ------------------------------------------------------------
-- 5. Appointments / Live Queue Table
-- ------------------------------------------------------------
create table if not exists public.appointments (
  id uuid primary key default gen_random_uuid(),
  salon_id uuid not null references public.salons(id) on delete cascade,
  barber_id uuid references public.barbers(id) on delete set null,
  service_id uuid references public.services(id) on delete set null,
  service_name text not null,
  barber_name text not null,
  ticket_number integer not null,
  customer_name text not null,
  customer_phone text not null default '—',
  kids_count integer not null default 0,
  total_price numeric(10, 2) not null,
  duration_minutes integer not null default 20,
  status text not null default 'waiting',
  created_at timestamptz not null default now()
);

alter table public.appointments add column if not exists queue_date date;
alter table public.appointments add column if not exists cancel_token text;
alter table public.appointments add column if not exists services_json jsonb not null default '[]'::jsonb;
alter table public.appointments add column if not exists sort_order integer;
alter table public.appointments add column if not exists called_at timestamptz;
alter table public.appointments add column if not exists started_at timestamptz;
alter table public.appointments add column if not exists completed_at timestamptz;
alter table public.appointments add column if not exists is_walkin boolean not null default false;
alter table public.appointments add column if not exists rating_submitted boolean not null default false;
alter table public.appointments add column if not exists updated_at timestamptz not null default now();

-- Backfill existing v1 appointments safely
update public.appointments
   set queue_date = (created_at at time zone 'Africa/Tripoli')::date
 where queue_date is null;

alter table public.appointments
  alter column queue_date set default ((now() at time zone 'Africa/Tripoli')::date);
alter table public.appointments
  alter column queue_date set not null;

update public.appointments
   set cancel_token = replace(gen_random_uuid()::text, '-', '')
 where cancel_token is null or trim(cancel_token) = '';

alter table public.appointments
  alter column cancel_token set default replace(gen_random_uuid()::text, '-', '');
alter table public.appointments
  alter column cancel_token set not null;

update public.appointments
   set sort_order = ticket_number * 10
 where sort_order is null;

alter table public.appointments
  alter column sort_order set default 1010;
alter table public.appointments
  alter column sort_order set not null;

update public.appointments
   set services_json = jsonb_build_array(
     jsonb_build_object(
       'id', service_id,
       'name', service_name,
       'price', greatest(total_price, 0),
       'duration', greatest(duration_minutes, 1)
     )
   )
 where services_json = '[]'::jsonb or services_json is null;

-- Update status check constraint to include `no_show`
do $$
declare
  c record;
begin
  for c in
    select conname
      from pg_constraint
     where conrelid = 'public.appointments'::regclass
       and contype = 'c'
       and pg_get_constraintdef(oid) ilike '%status%'
  loop
    execute format('alter table public.appointments drop constraint %I', c.conname);
  end loop;
  alter table public.appointments
    add constraint chk_appointments_status
    check (status in ('waiting', 'in_progress', 'done', 'cancelled', 'no_show'));
end;
$$;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'chk_appointments_kids_count') then
    alter table public.appointments add constraint chk_appointments_kids_count check (kids_count between 0 and 4);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'chk_appointments_total_price') then
    alter table public.appointments add constraint chk_appointments_total_price check (total_price >= 0);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'chk_appointments_duration') then
    alter table public.appointments add constraint chk_appointments_duration check (duration_minutes between 1 and 720);
  end if;
end;
$$;

-- Deduplicate any legacy ticket collisions before adding unique index
do $$
declare
  rec record;
  v_max integer;
begin
  for rec in
    select id, salon_id, queue_date
      from (
        select id, salon_id, queue_date,
               row_number() over (partition by salon_id, queue_date, ticket_number order by created_at, id) as rn
          from public.appointments
      ) t
     where t.rn > 1
  loop
    select coalesce(max(ticket_number), 100) + 1
      into v_max
      from public.appointments
     where salon_id = rec.salon_id and queue_date = rec.queue_date;
    update public.appointments
       set ticket_number = v_max,
           sort_order = v_max * 10
     where id = rec.id;
  end loop;
end;
$$;

-- Drop legacy non-daily unique index if present so daily ticket resets never collide
drop index if exists public.uq_appointments_salon_ticket;

create unique index if not exists idx_appointments_salon_date_ticket_unique
  on public.appointments(salon_id, queue_date, ticket_number);
create index if not exists idx_appointments_salon_date_status
  on public.appointments(salon_id, queue_date, status, barber_id, sort_order);

-- Seed daily counters from any existing today rows
insert into public.salon_daily_counters (salon_id, queue_date, next_ticket)
select salon_id, queue_date, coalesce(max(ticket_number), 100) + 1
  from public.appointments
 group by salon_id, queue_date
on conflict (salon_id, queue_date)
do update set next_ticket = greatest(public.salon_daily_counters.next_ticket, excluded.next_ticket);

-- ------------------------------------------------------------
-- 6. Notifications, Reviews, Push Subscriptions, Queue Events
-- ------------------------------------------------------------
create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
  salon_id uuid not null references public.salons(id) on delete cascade,
  target_role text not null check (target_role in ('barber', 'customer')),
  appointment_id uuid references public.appointments(id) on delete set null,
  title text not null,
  body text not null,
  is_read boolean not null default false,
  created_at timestamptz not null default now()
);

create index if not exists idx_notifications_salon_created
  on public.notifications(salon_id, created_at desc);
create index if not exists idx_notifications_appointment
  on public.notifications(appointment_id);

create table if not exists public.reviews (
  id uuid primary key default gen_random_uuid(),
  salon_id uuid not null references public.salons(id) on delete cascade,
  barber_id uuid references public.barbers(id) on delete set null,
  appointment_id uuid not null unique references public.appointments(id) on delete cascade,
  rating integer not null check (rating between 1 and 5),
  comment text not null default '',
  created_at timestamptz not null default now()
);

create index if not exists idx_reviews_salon_created on public.reviews(salon_id, created_at desc);
create index if not exists idx_reviews_barber on public.reviews(barber_id);

create table if not exists public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  salon_id uuid not null references public.salons(id) on delete cascade,
  target_role text not null check (target_role in ('barber', 'customer')),
  appointment_id uuid references public.appointments(id) on delete cascade,
  endpoint text not null unique,
  p256dh text not null,
  auth text not null,
  created_at timestamptz not null default now()
);

create index if not exists idx_push_subs_salon_role on public.push_subscriptions(salon_id, target_role);
create index if not exists idx_push_subs_appointment on public.push_subscriptions(appointment_id);

-- PII-free Realtime signal table (max 5 rows per salon)
create table if not exists public.queue_events (
  salon_id uuid not null references public.salons(id) on delete cascade,
  event_type text not null check (event_type in ('salons', 'barbers', 'services', 'appointments', 'notifications', 'reviews')),
  seq bigint not null default 1,
  updated_at timestamptz not null default now(),
  primary key (salon_id, event_type)
);

-- ------------------------------------------------------------
-- Trigger to emit PII-free Realtime signals
-- ------------------------------------------------------------
create or replace function public.touch_queue_event()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_salon_id uuid;
  v_type text := tg_argv[0];
begin
  if tg_table_name = 'salons' then
    v_salon_id := coalesce(new.id, old.id);
  else
    v_salon_id := coalesce(new.salon_id, old.salon_id);
  end if;

  if v_salon_id is not null then
    -- Skip signal if parent salon was just deleted (cascade)
    if exists (select 1 from public.salons where id = v_salon_id) then
      insert into public.queue_events (salon_id, event_type, seq, updated_at)
      values (v_salon_id, v_type, 1, now())
      on conflict (salon_id, event_type)
      do update set seq = public.queue_events.seq + 1, updated_at = now();
    end if;
  end if;

  return coalesce(new, old);
end;
$$;

drop trigger if exists trg_salons_queue_event on public.salons;
create trigger trg_salons_queue_event
  after insert or update on public.salons
  for each row execute function public.touch_queue_event('salons');

drop trigger if exists trg_barbers_queue_event on public.barbers;
create trigger trg_barbers_queue_event
  after insert or update or delete on public.barbers
  for each row execute function public.touch_queue_event('barbers');

drop trigger if exists trg_services_queue_event on public.services;
create trigger trg_services_queue_event
  after insert or update or delete on public.services
  for each row execute function public.touch_queue_event('services');

drop trigger if exists trg_appointments_queue_event on public.appointments;
create trigger trg_appointments_queue_event
  after insert or update or delete on public.appointments
  for each row execute function public.touch_queue_event('appointments');

drop trigger if exists trg_notifications_queue_event on public.notifications;
create trigger trg_notifications_queue_event
  after insert or update or delete on public.notifications
  for each row execute function public.touch_queue_event('notifications');

drop trigger if exists trg_reviews_queue_event on public.reviews;
create trigger trg_reviews_queue_event
  after insert or update or delete on public.reviews
  for each row execute function public.touch_queue_event('reviews');

-- ------------------------------------------------------------
-- Strict Row Level Security & Minimal Grants
-- ------------------------------------------------------------
grant usage on schema public to anon, authenticated;

-- Revoke broad v1 table grants
revoke all on table
  public.salons,
  public.salon_sessions,
  public.salon_daily_counters,
  public.barbers,
  public.services,
  public.appointments,
  public.notifications,
  public.reviews,
  public.push_subscriptions
from anon, authenticated;

-- Allow anon/authenticated to listen ONLY to PII-free queue_events
grant select on table public.queue_events to anon, authenticated;

alter table public.salons enable row level security;
alter table public.salon_sessions enable row level security;
alter table public.salon_daily_counters enable row level security;
alter table public.barbers enable row level security;
alter table public.services enable row level security;
alter table public.appointments enable row level security;
alter table public.notifications enable row level security;
alter table public.reviews enable row level security;
alter table public.push_subscriptions enable row level security;
alter table public.queue_events enable row level security;

-- Drop old open v1 policies
drop policy if exists "Public read/write salons" on public.salons;
drop policy if exists "Public read/write barbers" on public.barbers;
drop policy if exists "Public read/write services" on public.services;
drop policy if exists "Public read/write appointments" on public.appointments;
drop policy if exists "Public read/write notifications" on public.notifications;

-- Only queue_events is directly readable by clients (contains zero PII)
drop policy if exists "Public read queue events" on public.queue_events;
create policy "Public read queue events"
  on public.queue_events for select
  to anon, authenticated
  using (true);

-- ------------------------------------------------------------
-- Internal Security & Serialization Helpers
-- ------------------------------------------------------------

create or replace function public._salon_public_json(s public.salons)
returns jsonb
language sql
immutable
as $$
  select jsonb_build_object(
    'id', s.id,
    'name', s.name,
    'phone', s.phone,
    'slug', s.slug,
    'mode', s.mode,
    'status', s.status,
    'status_until', s.status_until,
    'kids_price', s.kids_price,
    'kids_duration', s.kids_duration,
    'grace_minutes', s.grace_minutes,
    'working_hours', s.working_hours,
    'has_pin', (s.pin_hash is not null),
    'next_ticket', s.next_ticket
  );
$$;

create or replace function public._require_salon_session(
  p_salon_id uuid,
  p_session_token text
)
returns void
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_valid boolean;
begin
  if p_salon_id is null or p_session_token is null or trim(p_session_token) = '' then
    raise exception 'UNAUTHORIZED: Missing salon session';
  end if;

  select exists (
    select 1
      from public.salon_sessions
     where token = p_session_token
       and salon_id = p_salon_id
       and expires_at > now()
  ) into v_valid;

  if not v_valid then
    raise exception 'UNAUTHORIZED: Invalid or expired salon session';
  end if;
end;
$$;

create or replace function public._allocate_daily_ticket(
  p_salon_id uuid,
  p_queue_date date
)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_ticket integer;
begin
  insert into public.salon_daily_counters (salon_id, queue_date, next_ticket)
  values (p_salon_id, p_queue_date, 102)
  on conflict (salon_id, queue_date)
  do update set next_ticket = public.salon_daily_counters.next_ticket + 1
  returning next_ticket - 1 into v_ticket;

  update public.salons
     set next_ticket = v_ticket + 1,
         updated_at = now()
   where id = p_salon_id;

  return v_ticket;
end;
$$;

create or replace function public._pick_barber_for_salon(
  p_salon_id uuid,
  p_barber_id uuid,
  p_queue_date date
)
returns public.barbers
language plpgsql
security definer
set search_path = public
as $$
declare
  v_barber public.barbers;
begin
  if p_barber_id is not null then
    select * into v_barber
      from public.barbers
     where id = p_barber_id
       and salon_id = p_salon_id
       and active = true
     limit 1;
    if v_barber.id is null then
      raise exception 'BARBER_NOT_FOUND';
    end if;
    return v_barber;
  end if;

  -- "Any available barber": choose active barber with least queued minutes today
  select b.* into v_barber
    from public.barbers b
    left join (
      select barber_id,
             coalesce(sum(duration_minutes), 0) as wait_mins,
             count(*) as wait_cnt
        from public.appointments
       where salon_id = p_salon_id
         and queue_date = p_queue_date
         and status in ('waiting', 'in_progress')
       group by barber_id
    ) q on q.barber_id = b.id
   where b.salon_id = p_salon_id
     and b.active = true
   order by coalesce(q.wait_mins, 0) asc, coalesce(q.wait_cnt, 0) asc, b.created_at asc
   limit 1;

  if v_barber.id is null then
    raise exception 'NO_ACTIVE_BARBERS';
  end if;

  return v_barber;
end;
$$;

-- Internal functions should never be directly callable by anon/authenticated
revoke all on function public._require_salon_session(uuid, text) from public, anon, authenticated;
revoke all on function public._allocate_daily_ticket(uuid, date) from public, anon, authenticated;
revoke all on function public._pick_barber_for_salon(uuid, uuid, date) from public, anon, authenticated;
revoke all on function public._salon_public_json(public.salons) from public, anon, authenticated;
revoke all on function public.touch_queue_event() from public, anon, authenticated;

-- ------------------------------------------------------------
-- Public Customer RPCs
-- ------------------------------------------------------------

-- 1. Lightweight directory with today's waiting counts (no PII, no full row scan)
create or replace function public.get_salon_directory()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_today date := public.tripoli_today();
begin
  return coalesce((
    select jsonb_agg(
      public._salon_public_json(s) || jsonb_build_object(
        'waiting_count', coalesce(w.waiting_count, 0),
        'active_barbers_count', coalesce(bc.cnt, 0)
      )
      order by s.created_at asc
    )
      from public.salons s
      left join (
        select salon_id, count(*)::integer as waiting_count
          from public.appointments
         where queue_date = v_today
           and status = 'waiting'
         group by salon_id
      ) w on w.salon_id = s.id
      left join (
        select salon_id, count(*)::integer as cnt
          from public.barbers
         where active = true
         group by salon_id
      ) bc on bc.salon_id = s.id
  ), '[]'::jsonb);
end;
$$;

-- 2. Resolve salon by QR slug or phone
create or replace function public.get_salon_by_slug_or_phone(p_query text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_raw text := lower(trim(coalesce(p_query, '')));
  v_norm text := public.normalize_libyan_phone(p_query);
  v_salon public.salons;
begin
  if v_raw = '' then
    return null;
  end if;

  select * into v_salon
    from public.salons
   where lower(slug) = v_raw
      or (v_norm <> '' and public.normalize_libyan_phone(phone) = v_norm)
   limit 1;

  if v_salon.id is null then
    return null;
  end if;

  return public._salon_public_json(v_salon);
end;
$$;

-- 3. Public salon snapshot (anonymized live queue + active barbers/services + reviews)
create or replace function public.get_salon_public_snapshot(p_salon_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_today date := public.tripoli_today();
  v_salon public.salons;
begin
  select * into v_salon from public.salons where id = p_salon_id;
  if v_salon.id is null then
    raise exception 'SALON_NOT_FOUND';
  end if;

  return jsonb_build_object(
    'queue_date', v_today,
    'salon', public._salon_public_json(v_salon),
    'barbers', coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'id', b.id,
          'salon_id', b.salon_id,
          'name', b.name,
          'role', b.role,
          'rating', b.rating,
          'rating_count', b.rating_count,
          'active', b.active
        )
        order by b.created_at asc
      )
        from public.barbers b
       where b.salon_id = p_salon_id
         and b.active = true
    ), '[]'::jsonb),
    'services', coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'id', sv.id,
          'salon_id', sv.salon_id,
          'name', sv.name,
          'price', sv.price,
          'duration', sv.duration,
          'active', sv.active
        )
        order by sv.created_at asc
      )
        from public.services sv
       where sv.salon_id = p_salon_id
         and sv.active = true
    ), '[]'::jsonb),
    -- Anonymized queue entries (no customer_name, no customer_phone!)
    'queue', coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'id', a.id,
          'barber_id', a.barber_id,
          'ticket_number', a.ticket_number,
          'sort_order', a.sort_order,
          'duration_minutes', a.duration_minutes,
          'status', a.status,
          'called_at', a.called_at
        )
        order by a.sort_order asc, a.ticket_number asc
      )
        from public.appointments a
       where a.salon_id = p_salon_id
         and a.queue_date = v_today
         and a.status in ('waiting', 'in_progress')
    ), '[]'::jsonb),
    'recent_reviews', coalesce((
      select jsonb_agg(r_row order by r_row.created_at desc)
        from (
          select r.id, r.barber_id, b.name as barber_name, r.rating, r.comment, r.created_at
            from public.reviews r
            left join public.barbers b on b.id = r.barber_id
           where r.salon_id = p_salon_id
           order by r.created_at desc
           limit 10
        ) r_row
    ), '[]'::jsonb)
  );
end;
$$;

-- Drop legacy v1 client-trusted-price overload if present
drop function if exists public.book_appointment(
  uuid, uuid, uuid, text, text, text, text, integer, numeric, integer
);

-- 4. Server-validated atomic booking (supports multi-service + "any available barber"!)
create or replace function public.book_appointment(
  p_salon_id uuid,
  p_barber_id uuid,
  p_service_ids uuid[],
  p_customer_name text,
  p_customer_phone text default '',
  p_kids_count integer default 0
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_today date := public.tripoli_today();
  v_salon public.salons;
  v_barber public.barbers;
  v_clean_name text := trim(coalesce(p_customer_name, ''));
  v_clean_phone text := public.normalize_libyan_phone(p_customer_phone);
  v_kids integer := least(greatest(coalesce(p_kids_count, 0), 0), 4);
  v_services_json jsonb;
  v_first_service_id uuid;
  v_service_names text;
  v_services_price numeric(10, 2);
  v_services_duration integer;
  v_total_price numeric(10, 2);
  v_total_duration integer;
  v_ticket integer;
  v_appt public.appointments;
  v_svc_count integer;
begin
  if v_clean_name = '' or length(v_clean_name) > 80 then
    raise exception 'INVALID_CUSTOMER_NAME';
  end if;

  if p_service_ids is null or array_length(p_service_ids, 1) is null then
    raise exception 'NO_SERVICES_SELECTED';
  end if;

  select * into v_salon from public.salons where id = p_salon_id;
  if v_salon.id is null then
    raise exception 'SALON_NOT_FOUND';
  end if;

  if v_salon.status <> 'open' then
    raise exception 'SALON_CLOSED';
  end if;

  -- Fetch authoritative prices and durations strictly from DB
  select
    count(*),
    (array_agg(sv.id order by sv.created_at))[1],
    string_agg(sv.name, ' + ' order by sv.created_at),
    coalesce(sum(sv.price), 0),
    coalesce(sum(sv.duration), 0),
    coalesce(
      jsonb_agg(
        jsonb_build_object(
          'id', sv.id,
          'name', sv.name,
          'price', sv.price,
          'duration', sv.duration
        )
        order by sv.created_at
      ),
      '[]'::jsonb
    )
    into v_svc_count, v_first_service_id, v_service_names, v_services_price, v_services_duration, v_services_json
    from public.services sv
   where sv.salon_id = p_salon_id
     and sv.active = true
     and sv.id = any(p_service_ids);

  if v_svc_count = 0 then
    raise exception 'INVALID_SERVICES';
  end if;

  v_barber := public._pick_barber_for_salon(p_salon_id, p_barber_id, v_today);

  v_total_price := v_services_price + (v_kids * v_salon.kids_price);
  v_total_duration := greatest(v_services_duration + (v_kids * v_salon.kids_duration), 1);

  v_ticket := public._allocate_daily_ticket(p_salon_id, v_today);

  insert into public.appointments (
    salon_id,
    barber_id,
    service_id,
    service_name,
    services_json,
    barber_name,
    ticket_number,
    sort_order,
    queue_date,
    customer_name,
    customer_phone,
    kids_count,
    total_price,
    duration_minutes,
    status,
    is_walkin
  )
  values (
    p_salon_id,
    v_barber.id,
    v_first_service_id,
    v_service_names,
    v_services_json,
    v_barber.name,
    v_ticket,
    v_ticket * 10,
    v_today,
    v_clean_name,
    case when v_clean_phone = '' then '—' else v_clean_phone end,
    v_kids,
    v_total_price,
    v_total_duration,
    'waiting',
    false
  )
  returning * into v_appt;

  -- Create targeted barber notification on the server
  insert into public.notifications (salon_id, target_role, appointment_id, title, body)
  values (
    p_salon_id,
    'barber',
    v_appt.id,
    'حجز جديد #' || v_appt.ticket_number,
    v_appt.customer_name || ' — ' || v_appt.service_name ||
      case when v_appt.kids_count > 0 then ' (+' || v_appt.kids_count || ' أطفال)' else '' end ||
      ' • ' || v_appt.barber_name
  );

  return jsonb_build_object(
    'appointment', to_jsonb(v_appt),
    'next_ticket', v_ticket + 1
  );
end;
$$;

-- 5. Fetch ONLY the calling customer's tickets + their personal notifications
create or replace function public.get_my_appointments(p_tokens jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_appts jsonb;
  v_notifs jsonb;
begin
  if p_tokens is null or jsonb_typeof(p_tokens) <> 'array' or jsonb_array_length(p_tokens) = 0 then
    return jsonb_build_object('appointments', '[]'::jsonb, 'notifications', '[]'::jsonb);
  end if;

  with req as (
    select (elem->>'id')::uuid as id,
           elem->>'cancel_token' as token
      from jsonb_array_elements(p_tokens) as elem
     where coalesce(elem->>'id', '') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
       and coalesce(elem->>'cancel_token', '') <> ''
  ),
  matched as (
    select a.*,
           s.name as salon_name,
           s.phone as salon_phone,
           s.grace_minutes as salon_grace_minutes
      from public.appointments a
      join req on req.id = a.id and req.token = a.cancel_token
      join public.salons s on s.id = a.salon_id
  )
  select coalesce(jsonb_agg(
    (to_jsonb(m) - 'cancel_token') || jsonb_build_object(
      'cancel_token', m.cancel_token,
      'salon_name', m.salon_name,
      'salon_phone', m.salon_phone,
      'grace_minutes', m.salon_grace_minutes,
      'ahead_count', (
        select count(*)::integer
          from public.appointments x
         where x.salon_id = m.salon_id
           and x.queue_date = m.queue_date
           and x.status = 'waiting'
           and (m.barber_id is null or x.barber_id = m.barber_id)
           and (x.sort_order < m.sort_order or (x.sort_order = m.sort_order and x.ticket_number < m.ticket_number))
      ),
      'est_minutes', (
        select coalesce(sum(x.duration_minutes), 0)::integer
          from public.appointments x
         where x.salon_id = m.salon_id
           and x.queue_date = m.queue_date
           and x.status = 'waiting'
           and (m.barber_id is null or x.barber_id = m.barber_id)
           and (x.sort_order < m.sort_order or (x.sort_order = m.sort_order and x.ticket_number < m.ticket_number))
      )
    )
    order by m.created_at desc
  ), '[]'::jsonb)
  into v_appts
  from matched m;

  with req as (
    select (elem->>'id')::uuid as id,
           elem->>'cancel_token' as token
      from jsonb_array_elements(p_tokens) as elem
     where coalesce(elem->>'id', '') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
       and coalesce(elem->>'cancel_token', '') <> ''
  )
  select coalesce(jsonb_agg(to_jsonb(n) order by n.created_at desc), '[]'::jsonb)
    into v_notifs
    from public.notifications n
    join public.appointments a on a.id = n.appointment_id
    join req on req.id = a.id and req.token = a.cancel_token
   where n.target_role = 'customer';

  return jsonb_build_object(
    'appointments', v_appts,
    'notifications', v_notifs
  );
end;
$$;

-- 6. Recover ticket across devices using salon + normalized phone + ticket number
create or replace function public.lookup_my_ticket(
  p_salon_id uuid,
  p_phone text,
  p_ticket_number integer
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_norm text := public.normalize_libyan_phone(p_phone);
  v_today date := public.tripoli_today();
  v_appt public.appointments;
begin
  if v_norm = '' or p_ticket_number is null then
    return null;
  end if;

  select * into v_appt
    from public.appointments
   where salon_id = p_salon_id
     and ticket_number = p_ticket_number
     and queue_date >= (v_today - 2)
     and public.normalize_libyan_phone(customer_phone) = v_norm
   order by queue_date desc, created_at desc
   limit 1;

  if v_appt.id is null then
    return null;
  end if;

  return to_jsonb(v_appt);
end;
$$;

-- 7. Cancel only own waiting appointment using cancel_token
create or replace function public.cancel_my_appointment(
  p_appointment_id uuid,
  p_cancel_token text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_appt public.appointments;
begin
  update public.appointments
     set status = 'cancelled',
         updated_at = now()
   where id = p_appointment_id
     and cancel_token = p_cancel_token
     and status = 'waiting'
   returning * into v_appt;

  if v_appt.id is null then
    raise exception 'CANNOT_CANCEL';
  end if;

  insert into public.notifications (salon_id, target_role, appointment_id, title, body)
  values (
    v_appt.salon_id,
    'barber',
    v_appt.id,
    'إلغاء دور #' || v_appt.ticket_number,
    'قام ' || v_appt.customer_name || ' بإلغاء دوره في الطابور'
  );

  return to_jsonb(v_appt);
end;
$$;

-- 8. Submit rating after service completion
create or replace function public.submit_review(
  p_appointment_id uuid,
  p_cancel_token text,
  p_rating integer,
  p_comment text default ''
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_appt public.appointments;
  v_avg numeric(2, 1);
  v_cnt integer;
  v_review public.reviews;
begin
  if p_rating is null or p_rating < 1 or p_rating > 5 then
    raise exception 'INVALID_RATING';
  end if;

  select * into v_appt
    from public.appointments
   where id = p_appointment_id
     and cancel_token = p_cancel_token;

  if v_appt.id is null then
    raise exception 'UNAUTHORIZED';
  end if;

  if v_appt.status <> 'done' then
    raise exception 'NOT_COMPLETED';
  end if;

  if v_appt.rating_submitted then
    raise exception 'ALREADY_REVIEWED';
  end if;

  insert into public.reviews (salon_id, barber_id, appointment_id, rating, comment)
  values (
    v_appt.salon_id,
    v_appt.barber_id,
    v_appt.id,
    p_rating,
    left(trim(coalesce(p_comment, '')), 280)
  )
  returning * into v_review;

  update public.appointments
     set rating_submitted = true,
         updated_at = now()
   where id = v_appt.id;

  if v_appt.barber_id is not null then
    select round(avg(rating)::numeric, 1)::numeric(2, 1), count(*)::integer
      into v_avg, v_cnt
      from public.reviews
     where barber_id = v_appt.barber_id;

    update public.barbers
       set rating = coalesce(v_avg, 4.9),
           rating_count = coalesce(v_cnt, 0)
     where id = v_appt.barber_id;
  end if;

  return to_jsonb(v_review);
end;
$$;

-- 9. Register Web Push subscription (authorized by session OR cancel_token)
create or replace function public.register_push_subscription(
  p_salon_id uuid,
  p_target_role text,
  p_endpoint text,
  p_p256dh text,
  p_auth text,
  p_appointment_id uuid default null,
  p_cancel_token text default null,
  p_session_token text default null
)
returns boolean
language plpgsql
security definer
set search_path = public, extensions
as $$
begin
  if p_target_role = 'barber' then
    perform public._require_salon_session(p_salon_id, p_session_token);
  elsif p_target_role = 'customer' then
    if not exists (
      select 1 from public.appointments
       where id = p_appointment_id
         and salon_id = p_salon_id
         and cancel_token = p_cancel_token
    ) then
      raise exception 'UNAUTHORIZED';
    end if;
  else
    raise exception 'INVALID_ROLE';
  end if;

  insert into public.push_subscriptions (salon_id, target_role, appointment_id, endpoint, p256dh, auth)
  values (p_salon_id, p_target_role, p_appointment_id, p_endpoint, p_p256dh, p_auth)
  on conflict (endpoint) do update
    set salon_id = excluded.salon_id,
        target_role = excluded.target_role,
        appointment_id = excluded.appointment_id,
        p256dh = excluded.p256dh,
        auth = excluded.auth;

  return true;
end;
$$;

-- ------------------------------------------------------------
-- Barber Authentication & Dashboard RPCs
-- ------------------------------------------------------------

create or replace function public.barber_login_or_register(
  p_salon_name text,
  p_phone text,
  p_pin text,
  p_mode text default 'solo',
  p_barber_names text[] default array[]::text[]
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_phone text := public.normalize_libyan_phone(p_phone);
  v_name text := trim(coalesce(p_salon_name, ''));
  v_pin text := trim(coalesce(p_pin, ''));
  v_mode text := case when p_mode = 'salon' then 'salon' else 'solo' end;
  v_salon public.salons;
  v_token text;
  v_bname text;
  v_role_label text;
  v_existing_barbers integer;
begin
  if v_phone = '' or length(v_phone) < 7 then
    raise exception 'INVALID_PHONE';
  end if;

  if length(v_pin) < 4 or length(v_pin) > 16 then
    raise exception 'INVALID_PIN_LENGTH';
  end if;

  select * into v_salon
    from public.salons
   where public.normalize_libyan_phone(phone) = v_phone
   limit 1;

  if v_salon.id is not null then
    -- Existing legacy salon without a PIN yet: claim it by setting the PIN now
    if v_salon.pin_hash is null then
      update public.salons
         set pin_hash = crypt(v_pin, gen_salt('bf')),
             name = case when v_name <> '' then v_name else name end,
             updated_at = now()
       where id = v_salon.id
       returning * into v_salon;
    elsif v_salon.pin_hash <> crypt(v_pin, v_salon.pin_hash) then
      raise exception 'INVALID_PIN';
    end if;
  else
    if v_name = '' then
      raise exception 'SALON_NAME_REQUIRED';
    end if;

    insert into public.salons (name, phone, slug, mode, status, kids_price, kids_duration, next_ticket, pin_hash)
    values (
      v_name,
      v_phone,
      v_phone,
      v_mode,
      'open',
      15,
      15,
      1,
      crypt(v_pin, gen_salt('bf'))
    )
    returning * into v_salon;

    v_role_label := case when v_mode = 'solo' then 'حلاق' else 'حلاق في الصالون' end;
    if p_barber_names is not null and array_length(p_barber_names, 1) > 0 then
      foreach v_bname in array p_barber_names loop
        if trim(coalesce(v_bname, '')) <> '' then
          insert into public.barbers (salon_id, name, role, rating)
          values (v_salon.id, trim(v_bname), v_role_label, 4.9);
        end if;
      end loop;
    end if;

    select count(*) into v_existing_barbers from public.barbers where salon_id = v_salon.id;
    if v_existing_barbers = 0 then
      insert into public.barbers (salon_id, name, role, rating)
      values (v_salon.id, 'الحلاق', v_role_label, 4.9);
    end if;

    insert into public.services (salon_id, name, price, duration)
    values
      (v_salon.id, 'قص شعر', 25, 25),
      (v_salon.id, 'تهذيب لحية', 15, 15),
      (v_salon.id, 'حلاقة كاملة', 35, 40),
      (v_salon.id, 'تنظيف بشرة', 30, 30);
  end if;

  -- Clean expired sessions and issue a fresh token
  delete from public.salon_sessions where salon_id = v_salon.id and expires_at <= now();
  v_token := replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '');
  insert into public.salon_sessions (token, salon_id, expires_at)
  values (v_token, v_salon.id, now() + interval '30 days');

  return jsonb_build_object(
    'session_token', v_token,
    'salon', public._salon_public_json(v_salon)
  );
end;
$$;

create or replace function public.barber_logout(
  p_salon_id uuid,
  p_session_token text
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
begin
  delete from public.salon_sessions
   where salon_id = p_salon_id
     and token = p_session_token;
  return true;
end;
$$;

create or replace function public.barber_get_dashboard(
  p_salon_id uuid,
  p_session_token text,
  p_queue_date date default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_date date := coalesce(p_queue_date, public.tripoli_today());
  v_salon public.salons;
begin
  perform public._require_salon_session(p_salon_id, p_session_token);

  select * into v_salon from public.salons where id = p_salon_id;

  return jsonb_build_object(
    'queue_date', v_date,
    'salon', public._salon_public_json(v_salon),
    'barbers', coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'id', b.id,
          'salon_id', b.salon_id,
          'name', b.name,
          'role', b.role,
          'rating', b.rating,
          'rating_count', b.rating_count,
          'active', b.active
        )
        order by b.active desc, b.created_at asc
      )
        from public.barbers b
       where b.salon_id = p_salon_id
    ), '[]'::jsonb),
    'services', coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'id', sv.id,
          'salon_id', sv.salon_id,
          'name', sv.name,
          'price', sv.price,
          'duration', sv.duration,
          'active', sv.active
        )
        order by sv.active desc, sv.created_at asc
      )
        from public.services sv
       where sv.salon_id = p_salon_id
    ), '[]'::jsonb),
    'appointments', coalesce((
      select jsonb_agg(
        (to_jsonb(a) - 'cancel_token') || jsonb_build_object('cancel_token', a.cancel_token)
        order by a.sort_order asc, a.ticket_number asc
      )
        from public.appointments a
       where a.salon_id = p_salon_id
         and a.queue_date = v_date
    ), '[]'::jsonb),
    'notifications', coalesce((
      select jsonb_agg(to_jsonb(n) order by n.created_at desc)
        from (
          select *
            from public.notifications
           where salon_id = p_salon_id
             and target_role = 'barber'
           order by created_at desc
           limit 50
        ) n
    ), '[]'::jsonb)
  );
end;
$$;

create or replace function public.barber_update_salon(
  p_salon_id uuid,
  p_session_token text,
  p_patch jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_salon public.salons;
  v_new_phone text;
  v_new_pin text;
  v_status text;
  v_status_until timestamptz;
begin
  perform public._require_salon_session(p_salon_id, p_session_token);

  select * into v_salon from public.salons where id = p_salon_id;

  v_new_phone := case
    when p_patch ? 'phone' then public.normalize_libyan_phone(p_patch->>'phone')
    else v_salon.phone
  end;

  if v_new_phone = '' then
    raise exception 'INVALID_PHONE';
  end if;

  v_status := case
    when p_patch ? 'status' then p_patch->>'status'
    else v_salon.status
  end;

  if v_status not in ('open', 'paused', 'prayer', 'meal', 'left', 'off_today') then
    raise exception 'INVALID_STATUS';
  end if;

  if v_status = 'open' then
    v_status_until := null;
  elsif p_patch ? 'status_until' then
    v_status_until := nullif(p_patch->>'status_until', '')::timestamptz;
  else
    v_status_until := v_salon.status_until;
  end if;

  v_new_pin := trim(coalesce(p_patch->>'new_pin', ''));
  if p_patch ? 'new_pin' and v_new_pin <> '' and (length(v_new_pin) < 4 or length(v_new_pin) > 16) then
    raise exception 'INVALID_PIN_LENGTH';
  end if;

  update public.salons
     set name = coalesce(nullif(trim(p_patch->>'name'), ''), name),
         phone = v_new_phone,
         slug = case
           when p_patch ? 'phone' then v_new_phone
           else slug
         end,
         status = v_status,
         status_until = v_status_until,
         mode = case
           when p_patch ? 'mode' and (p_patch->>'mode') in ('solo', 'salon') then p_patch->>'mode'
           else mode
         end,
         kids_price = case
           when p_patch ? 'kids_price' then greatest(coalesce((p_patch->>'kids_price')::numeric, kids_price), 0)
           else kids_price
         end,
         kids_duration = case
           when p_patch ? 'kids_duration' then least(greatest(coalesce((p_patch->>'kids_duration')::integer, kids_duration), 1), 240)
           else kids_duration
         end,
         grace_minutes = case
           when p_patch ? 'grace_minutes' then least(greatest(coalesce((p_patch->>'grace_minutes')::integer, grace_minutes), 1), 60)
           else grace_minutes
         end,
         working_hours = case
           when p_patch ? 'working_hours' then coalesce(p_patch->'working_hours', working_hours)
           else working_hours
         end,
         pin_hash = case
           when v_new_pin <> '' then crypt(v_new_pin, gen_salt('bf'))
           else pin_hash
         end,
         updated_at = now()
   where id = p_salon_id
   returning * into v_salon;

  return public._salon_public_json(v_salon);
end;
$$;

create or replace function public.barber_update_appointment_status(
  p_salon_id uuid,
  p_session_token text,
  p_appointment_id uuid,
  p_status text
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_appt public.appointments;
  v_next public.appointments;
  v_salon public.salons;
  v_notified_ticket integer;
  v_notified_customer text;
begin
  perform public._require_salon_session(p_salon_id, p_session_token);

  if p_status not in ('waiting', 'in_progress', 'done', 'cancelled', 'no_show') then
    raise exception 'INVALID_STATUS';
  end if;

  select * into v_salon from public.salons where id = p_salon_id;

  update public.appointments
     set status = p_status,
         started_at = case when p_status = 'in_progress' then coalesce(started_at, now()) else started_at end,
         completed_at = case when p_status = 'done' then now() when p_status in ('waiting', 'in_progress') then null else completed_at end,
         called_at = case when p_status = 'waiting' then null else called_at end,
         updated_at = now()
   where id = p_appointment_id
     and salon_id = p_salon_id
   returning * into v_appt;

  if v_appt.id is null then
    raise exception 'APPOINTMENT_NOT_FOUND';
  end if;

  -- When starting a haircut, notify the next waiting customer FOR THE SAME BARBER
  if p_status = 'in_progress' then
    select * into v_next
      from public.appointments
     where salon_id = p_salon_id
       and queue_date = v_appt.queue_date
       and status = 'waiting'
       and (v_appt.barber_id is null or barber_id = v_appt.barber_id)
       and id <> v_appt.id
     order by sort_order asc, ticket_number asc
     limit 1;

    if v_next.id is not null and v_next.called_at is null then
      update public.appointments
         set called_at = now(),
             updated_at = now()
       where id = v_next.id;

      insert into public.notifications (salon_id, target_role, appointment_id, title, body)
      values (
        p_salon_id,
        'customer',
        v_next.id,
        'أنت التالي! دور #' || v_next.ticket_number,
        'بدأت خدمة الزبون الذي قبلك (#' || v_appt.ticket_number || ') لدى ' || v_next.barber_name ||
        '، يرجى التوجه إلى ' || v_salon.name || ' — مهلة التأخير ' || v_salon.grace_minutes || ' دقائق.'
      );
      v_notified_ticket := v_next.ticket_number;
      v_notified_customer := v_next.customer_name;
    end if;
  end if;

  return jsonb_build_object(
    'appointment', to_jsonb(v_appt),
    'notified_ticket', v_notified_ticket,
    'notified_customer', v_notified_customer
  );
end;
$$;

create or replace function public.barber_call_appointment(
  p_salon_id uuid,
  p_session_token text,
  p_appointment_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_appt public.appointments;
  v_salon public.salons;
begin
  perform public._require_salon_session(p_salon_id, p_session_token);
  select * into v_salon from public.salons where id = p_salon_id;

  update public.appointments
     set called_at = now(),
         updated_at = now()
   where id = p_appointment_id
     and salon_id = p_salon_id
     and status = 'waiting'
   returning * into v_appt;

  if v_appt.id is null then
    raise exception 'APPOINTMENT_NOT_FOUND';
  end if;

  insert into public.notifications (salon_id, target_role, appointment_id, title, body)
  values (
    p_salon_id,
    'customer',
    v_appt.id,
    'حان دورك! تذكرة #' || v_appt.ticket_number,
    'يرجى الحضور الآن إلى ' || v_salon.name || ' — بدأت مهلة الانتظار (' || v_salon.grace_minutes || ' دقائق).'
  );

  return to_jsonb(v_appt);
end;
$$;

create or replace function public.barber_postpone_appointment(
  p_salon_id uuid,
  p_session_token text,
  p_appointment_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_curr public.appointments;
  v_after public.appointments;
  v_tmp integer;
begin
  perform public._require_salon_session(p_salon_id, p_session_token);

  select * into v_curr
    from public.appointments
   where id = p_appointment_id
     and salon_id = p_salon_id
     and status = 'waiting';

  if v_curr.id is null then
    raise exception 'APPOINTMENT_NOT_FOUND';
  end if;

  select * into v_after
    from public.appointments
   where salon_id = p_salon_id
     and queue_date = v_curr.queue_date
     and status = 'waiting'
     and (v_curr.barber_id is null or barber_id = v_curr.barber_id)
     and id <> v_curr.id
     and (sort_order > v_curr.sort_order or (sort_order = v_curr.sort_order and ticket_number > v_curr.ticket_number))
   order by sort_order asc, ticket_number asc
   limit 1;

  if v_after.id is null then
    return to_jsonb(v_curr);
  end if;

  v_tmp := v_curr.sort_order;
  update public.appointments set sort_order = v_after.sort_order, called_at = null, updated_at = now() where id = v_curr.id returning * into v_curr;
  update public.appointments set sort_order = v_tmp, updated_at = now() where id = v_after.id;

  return to_jsonb(v_curr);
end;
$$;

create or replace function public.barber_add_walkin(
  p_salon_id uuid,
  p_session_token text,
  p_barber_id uuid,
  p_service_ids uuid[],
  p_customer_name text,
  p_customer_phone text default '',
  p_kids_count integer default 0
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_today date := public.tripoli_today();
  v_salon public.salons;
  v_barber public.barbers;
  v_clean_name text := trim(coalesce(p_customer_name, ''));
  v_clean_phone text := public.normalize_libyan_phone(p_customer_phone);
  v_kids integer := least(greatest(coalesce(p_kids_count, 0), 0), 4);
  v_services_json jsonb;
  v_first_service_id uuid;
  v_service_names text;
  v_services_price numeric(10, 2);
  v_services_duration integer;
  v_svc_count integer;
  v_ticket integer;
  v_appt public.appointments;
begin
  perform public._require_salon_session(p_salon_id, p_session_token);

  if v_clean_name = '' then
    raise exception 'INVALID_CUSTOMER_NAME';
  end if;

  select * into v_salon from public.salons where id = p_salon_id;

  select
    count(*),
    (array_agg(sv.id order by sv.created_at))[1],
    string_agg(sv.name, ' + ' order by sv.created_at),
    coalesce(sum(sv.price), 0),
    coalesce(sum(sv.duration), 0),
    coalesce(
      jsonb_agg(
        jsonb_build_object('id', sv.id, 'name', sv.name, 'price', sv.price, 'duration', sv.duration)
        order by sv.created_at
      ),
      '[]'::jsonb
    )
    into v_svc_count, v_first_service_id, v_service_names, v_services_price, v_services_duration, v_services_json
    from public.services sv
   where sv.salon_id = p_salon_id
     and sv.active = true
     and sv.id = any(p_service_ids);

  if v_svc_count = 0 then
    raise exception 'INVALID_SERVICES';
  end if;

  v_barber := public._pick_barber_for_salon(p_salon_id, p_barber_id, v_today);
  v_ticket := public._allocate_daily_ticket(p_salon_id, v_today);

  insert into public.appointments (
    salon_id, barber_id, service_id, service_name, services_json, barber_name,
    ticket_number, sort_order, queue_date, customer_name, customer_phone,
    kids_count, total_price, duration_minutes, status, is_walkin
  )
  values (
    p_salon_id, v_barber.id, v_first_service_id, v_service_names, v_services_json, v_barber.name,
    v_ticket, v_ticket * 10, v_today, v_clean_name,
    case when v_clean_phone = '' then 'حضوري' else v_clean_phone end,
    v_kids,
    v_services_price + (v_kids * v_salon.kids_price),
    greatest(v_services_duration + (v_kids * v_salon.kids_duration), 1),
    'waiting',
    true
  )
  returning * into v_appt;

  return jsonb_build_object(
    'appointment', to_jsonb(v_appt),
    'next_ticket', v_ticket + 1
  );
end;
$$;

create or replace function public.barber_upsert_service(
  p_salon_id uuid,
  p_session_token text,
  p_id uuid,
  p_name text,
  p_price numeric,
  p_duration integer
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_row public.services;
begin
  perform public._require_salon_session(p_salon_id, p_session_token);

  if trim(coalesce(p_name, '')) = '' or p_price is null or p_price <= 0 then
    raise exception 'INVALID_SERVICE';
  end if;

  if p_id is not null then
    update public.services
       set name = trim(p_name),
           price = p_price,
           duration = least(greatest(coalesce(p_duration, 20), 1), 480),
           active = true
     where id = p_id
       and salon_id = p_salon_id
     returning * into v_row;
  else
    insert into public.services (salon_id, name, price, duration, active)
    values (p_salon_id, trim(p_name), p_price, least(greatest(coalesce(p_duration, 20), 1), 480), true)
    returning * into v_row;
  end if;

  return to_jsonb(v_row);
end;
$$;

create or replace function public.barber_delete_service(
  p_salon_id uuid,
  p_session_token text,
  p_id uuid
)
returns boolean
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_active_count integer;
begin
  perform public._require_salon_session(p_salon_id, p_session_token);

  select count(*) into v_active_count
    from public.services
   where salon_id = p_salon_id and active = true;

  if v_active_count <= 1 then
    raise exception 'CANNOT_DELETE_LAST_SERVICE';
  end if;

  -- Soft delete so historic reports stay accurate
  update public.services
     set active = false
   where id = p_id
     and salon_id = p_salon_id;

  return true;
end;
$$;

create or replace function public.barber_upsert_barber(
  p_salon_id uuid,
  p_session_token text,
  p_id uuid,
  p_name text,
  p_role text default 'حلاق'
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_row public.barbers;
begin
  perform public._require_salon_session(p_salon_id, p_session_token);

  if trim(coalesce(p_name, '')) = '' then
    raise exception 'INVALID_BARBER_NAME';
  end if;

  if p_id is not null then
    update public.barbers
       set name = trim(p_name),
           role = coalesce(nullif(trim(p_role), ''), 'حلاق')
     where id = p_id
       and salon_id = p_salon_id
     returning * into v_row;
  else
    insert into public.barbers (salon_id, name, role, rating, active)
    values (p_salon_id, trim(p_name), coalesce(nullif(trim(p_role), ''), 'حلاق'), 4.9, true)
    returning * into v_row;
  end if;

  return to_jsonb(v_row);
end;
$$;

create or replace function public.barber_toggle_barber(
  p_salon_id uuid,
  p_session_token text,
  p_id uuid,
  p_active boolean
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_active_count integer;
  v_row public.barbers;
begin
  perform public._require_salon_session(p_salon_id, p_session_token);

  if not p_active then
    select count(*) into v_active_count
      from public.barbers
     where salon_id = p_salon_id and active = true and id <> p_id;
    if v_active_count = 0 then
      raise exception 'CANNOT_DISABLE_LAST_BARBER';
    end if;
  end if;

  update public.barbers
     set active = p_active
   where id = p_id
     and salon_id = p_salon_id
   returning * into v_row;

  return to_jsonb(v_row);
end;
$$;

create or replace function public.barber_mark_notifications_read(
  p_salon_id uuid,
  p_session_token text
)
returns boolean
language plpgsql
security definer
set search_path = public, extensions
as $$
begin
  perform public._require_salon_session(p_salon_id, p_session_token);
  update public.notifications
     set is_read = true
   where salon_id = p_salon_id
     and target_role = 'barber'
     and is_read = false;
  return true;
end;
$$;

create or replace function public.barber_clear_notifications(
  p_salon_id uuid,
  p_session_token text
)
returns boolean
language plpgsql
security definer
set search_path = public, extensions
as $$
begin
  perform public._require_salon_session(p_salon_id, p_session_token);
  delete from public.notifications
   where salon_id = p_salon_id
     and target_role = 'barber';
  return true;
end;
$$;

create or replace function public.barber_get_reports(
  p_salon_id uuid,
  p_session_token text,
  p_days integer default 14
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_today date := public.tripoli_today();
  v_since date := v_today - (least(greatest(coalesce(p_days, 14), 1), 90) - 1);
begin
  perform public._require_salon_session(p_salon_id, p_session_token);

  return jsonb_build_object(
    'since', v_since,
    'until', v_today,
    'daily', coalesce((
      select jsonb_agg(row_to_json(d) order by d.queue_date desc)
        from (
          select queue_date,
                 count(*) filter (where status = 'done')::integer as done_count,
                 count(*) filter (where status = 'cancelled')::integer as cancelled_count,
                 count(*) filter (where status = 'no_show')::integer as no_show_count,
                 coalesce(sum(total_price) filter (where status = 'done'), 0)::numeric(10, 2) as revenue
            from public.appointments
           where salon_id = p_salon_id
             and queue_date between v_since and v_today
           group by queue_date
        ) d
    ), '[]'::jsonb),
    'by_barber', coalesce((
      select jsonb_agg(row_to_json(b) order by b.revenue desc)
        from (
          select barber_name,
                 count(*) filter (where status = 'done')::integer as done_count,
                 count(*) filter (where status = 'no_show')::integer as no_show_count,
                 coalesce(sum(total_price) filter (where status = 'done'), 0)::numeric(10, 2) as revenue
            from public.appointments
           where salon_id = p_salon_id
             and queue_date between v_since and v_today
           group by barber_name
        ) b
    ), '[]'::jsonb),
    'rows', coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'queue_date', a.queue_date,
          'ticket_number', a.ticket_number,
          'customer_name', a.customer_name,
          'barber_name', a.barber_name,
          'service_name', a.service_name,
          'kids_count', a.kids_count,
          'total_price', a.total_price,
          'status', a.status
        )
        order by a.queue_date desc, a.ticket_number desc
      )
        from public.appointments a
       where a.salon_id = p_salon_id
         and a.queue_date between v_since and v_today
    ), '[]'::jsonb)
  );
end;
$$;

-- ------------------------------------------------------------
-- Grant EXECUTE on public RPCs ONLY
-- ------------------------------------------------------------
grant execute on function public.tripoli_today() to anon, authenticated;
grant execute on function public.normalize_libyan_phone(text) to anon, authenticated;
grant execute on function public.get_salon_directory() to anon, authenticated;
grant execute on function public.get_salon_by_slug_or_phone(text) to anon, authenticated;
grant execute on function public.get_salon_public_snapshot(uuid) to anon, authenticated;
grant execute on function public.book_appointment(uuid, uuid, uuid[], text, text, integer) to anon, authenticated;
grant execute on function public.get_my_appointments(jsonb) to anon, authenticated;
grant execute on function public.lookup_my_ticket(uuid, text, integer) to anon, authenticated;
grant execute on function public.cancel_my_appointment(uuid, text) to anon, authenticated;
grant execute on function public.submit_review(uuid, text, integer, text) to anon, authenticated;
grant execute on function public.register_push_subscription(uuid, text, text, text, text, uuid, text, text) to anon, authenticated;
grant execute on function public.barber_login_or_register(text, text, text, text, text[]) to anon, authenticated;
grant execute on function public.barber_logout(uuid, text) to anon, authenticated;
grant execute on function public.barber_get_dashboard(uuid, text, date) to anon, authenticated;
grant execute on function public.barber_update_salon(uuid, text, jsonb) to anon, authenticated;
grant execute on function public.barber_update_appointment_status(uuid, text, uuid, text) to anon, authenticated;
grant execute on function public.barber_call_appointment(uuid, text, uuid) to anon, authenticated;
grant execute on function public.barber_postpone_appointment(uuid, text, uuid) to anon, authenticated;
grant execute on function public.barber_add_walkin(uuid, text, uuid, uuid[], text, text, integer) to anon, authenticated;
grant execute on function public.barber_upsert_service(uuid, text, uuid, text, numeric, integer) to anon, authenticated;
grant execute on function public.barber_delete_service(uuid, text, uuid) to anon, authenticated;
grant execute on function public.barber_upsert_barber(uuid, text, uuid, text, text) to anon, authenticated;
grant execute on function public.barber_toggle_barber(uuid, text, uuid, boolean) to anon, authenticated;
grant execute on function public.barber_mark_notifications_read(uuid, text) to anon, authenticated;
grant execute on function public.barber_clear_notifications(uuid, text) to anon, authenticated;
grant execute on function public.barber_get_reports(uuid, text, integer) to anon, authenticated;

-- ------------------------------------------------------------
-- Enable Supabase Realtime ONLY on PII-free queue_events
-- ------------------------------------------------------------
do $$
begin
  begin
    execute 'alter publication supabase_realtime add table public.queue_events';
  exception
    when duplicate_object then null;
    when undefined_object then null;
  end;
end;
$$;

-- ------------------------------------------------------------
-- Default Seed Salon (idempotent; PIN is left NULL so owner claims it on first login)
-- ------------------------------------------------------------
do $$
declare
  v_salon_id uuid;
begin
  select id into v_salon_id
    from public.salons
   where public.normalize_libyan_phone(phone) = '0912345678'
   limit 1;

  if v_salon_id is null then
    insert into public.salons (name, phone, slug, mode, status, kids_price, kids_duration, next_ticket)
    values ('صالون الأناقة', '0912345678', '0912345678', 'salon', 'open', 15, 15, 1)
    returning id into v_salon_id;

    insert into public.barbers (salon_id, name, role, rating)
    values
      (v_salon_id, 'محمود السالم', 'حلاق أول', 4.9),
      (v_salon_id, 'طارق المنصور', 'متخصص لحية وتصفيف', 4.8);

    insert into public.services (salon_id, name, price, duration)
    values
      (v_salon_id, 'قص شعر', 25, 25),
      (v_salon_id, 'تهذيب لحية', 15, 15),
      (v_salon_id, 'حلاقة كاملة', 35, 40),
      (v_salon_id, 'تنظيف بشرة', 30, 30);
  end if;
end;
$$;

-- ------------------------------------------------------------
-- Reset Today's Queue Ticket Counter to 1 (Authenticated Barber)
-- ------------------------------------------------------------
create or replace function public.barber_reset_counter(
  p_salon_id uuid,
  p_session_token text
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_today date := public.tripoli_today();
  v_valid boolean;
begin
  select exists (
    select 1 from public.salon_sessions
     where salon_id = p_salon_id
       and token = p_session_token
       and expires_at > now()
  ) into v_valid;

  if not v_valid then
    raise exception 'UNAUTHORIZED';
  end if;

  insert into public.salon_daily_counters (salon_id, queue_date, next_ticket)
  values (p_salon_id, v_today, 1)
  on conflict (salon_id, queue_date)
  do update set next_ticket = 1;

  update public.salons
     set next_ticket = 1,
         updated_at = now()
   where id = p_salon_id;

  return jsonb_build_object('next_ticket', 1, 'queue_date', v_today);
end;
$$;

grant execute on function public.barber_reset_counter(uuid, text) to anon, authenticated;

-- Allow ticket numbers to restart from 1 when the barber resets the counter
drop index if exists public.idx_appointments_salon_date_ticket_unique;
create index if not exists idx_appointments_salon_date_ticket
  on public.appointments(salon_id, queue_date, ticket_number);
