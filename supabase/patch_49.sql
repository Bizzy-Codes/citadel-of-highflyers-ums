-- patch_49: fix "Total in Class" on report cards.
--
-- subject_class_stats() was returning total_in_class as count(*) from
-- class_scores -- i.e. how many classmates happen to have a *published*
-- score for this one subject/term/session. Any pupil not yet marked (or
-- whose result wasn't published yet) for that specific subject dropped
-- out of the count, so "Total in Class" showed a number smaller than the
-- real class roster, and it could differ subject to subject.
--
-- total_in_class should just be the class's actual headcount: everyone
-- with role='student' and the same grade/class, independent of whether
-- they have a score for this particular subject. lowest/average/highest/
-- class_position are left exactly as before (still subject-scoped,
-- published-only).
create or replace function public.subject_class_stats(
  p_student_id uuid, p_subject text, p_term_value text, p_session text
)
returns table(lowest numeric, average numeric, highest numeric, class_position bigint, total_in_class bigint)
language sql stable security definer set search_path = public as $$
  with target_class as (
    select grade from public.profiles where id = p_student_id
  ),
  class_scores as (
    select res.student_id, res.score
    from public.results res join public.profiles pr on pr.id = res.student_id
    where res.subject = p_subject
      and res.term = p_term_value
      and res.session = p_session
      and res.published = true
      and pr.role = 'student'
      and pr.grade = (select grade from target_class)
  ),
  ranked as (
    select student_id, rank() over (order by score desc) as student_rank from class_scores
  ),
  class_roster as (
    select count(*) as roster_count
    from public.profiles
    where role = 'student' and grade = (select grade from target_class)
  )
  select
    (select min(score)::numeric from class_scores),
    (select round(avg(score)::numeric, 2) from class_scores),
    (select max(score)::numeric from class_scores),
    (select student_rank from ranked where student_id = p_student_id),
    (select roster_count from class_roster);
$$;

grant execute on function public.subject_class_stats to authenticated;
