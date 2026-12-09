-- Emailed History reports are limited to 5 a month per user, so the button can't be used to send
-- mail in bulk. Each send is logged here; the app claims one before sending, and gives it back if
-- the email then fails, so a failure doesn't use one up. A month is a calendar month in UTC.

create table public.report_sends (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  sent_at timestamptz not null default now()
);

create index report_sends_user_sent_idx on public.report_sends (user_id, sent_at desc);

alter table public.report_sends enable row level security;

-- Users can see their own sends, to show what's left. They can't add or remove rows themselves:
-- only the functions below do, so the limit can't be gone around.
create policy "Users see their own report sends" on public.report_sends
  for select to authenticated
  using (user_id = (select auth.uid()));

revoke all on public.report_sends from anon, authenticated;
grant select on public.report_sends to authenticated;

-- Claims one of this month's sends for the signed-in user. Returns the claim's id, or null when
-- the month's sends are used up. The limit lives here, not in an argument, since anyone signed in
-- can call this directly. A lock per user makes two sends at once count as two.
create function public.claim_report_send()
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_used integer;
  v_id uuid;
begin
  if v_user is null then
    raise exception 'Not signed in' using errcode = '42501';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('report_sends:' || v_user::text, 0));

  select count(*) into v_used
    from public.report_sends
    where user_id = v_user
      and sent_at >= date_trunc('month', now() at time zone 'utc') at time zone 'utc';

  if v_used >= 5 then
    return null;
  end if;

  insert into public.report_sends (user_id) values (v_user) returning id into v_id;
  return v_id;
end;
$$;

-- Gives a claimed send back, when the email couldn't be sent. Only the user's own, and only one
-- from the last few minutes, so it can't be used to undo sends that went out.
-- Also how many of this month's sends are left, for the page to show.
create function public.report_sends_left()
returns integer
language sql
stable
security invoker
set search_path = ''
as $$
  select greatest(0, 5 - count(*))::integer
    from public.report_sends
    where user_id = auth.uid()
      and sent_at >= date_trunc('month', now() at time zone 'utc') at time zone 'utc';
$$;

create function public.release_report_send(p_id uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  delete from public.report_sends
    where id = p_id
      and user_id = auth.uid()
      and sent_at > now() - interval '5 minutes';
$$;

revoke all on function public.claim_report_send() from public, anon;
revoke all on function public.release_report_send(uuid) from public, anon;
grant execute on function public.claim_report_send() to authenticated;
grant execute on function public.release_report_send(uuid) to authenticated;
revoke all on function public.report_sends_left() from public, anon;
grant execute on function public.report_sends_left() to authenticated;
