-- ============================================================
-- Patch 50: school-wide term dates + registered signatures.
-- Run once, after patch_49.sql. Safe to run again.
--
-- 1. term_dates
--    "This Term Ends" / "Next Term Begins" used to be typed per pupil,
--    so classmates ended up with different dates. The admin now sets
--    them once per term on the Academic Calendar page and every report
--    card for that term reads them. One row per term + session, so an
--    old report card keeps the dates of its own term.
--
-- 2. registered_signatures
--    A teacher draws their signature once on their Profile and it
--    appears on every report card in their class. The admin's Profile
--    holds the Head Master's.
--
-- 3. Freezing. Live signatures only apply to the CURRENT term. When the
--    admin moves the calendar on, or a pupil changes class, whatever
--    signature applied is copied onto the report card itself, so an old
--    report card never changes hands to a newer teacher.
-- ============================================================

-- ------------------------------------------------------------
-- 1. Term dates
-- ------------------------------------------------------------
create table if not exists public.term_dates (
  term text not null check (term in ('1st Term', '2nd Term', '3rd Term')),
  session text not null check (btrim(session) <> ''),
  term_ends date,
  next_term_begins date,
  updated_by uuid references public.profiles(id) on delete set null,
  updated_at timestamptz not null default now(),
  primary key (term, session),
  constraint term_dates_order check (term_ends is null or next_term_begins is null or next_term_begins > term_ends)
);

alter table public.term_dates enable row level security;
revoke all on public.term_dates from anon;
grant select, insert, update, delete on public.term_dates to authenticated;

drop policy if exists "everyone reads term dates" on public.term_dates;
create policy "everyone reads term dates"
  on public.term_dates for select to authenticated using (true);

drop policy if exists "admins manage term dates" on public.term_dates;
create policy "admins manage term dates"
  on public.term_dates for all to authenticated
  using (public.current_role() = 'admin')
  with check (public.current_role() = 'admin');

-- ------------------------------------------------------------
-- 2. Registered signatures
--    slot = 'headmaster', or the teacher's own profile id.
-- ------------------------------------------------------------
create table if not exists public.registered_signatures (
  slot text primary key,
  signature text not null check (signature like 'data:image/png;base64,%' and length(signature) < 400000),
  updated_at timestamptz not null default now()
);

alter table public.registered_signatures enable row level security;
revoke all on public.registered_signatures from anon;
grant select, insert, update, delete on public.registered_signatures to authenticated;

-- Nobody can browse other people's signatures: a teacher reaches only
-- their own row, an admin only the Head Master's. Report cards get them
-- through report_card_signatures() below.
drop policy if exists "own registered signature" on public.registered_signatures;
create policy "own registered signature"
  on public.registered_signatures for all to authenticated
  using (
    (public.current_role() = 'teacher' and slot = auth.uid()::text)
    or (public.current_role() = 'admin' and slot = 'headmaster')
  )
  with check (
    (public.current_role() = 'teacher' and slot = auth.uid()::text)
    or (public.current_role() = 'admin' and slot = 'headmaster')
  );

-- The class teacher's registered signature. If a class has two class
-- teachers, the most recently registered signature is used.
create or replace function public.class_teacher_signature(p_class text)
returns text
language sql stable security definer set search_path = public as $$
  select rs.signature
  from public.registered_signatures rs
  join public.profiles t on t.id::text = rs.slot
  where t.role = 'teacher'
    and coalesce(t.teacher_kind, 'main') = 'main'
    and t.assigned_class = p_class
  order by rs.updated_at desc
  limit 1;
$$;
revoke all on function public.class_teacher_signature(text) from public, anon, authenticated;

create or replace function public.report_card_signatures(p_student_id uuid)
returns table(headmaster text, class_teacher text)
language plpgsql stable security definer set search_path = public as $$
declare
  v_class text;
  v_role text := coalesce(public.current_role(), '');
begin
  select grade into v_class from public.profiles where id = p_student_id and role = 'student';
  if not found or auth.uid() is null then return; end if;

  -- Same people who can open the report card itself.
  if not (
    auth.uid() = p_student_id
    or v_role = 'admin'
    or (v_role = 'teacher' and v_class = public.current_assigned_class())
  ) then
    return;
  end if;

  return query select
    (select rs.signature from public.registered_signatures rs where rs.slot = 'headmaster'),
    public.class_teacher_signature(v_class);
end;
$$;
revoke all on function public.report_card_signatures(uuid) from public, anon;
grant execute on function public.report_card_signatures(uuid) to authenticated;

-- ------------------------------------------------------------
-- 3. Freezing signatures onto report cards
-- ------------------------------------------------------------
create or replace function public.freeze_report_card_signatures(
  p_student_id uuid, p_class text, p_term text, p_session text
)
returns void
language plpgsql security definer set search_path = public as $$
declare
  v_head text;
  v_teacher text := public.class_teacher_signature(p_class);
begin
  select signature into v_head from public.registered_signatures where slot = 'headmaster';
  if v_head is null and v_teacher is null then return; end if;

  insert into public.report_cards as rc (student_id, term, session, headmaster_signature, class_teacher_signature)
  values (p_student_id, p_term, p_session, v_head, v_teacher)
  on conflict (student_id, term, session) do update
    set headmaster_signature = coalesce(excluded.headmaster_signature, rc.headmaster_signature),
        class_teacher_signature = coalesce(excluded.class_teacher_signature, rc.class_teacher_signature);
end;
$$;
revoke all on function public.freeze_report_card_signatures(uuid, text, text, text) from public, anon, authenticated;

-- The calendar moves to another term: sign off the one that just ended.
create or replace function public.freeze_signatures_on_term_change()
returns trigger
language plpgsql security definer set search_path = public as $$
declare r record;
begin
  if old.current_term is null or old.current_session is null then return new; end if;
  begin
    for r in
      select distinct p.id, p.grade
      from public.results res join public.profiles p on p.id = res.student_id
      where res.term = old.current_term and res.session = old.current_session
    loop
      perform public.freeze_report_card_signatures(r.id, r.grade, old.current_term, old.current_session);
    end loop;
  exception when others then
    -- Never block the admin from moving the calendar on.
    raise warning 'freeze_signatures_on_term_change: %', sqlerrm;
  end;
  return new;
end;
$$;
revoke all on function public.freeze_signatures_on_term_change() from public, anon, authenticated;

drop trigger if exists freeze_signatures_on_term_change_trg on public.academic_calendar;
create trigger freeze_signatures_on_term_change_trg
  after update on public.academic_calendar
  for each row
  when (old.current_term is distinct from new.current_term or old.current_session is distinct from new.current_session)
  execute function public.freeze_signatures_on_term_change();

-- A pupil is promoted (or moved): sign off this term's card with the
-- class they are leaving. promote_student() has already archived their
-- results by the time the class changes, hence the history check.
create or replace function public.freeze_signatures_on_class_change()
returns trigger
language plpgsql security definer set search_path = public as $$
declare v_term text; v_session text;
begin
  begin
    select current_term, current_session into v_term, v_session from public.academic_calendar where id = 1;
    if v_term is not null and v_session is not null and (
      exists (select 1 from public.results r where r.student_id = old.id and r.term = v_term and r.session = v_session)
      or exists (
        select 1 from public.academic_history h, jsonb_array_elements(h.results) e
        where h.student_id = old.id and h.grade = old.grade
          and e->>'term' = v_term and e->>'session' = v_session
      )
    ) then
      perform public.freeze_report_card_signatures(old.id, old.grade, v_term, v_session);
    end if;
  exception when others then
    -- Never block a promotion.
    raise warning 'freeze_signatures_on_class_change: %', sqlerrm;
  end;
  return new;
end;
$$;
revoke all on function public.freeze_signatures_on_class_change() from public, anon, authenticated;

drop trigger if exists freeze_signatures_on_class_change_trg on public.profiles;
create trigger freeze_signatures_on_class_change_trg
  after update on public.profiles
  for each row
  when (old.role = 'student' and old.grade is not null and old.grade is distinct from new.grade)
  execute function public.freeze_signatures_on_class_change();

notify pgrst, 'reload schema';
