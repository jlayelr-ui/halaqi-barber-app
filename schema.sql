-- ============================================================
-- حلاقي (Halaqi) - Supabase Database Schema & Realtime Setup
-- Paste and run this file in Supabase -> SQL Editor.
-- Safe to run multiple times (idempotent).
-- ============================================================

-- 1. Salons Table
create table if not exists public.salons (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  phone text not null unique,
  mode text not null default 'solo' check (mode in ('solo', 'salon')),
  status text not null default 'open' check (status in ('open', 'paused', 'prayer', 'meal', 'left', 'off_today')),
  kids_price numeric(10, 2) not null default 15 check (kids_price >= 0),
  kids_duration integer not null default 15 check (kids_duration > 0),
  next_ticket integer not null default 101 check (next_ticket >= 1),
  created_at timestamptz not null default now()
);

-- 2. Barbers Table
create table if not exists public.barbers (
  id uuid primary key default gen_random_uuid(),
  salon_id uuid not null references public.salons(id) on delete cascade,
  name text not null,
  role text not null default 'حلاق',
  rating numeric(2, 1) not null default 4.9 check (rating >= 0 and rating <= 5),
  active boolean not null default true,
  created_at timestamptz not null default now()
);

-- 3. Services Table
create table if not exists public.services (
  id uuid primary key default gen_random_uuid(),
  salon_id uuid not null references public.salons(id) on delete cascade,
  name text not null,
  price numeric(10, 2) not null check (price >= 0),
  duration integer not null default 20 check (duration > 0),
  created_at timestamptz not null default now()
);

-- 4. Appointments / Live Queue Table
create table if not exists public.appointments (
  id uuid primary key default gen_random_uuid(),
  salon_id uuid not null references public.salons(id) on delete cascade,
  barber_id uuid references public.barbers(id) on delete set null,
  service_id uuid references public.services(id) on delete set null,
  service_name text not null,
  barber_name text not null,
  ticket_number integer not null check (ticket_number >= 1),
  customer_name text not null,
  customer_phone text not null default '—',
  kids_count integer not null default 0 check (kids_count >= 0),
  total_price numeric(10, 2) not null check (total_price >= 0),
  duration_minutes integer not null default 20 check (duration_minutes > 0),
  status text not null default 'waiting' check (status in ('waiting', 'in_progress', 'done', 'cancelled')),
  created_at timestamptz not null default now()
);

-- 5. Notifications Table (Realtime Bell & Push Log)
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

-- Helpful Indexes (unique ticket per salon prevents duplicates under concurrency)
create index if not exists idx_barbers_salon_id on public.barbers(salon_id);
create index if not exists idx_services_salon_id on public.services(salon_id);
create unique index if not exists uq_appointments_salon_ticket on public.appointments(salon_id, ticket_number);
create index if not exists idx_appointments_salon_status on public.appointments(salon_id, status);
create index if not exists idx_notifications_salon_created on public.notifications(salon_id, created_at desc);

-- Required for Supabase Realtime DELETE filters on non-PK columns (e.g. salon_id=eq...)
alter table public.appointments replica identity full;
alter table public.notifications replica identity full;

-- Enable Row Level Security & explicit grants (needed for Supabase publishable/anon keys)
grant usage on schema public to anon, authenticated;
grant select, insert, update, delete on table
  public.salons,
  public.barbers,
  public.services,
  public.appointments,
  public.notifications
to anon, authenticated;

alter table public.salons enable row level security;
alter table public.barbers enable row level security;
alter table public.services enable row level security;
alter table public.appointments enable row level security;
alter table public.notifications enable row level security;

drop policy if exists "Public read/write salons" on public.salons;
create policy "Public read/write salons" on public.salons for all using (true) with check (true);

drop policy if exists "Public read/write barbers" on public.barbers;
create policy "Public read/write barbers" on public.barbers for all using (true) with check (true);

drop policy if exists "Public read/write services" on public.services;
create policy "Public read/write services" on public.services for all using (true) with check (true);

drop policy if exists "Public read/write appointments" on public.appointments;
create policy "Public read/write appointments" on public.appointments for all using (true) with check (true);

drop policy if exists "Public read/write notifications" on public.notifications;
create policy "Public read/write notifications" on public.notifications for all using (true) with check (true);

-- Atomic Ticket Allocation & Appointment Insert (prevents duplicate ticket numbers)
create or replace function public.book_appointment(
  p_salon_id uuid,
  p_barber_id uuid,
  p_service_id uuid,
  p_service_name text,
  p_barber_name text,
  p_customer_name text,
  p_customer_phone text default '—',
  p_kids_count integer default 0,
  p_total_price numeric default 0,
  p_duration_minutes integer default 20
)
returns public.appointments
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_ticket integer;
  v_row public.appointments;
begin
  update public.salons
     set next_ticket = next_ticket + 1
   where id = p_salon_id
   returning next_ticket - 1 into v_ticket;

  if v_ticket is null then
    raise exception 'Salon not found: %', p_salon_id;
  end if;

  insert into public.appointments (
    salon_id,
    barber_id,
    service_id,
    service_name,
    barber_name,
    ticket_number,
    customer_name,
    customer_phone,
    kids_count,
    total_price,
    duration_minutes,
    status
  )
  values (
    p_salon_id,
    p_barber_id,
    p_service_id,
    p_service_name,
    p_barber_name,
    v_ticket,
    p_customer_name,
    coalesce(nullif(trim(p_customer_phone), ''), '—'),
    greatest(coalesce(p_kids_count, 0), 0),
    greatest(coalesce(p_total_price, 0), 0),
    greatest(coalesce(p_duration_minutes, 20), 1),
    'waiting'
  )
  returning * into v_row;

  return v_row;
end;
$$;

grant execute on function public.book_appointment(
  uuid, uuid, uuid, text, text, text, text, integer, numeric, integer
) to anon, authenticated;

-- Enable Supabase Realtime on all tables (idempotent)
do $$
declare
  tbl text;
begin
  foreach tbl in array array['salons', 'barbers', 'services', 'appointments', 'notifications'] loop
    begin
      execute format('alter publication supabase_realtime add table public.%I', tbl);
    exception
      when duplicate_object then null;
      when undefined_object then null;
    end;
  end loop;
end;
$$;

-- Default seed salon so the app has initial data right away (idempotent)
do $$
declare
  v_salon_id uuid;
begin
  select id into v_salon_id from public.salons where phone = '0912345678' limit 1;

  if v_salon_id is null then
    insert into public.salons (name, phone, mode, status, kids_price, kids_duration, next_ticket)
    values ('صالون الأناقة', '0912345678', 'salon', 'open', 15, 15, 101)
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
