-- =====================================================================
-- Crystal Open Scouts App — Supabase database
-- Supabase Dashboard > SQL Editor > New query > এই পুরো ফাইল পেস্ট করে Run চাপুন
-- =====================================================================

-- ---------- Tables ----------
create table if not exists public.members (
  id          uuid primary key default gen_random_uuid(),
  auth_id     uuid unique references auth.users(id) on delete set null,
  name        text not null,
  email       text,
  phone       text,
  role        text not null default 'member' check (role in ('admin','member')),
  status      text not null default 'pending' check (status in ('pending','active','inactive')),
  created_at  timestamptz not null default now()
);

create table if not exists public.cancelled_meetings (
  meeting_date date primary key check (extract(dow from meeting_date) = 5),
  reason       text,
  created_at   timestamptz not null default now()
);

create table if not exists public.attendance (
  id           uuid primary key default gen_random_uuid(),
  member_id    uuid not null references public.members(id) on delete cascade,
  meeting_date date not null check (extract(dow from meeting_date) = 5),  -- শুধু শুক্রবার
  source       text not null default 'self' check (source in ('self','admin')),
  marked_by    uuid references public.members(id) on delete set null,
  marked_at    timestamptz not null default now(),
  unique (member_id, meeting_date)
);

create index if not exists attendance_date_idx on public.attendance(meeting_date);

-- ---------- Helper functions ----------
create or replace function public.dhaka_today() returns date
language sql stable as $$ select (now() at time zone 'Asia/Dhaka')::date $$;

create or replace function public.my_member_id() returns uuid
language sql stable security definer set search_path = public as $$
  select id from public.members where auth_id = auth.uid() and status = 'active' limit 1
$$;

create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists(select 1 from public.members
                where auth_id = auth.uid() and role = 'admin' and status = 'active')
$$;

-- নতুন কেউ সাইন আপ করলে members টেবিলে নিজে থেকেই সারি তৈরি হবে।
-- সবার প্রথম যে সাইন আপ করবে, সে স্বয়ংক্রিয়ভাবে অ্যাডমিন (active) হবে।
-- বাকিরা 'pending' থাকবে — অ্যাডমিন অ্যাপ থেকে অনুমোদন দিবেন।
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
declare first_user boolean;
begin
  select not exists(select 1 from public.members where auth_id is not null) into first_user;
  insert into public.members (auth_id, name, email, phone, role, status)
  values (
    new.id,
    coalesce(nullif(new.raw_user_meta_data->>'name',''), split_part(new.email,'@',1)),
    new.email,
    new.raw_user_meta_data->>'phone',
    case when first_user then 'admin' else 'member' end,
    case when first_user then 'active' else 'pending' end
  );
  return new;
end $$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------- Row Level Security ----------
alter table public.members            enable row level security;
alter table public.attendance         enable row level security;
alter table public.cancelled_meetings enable row level security;

-- members
drop policy if exists members_select on public.members;
create policy members_select on public.members for select to authenticated
  using (auth_id = auth.uid() or public.is_admin());

drop policy if exists members_insert on public.members;
create policy members_insert on public.members for insert to authenticated
  with check (public.is_admin());

drop policy if exists members_update on public.members;
create policy members_update on public.members for update to authenticated
  using (public.is_admin()) with check (public.is_admin());

drop policy if exists members_delete on public.members;
create policy members_delete on public.members for delete to authenticated
  using (public.is_admin() and auth_id is distinct from auth.uid());

-- cancelled meetings
drop policy if exists cm_select on public.cancelled_meetings;
create policy cm_select on public.cancelled_meetings for select to authenticated using (true);

drop policy if exists cm_write on public.cancelled_meetings;
create policy cm_write on public.cancelled_meetings for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

-- attendance
drop policy if exists att_select on public.attendance;
create policy att_select on public.attendance for select to authenticated
  using (member_id = public.my_member_id() or public.is_admin());

-- সদস্য নিজে শুধু আজকের (শুক্রবার, ঢাকা সময়) মিটিংয়ে নিজের প্রেজেন্ট দিতে পারবে
drop policy if exists att_insert_self on public.attendance;
create policy att_insert_self on public.attendance for insert to authenticated
  with check (
    member_id = public.my_member_id()
    and source = 'self'
    and meeting_date = public.dhaka_today()
    and extract(dow from meeting_date) = 5
    and not exists (select 1 from public.cancelled_meetings c where c.meeting_date = attendance.meeting_date)
  );

-- অ্যাডমিন যেকোনো শুক্রবারে যেকোনো সদস্যের প্রেজেন্ট দিতে/মুছতে পারবেন
drop policy if exists att_admin_all on public.attendance;
create policy att_admin_all on public.attendance for all to authenticated
  using (public.is_admin()) with check (public.is_admin());
