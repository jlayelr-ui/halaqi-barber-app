-- ============================================================
-- حلاقي (Halaqi) - Supabase Database Schema & Realtime Setup
-- ============================================================

-- 1. Salons Table
create table if not exists public.salons (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  phone text not null unique,
  mode text not null default 'solo' check (mode in ('solo', 'salon')),
  status text not null default 'open' check (status in ('open', 'paused', 'prayer', 'meal', 'left', 'off_today')),
  kids_price numeric(10, 2) not null default 15,
  kids_duration integer not null default 15,
  next_ticket integer not null default 101,
  created_at timestamptz not null default now()
);

-- 2. Barbers Table
create table if not exists public.barbers (
  id uuid primary key default gen_random_uuid(),
  salon_id uuid not null references public.salons(id) on delete cascade,
  name text not null,
  role text not null default 'حلاق',
  rating numeric(2, 1) not null default 4.9,
  active boolean not null default true,
  created_at timestamptz not null default now()
);

-- 3. Services Table
create table if not exists public.services (
  id uuid primary key default gen_random_uuid(),
  salon_id uuid not null references public.salons(id) on delete cascade,
  name text not null,
  price numeric(10, 2) not null,
  duration integer not null default 20,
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
  ticket_number integer not null,
  customer_name text not null,
  customer_phone text not null default '—',
  kids_count integer not null default 0,
  total_price numeric(10, 2) not null,
  duration_minutes integer not null default 20,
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

-- Enable Row Level Security (Open policies for quick demo; tighten with Supabase Auth for production)
alter table public.salons enable row level security;
alter table public.barbers enable row level security;
alter table public.services enable row level security;
alter table public.appointments enable row level security;
alter table public.notifications enable row level security;

create policy "Public read/write salons" on public.salons for all using (true) with check (true);
create policy "Public read/write barbers" on public.barbers for all using (true) with check (true);
create policy "Public read/write services" on public.services for all using (true) with check (true);
create policy "Public read/write appointments" on public.appointments for all using (true) with check (true);
create policy "Public read/write notifications" on public.notifications for all using (true) with check (true);

-- Enable Supabase Realtime on all tables
alter publication supabase_realtime add table public.salons;
alter publication supabase_realtime add table public.barbers;
alter publication supabase_realtime add table public.services;
alter publication supabase_realtime add table public.appointments;
alter publication supabase_realtime add table public.notifications;
