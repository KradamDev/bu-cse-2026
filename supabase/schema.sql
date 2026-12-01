-- ==========================================================================
-- BU CSE 2026 — chat schema
-- Paste this whole file into Supabase → SQL Editor → Run.
-- Safe to run more than once: every statement either checks for existence
-- or drops the object before creating it again.
--
-- What it builds
--   invite_codes  the code that turns an account into a classmate
--   profiles      one row per classmate: display name, batch, role
--   messages      the chat itself, text only
--   helpers       is_member(), is_admin(), messages_with_author
--   rules         row level security, so the publishable key in the browser
--                 can only do what a signed-in classmate is allowed to do
-- ==========================================================================


-- --------------------------------------------------------------------------
-- 1. Invite codes
-- An account only becomes a classmate by presenting a valid code. Codes are
-- never readable from the browser; only the trigger below touches this table.
-- --------------------------------------------------------------------------
create table if not exists public.invite_codes (
  code       text primary key,
  max_uses   integer not null default 80 check (max_uses > 0),
  uses       integer not null default 0 check (uses >= 0),
  expires_at timestamptz,
  created_at timestamptz not null default now()
);

alter table public.invite_codes enable row level security;

-- no policies on purpose: with RLS on and nothing granted, the browser can
-- neither read nor write this table. The security-definer trigger can.


-- --------------------------------------------------------------------------
-- 2. Profiles
-- One row per classmate. The id is the auth user's id, so a profile cannot
-- exist without an account and disappears with it.
-- --------------------------------------------------------------------------
create table if not exists public.profiles (
  id           uuid primary key references auth.users (id) on delete cascade,
  display_name text not null check (char_length(btrim(display_name)) between 2 and 40),
  batch        text not null default 'B1' check (batch in ('B1', 'B2')),
  role         text not null default 'member' check (role in ('member', 'admin')),
  created_at   timestamptz not null default now()
);

-- one name per person, case-insensitively, so nobody can post as someone else
create unique index if not exists profiles_display_name_key
  on public.profiles (lower(display_name));

alter table public.profiles enable row level security;


-- --------------------------------------------------------------------------
-- 3. Messages
-- Text only. The author is a foreign key, never a typed name.
-- --------------------------------------------------------------------------
create table if not exists public.messages (
  id         bigint generated always as identity primary key,
  sender_id  uuid not null references public.profiles (id) on delete cascade,
  body       text not null check (char_length(btrim(body)) between 1 and 2000),
  created_at timestamptz not null default now()
);

create index if not exists messages_created_at_idx
  on public.messages (created_at desc);

create index if not exists messages_sender_idx
  on public.messages (sender_id, created_at desc);

alter table public.messages enable row level security;


-- --------------------------------------------------------------------------
-- 4. Helpers
-- Both are security definer so a policy can ask "is this person a classmate?"
-- without recursing through the very policies it is checking.
-- --------------------------------------------------------------------------
create or replace function public.is_member()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (select 1 from public.profiles where id = auth.uid());
$$;

create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid() and role = 'admin'
  );
$$;


-- --------------------------------------------------------------------------
-- 5. Profile creation
-- Runs when an account is created. It writes a profile only if the invite
-- code is valid; otherwise the account exists but has no profile, and every
-- policy below then refuses it. The code gates membership, not signup.
-- --------------------------------------------------------------------------
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_name  text := btrim(coalesce(new.raw_user_meta_data ->> 'display_name', ''));
  v_code  text := btrim(coalesce(new.raw_user_meta_data ->> 'invite_code', ''));
  v_batch text := coalesce(new.raw_user_meta_data ->> 'batch', 'B1');
  v_ok    boolean;
begin
  if char_length(v_name) < 2 then
    return new;                       -- no name given: no profile
  end if;

  if v_batch not in ('B1', 'B2') then
    v_batch := 'B1';
  end if;

  select true into v_ok
  from public.invite_codes
  where code = v_code
    and uses < max_uses
    and (expires_at is null or expires_at > now());

  if not coalesce(v_ok, false) then
    return new;                       -- bad or used-up code: no profile
  end if;

  update public.invite_codes set uses = uses + 1 where code = v_code;

  begin
    insert into public.profiles (id, display_name, batch)
    values (new.id, v_name, v_batch);
  exception when unique_violation then
    -- the name is taken: keep the account, give it a distinguishable name
    insert into public.profiles (id, display_name, batch)
    values (new.id, left(v_name, 36) || ' ' || right(new.id::text, 3), v_batch);
  end;

  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();


-- --------------------------------------------------------------------------
-- 5b. Claiming a profile after Google sign-in
-- Signing in with Google does not carry an invite code, so the trigger above
-- creates nothing. This function is how such an account joins the class: the
-- page asks for the code, and the name comes from the Google account itself
-- rather than from a form.
-- --------------------------------------------------------------------------
drop function if exists public.claim_profile(text, text, text);

create or replace function public.claim_profile(
  p_invite_code  text,
  p_display_name text default null,
  p_batch        text default 'B1'
)
returns public.profiles
language plpgsql
security definer
set search_path = public
as $$
declare
  v_code  text := btrim(coalesce(p_invite_code, ''));
  v_name  text := btrim(coalesce(p_display_name, ''));
  v_batch text := coalesce(p_batch, 'B1');
  v_meta  jsonb;
  v_email text;
  v_ok    boolean;
  v_row   public.profiles;
  i       integer;
begin
  if auth.uid() is null then
    raise exception 'not signed in';
  end if;

  -- already a member: return what is there, do not spend a second code
  select * into v_row from public.profiles where id = auth.uid();
  if found then
    return v_row;
  end if;

  -- the name is read from the account, not typed into a form
  if v_name = '' then
    select u.raw_user_meta_data, u.email
      into v_meta, v_email
      from auth.users u
     where u.id = auth.uid();

    v_name := coalesce(
      nullif(btrim(v_meta ->> 'display_name'), ''),
      nullif(btrim(v_meta ->> 'full_name'), ''),
      nullif(btrim(v_meta ->> 'name'), ''),
      nullif(split_part(coalesce(v_email, ''), '@', 1), '')
    );
  end if;

  if v_name is null or char_length(v_name) < 2 then
    raise exception 'could not read a name from your account';
  end if;

  if v_batch not in ('B1', 'B2') then
    v_batch := 'B1';
  end if;

  select true into v_ok
  from public.invite_codes
  where code = v_code
    and uses < max_uses
    and (expires_at is null or expires_at > now());

  if not coalesce(v_ok, false) then
    raise exception 'that invite code is not valid';
  end if;

  update public.invite_codes set uses = uses + 1 where code = v_code;

  -- two classmates can share a name; the second becomes "Name 2"
  for i in 1..9 loop
    begin
      insert into public.profiles (id, display_name, batch)
      values (auth.uid(),
              case when i = 1 then v_name else v_name || ' ' || i end,
              v_batch)
      returning * into v_row;
      exit;
    exception when unique_violation then
      if i = 9 then
        raise exception 'that display name is taken, and so are its variants';
      end if;
    end;
  end loop;

  return v_row;
end;
$$;

grant execute on function public.claim_profile(text, text, text) to authenticated;


-- --------------------------------------------------------------------------
-- 5c. Pins, one set per classmate
-- A pin belongs to the person who made it: your pinned messages are yours,
-- and nobody else sees them. That is why this is a table of its own rather
-- than a column on the message — a column would be shared by everyone.
-- --------------------------------------------------------------------------
-- Anything built on those columns goes with them: the read view selects
-- them, and it is rebuilt further down. CASCADE here is deliberate and
-- narrow — it can only reach objects that reference these two columns.
drop view if exists public.messages_with_author cascade;

alter table public.messages drop column if exists pinned_by cascade;
alter table public.messages drop column if exists pinned_at cascade;
drop index if exists public.messages_pinned_idx;
drop policy if exists messages_pin on public.messages;

create table if not exists public.pins (
  user_id    uuid   not null references public.profiles (id) on delete cascade,
  message_id bigint not null references public.messages (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, message_id)
);

create index if not exists pins_user_idx on public.pins (user_id, created_at desc);

-- one pin per person, enforced here rather than trusted to the page
create unique index if not exists pins_one_per_user on public.pins (user_id);

alter table public.pins enable row level security;


-- --------------------------------------------------------------------------
-- 5d. Editing, replies and reports
-- An edit may only touch the body and the edited stamp, and only on your own
-- message — the column grant below is what enforces that, not the page.
-- --------------------------------------------------------------------------
alter table public.messages add column if not exists edited_at timestamptz;
alter table public.messages add column if not exists reply_to bigint
  references public.messages (id) on delete set null;

create index if not exists messages_reply_idx on public.messages (reply_to);

grant update (body, edited_at) on public.messages to authenticated;

drop policy if exists messages_edit on public.messages;
create policy messages_edit on public.messages
  for update to authenticated
  using (sender_id = auth.uid())
  with check (sender_id = auth.uid() and public.is_member());

-- a report is one row per person per message, read by its author or an admin
create table if not exists public.reports (
  id          bigint generated always as identity primary key,
  message_id  bigint not null references public.messages (id) on delete cascade,
  reporter_id uuid not null references public.profiles (id) on delete cascade,
  reason      text not null default '' check (char_length(reason) <= 500),
  created_at  timestamptz not null default now(),
  unique (message_id, reporter_id)
);

create index if not exists reports_message_idx on public.reports (message_id);

alter table public.reports enable row level security;

drop policy if exists reports_insert on public.reports;
create policy reports_insert on public.reports
  for insert to authenticated
  with check (reporter_id = auth.uid() and public.is_member());

drop policy if exists reports_read on public.reports;
create policy reports_read on public.reports
  for select to authenticated
  using (reporter_id = auth.uid() or public.is_admin());

-- when you last had the chat open: this is what "seen by" counts
alter table public.profiles add column if not exists last_read_at timestamptz;


-- --------------------------------------------------------------------------
-- 6. Rules
-- --------------------------------------------------------------------------
drop policy if exists profiles_read on public.profiles;
create policy profiles_read on public.profiles
  for select to authenticated
  using (public.is_member());

drop policy if exists profiles_update_own on public.profiles;
create policy profiles_update_own on public.profiles
  for update to authenticated
  using (id = auth.uid())
  with check (id = auth.uid());

-- a classmate may change their name and batch, and nothing else: role is
-- changed from the dashboard, not from the browser
revoke update on public.profiles from authenticated;
grant update (display_name, batch) on public.profiles to authenticated;

drop policy if exists pins_read on public.pins;
create policy pins_read on public.pins
  for select to authenticated
  using (user_id = auth.uid());

drop policy if exists pins_insert on public.pins;
create policy pins_insert on public.pins
  for insert to authenticated
  with check (user_id = auth.uid() and public.is_member());

drop policy if exists pins_delete on public.pins;
create policy pins_delete on public.pins
  for delete to authenticated
  using (user_id = auth.uid());

drop policy if exists messages_read on public.messages;
create policy messages_read on public.messages
  for select to authenticated
  using (public.is_member());

drop policy if exists messages_insert on public.messages;
create policy messages_insert on public.messages
  for insert to authenticated
  with check (sender_id = auth.uid() and public.is_member());

drop policy if exists messages_delete on public.messages;
create policy messages_delete on public.messages
  for delete to authenticated
  using (sender_id = auth.uid() or public.is_admin());


-- --------------------------------------------------------------------------
-- 6b. Privileges
-- Row level security decides which rows a classmate may touch; these grants
-- decide which tables and columns they may touch at all. Supabase normally
-- sets them for tables it creates itself, but being explicit here means the
-- schema works the same on any project and after any reset.
--
-- 'permission denied for table profiles' in the browser means this block has
-- not run yet.
-- --------------------------------------------------------------------------
grant usage on schema public to authenticated;

grant select on public.profiles to authenticated;
grant update (display_name, batch) on public.profiles to authenticated;

grant select, insert, delete on public.messages to authenticated;

grant usage, select on all sequences in schema public to authenticated;

grant execute on function public.is_member() to authenticated;
grant execute on function public.is_admin() to authenticated;
grant execute on function public.claim_profile(text, text, text) to authenticated;

-- the code list stays closed to the browser; the security-definer functions
-- above can still read it
revoke all on public.invite_codes from anon, authenticated;
revoke all on public.profiles from anon;
revoke all on public.messages from anon;


-- --------------------------------------------------------------------------
-- 7. A read view that carries the author's name
-- security_invoker keeps the caller's permissions, so the policies above
-- still apply through the view.
-- --------------------------------------------------------------------------
drop view if exists public.messages_with_author;

create view public.messages_with_author
with (security_invoker = true) as
select m.id,
       m.sender_id,
       m.body,
       m.created_at,
       m.edited_at,
       m.reply_to,
       p.display_name,
       pm.body             as reply_body,
       parent.display_name as reply_name
from public.messages m
join public.profiles p on p.id = m.sender_id
left join public.messages pm on pm.id = m.reply_to
left join public.profiles parent on parent.id = pm.sender_id;

grant select, insert, delete on public.pins to authenticated;

grant select, insert on public.reports to authenticated;

-- a classmate may move their own read marker
grant update (last_read_at) on public.profiles to authenticated;

grant select on public.messages_with_author to authenticated;


-- --------------------------------------------------------------------------
-- 8. Live updates
-- Lets the chat page receive new messages without refreshing.
-- --------------------------------------------------------------------------
do $$
begin
  alter publication supabase_realtime add table public.messages;
exception
  when duplicate_object then null;   -- already added
end;
$$;


-- --------------------------------------------------------------------------
-- 9. The invite code
-- This row is what turns an account into a classmate. Share the code in the
-- class group, not the repository link.
--
-- Note that this repository is public, so the code below is public too: treat
-- it as known and rotate it if strangers turn up. Rotating is one statement —
-- delete the old row and insert a new one. Accounts that already joined keep
-- working; the code only gates the door, it does not own anything.
-- --------------------------------------------------------------------------
insert into public.invite_codes (code, max_uses)
values ('t1m3d0x_g4m3r', 80)
on conflict (code) do nothing;

-- to rotate:  delete from public.invite_codes where code = 't1m3d0x_g4m3r';
--             insert into public.invite_codes (code, max_uses) values ('new-code', 80);
-- to see use: select code, uses, max_uses from public.invite_codes;


-- --------------------------------------------------------------------------
-- 10. Make yourself the admin
-- After you have signed up once, run this with your own email.
-- --------------------------------------------------------------------------
-- update public.profiles set role = 'admin'
-- where id = (select id from auth.users where email = 'kradam2557@gmail.com');


-- --------------------------------------------------------------------------
-- Check it worked
-- --------------------------------------------------------------------------
-- select table_name from information_schema.tables
--   where table_schema = 'public' order by table_name;
-- select * from public.invite_codes;
-- select count(*) from public.profiles;
