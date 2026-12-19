-- ============================================================
-- Citadel Highflyers UMS -- patch 47
--
-- EXAMS
--   An exam is built exactly like a test (same questions, marks, timer,
--   live monitor, essay marking). The only differences are a "kind"
--   marker on the row and one extra step: when the teacher presses
--   "Send marks to results", every pupil's exam mark is written into
--   the EXAM column (out of 60) of that subject on the report card for
--   the current term. CA1 and CA2 already typed there are kept, and the
--   total and grade are worked out again.
--
-- Run once in the Supabase SQL editor (after patch 46). Safe to re-run.
-- ============================================================

alter table public.tests add column if not exists kind text not null default 'test';
alter table public.tests drop constraint if exists tests_kind_check;
alter table public.tests add constraint tests_kind_check check (kind in ('test', 'exam'));

-- ------------------------------------------------------------
-- sync_exam_to_results
--   Pupils who submitted (or ran out of time) get
--   round(score / max_score * 60, 2) as their exam mark. A pupil who
--   was terminated or never started is left alone, so a teacher can
--   still enter their mark by hand on the results sheet.
--   Returns how many pupils' results were written.
-- ------------------------------------------------------------
create or replace function public.sync_exam_to_results(p_test_id uuid, p_term text, p_session text)
returns int
language plpgsql
security definer
set search_path = public
as $function$
declare
  v_role text := coalesce(public.current_role(), '');
  v_test public.tests%rowtype;
  v_subject text;
  r record;
  v_exam numeric;
  v_ca1 numeric;
  v_ca2 numeric;
  v_score int;
  v_grade text;
  v_count int := 0;
begin
  if v_role not in ('teacher', 'admin') then
    raise exception 'Not allowed';
  end if;
  if p_term not in ('1st Term', '2nd Term', '3rd Term') or coalesce(trim(p_session), '') = '' then
    raise exception 'Choose a valid term and session';
  end if;


  select * into v_test from public.tests where id = p_test_id;
  if not found then raise exception 'Exam not found'; end if;
  if v_test.kind <> 'exam' then raise exception 'This is a test, not an exam'; end if;
  if v_role = 'teacher'
     and v_test.class_name is distinct from public.current_assigned_class()
     and v_test.created_by is distinct from auth.uid() then
    raise exception 'Not allowed';
  end if;

  -- Use the class's own spelling of the subject so the mark lands on the
  -- right row of the report card.
  select s into v_subject
    from public.class_subjects cs, unnest(cs.subjects) as s
   where cs.class_name = v_test.class_name
     and lower(trim(s)) = lower(trim(v_test.subject))
   limit 1;
  v_subject := coalesce(v_subject, trim(v_test.subject));

  for r in
    select ta.student_id, ta.score, ta.max_score
      from public.test_attempts ta
      join public.profiles p on p.id = ta.student_id
     where ta.test_id = p_test_id
       and ta.status in ('submitted', 'expired')
       and p.grade = v_test.class_name
  loop
    v_exam := case when coalesce(r.max_score, 0) > 0
                   then least(60, greatest(0, round(coalesce(r.score, 0) / r.max_score * 60, 2)))
                   else 0 end;

    select ca1, ca2 into v_ca1, v_ca2
      from public.results
     where student_id = r.student_id and subject = v_subject and term = p_term and session = p_session
     limit 1;

    v_score := least(100, greatest(0, round(coalesce(v_ca1, 0) + coalesce(v_ca2, 0) + v_exam)::int));
    v_grade := case when v_score >= 90 then 'A+' when v_score >= 80 then 'A' when v_score >= 70 then 'B+'
                    when v_score >= 60 then 'B'  when v_score >= 50 then 'C' when v_score >= 40 then 'D'
                    else 'E' end;

    delete from public.results
     where student_id = r.student_id and subject = v_subject and term = p_term and session = p_session;
    insert into public.results (student_id, subject, term, session, ca1, ca2, exam, score, grade)
    values (r.student_id, v_subject, p_term, p_session, v_ca1, v_ca2, v_exam, v_score, v_grade);

    v_count := v_count + 1;
  end loop;

  return v_count;
end;
$function$;

revoke all on function public.sync_exam_to_results(uuid, text, text) from public, anon;
grant execute on function public.sync_exam_to_results(uuid, text, text) to authenticated;
