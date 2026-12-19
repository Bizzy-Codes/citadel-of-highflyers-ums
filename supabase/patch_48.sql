-- ============================================================
-- Citadel Highflyers UMS -- patch 48
--
-- PUBLISH RESULTS
--   Until now, a teacher's saved mark was live on the pupil's report
--   card the instant it was saved. This adds a draft state: every
--   result row now carries `published`. Existing rows are backfilled
--   to true (nothing a pupil could already see gets hidden by this
--   patch), but the column's default flips to false right after --
--   so every new mark a teacher saves (including an OCR-scanned
--   import, and an exam's marks sent to results) lands as a draft
--   only the teacher/admin can see, until the teacher hits
--   "Publish Results" for the whole class at once.
--
--   RLS already lets a teacher update their own class's result rows
--   via a new "update" policy below (insert/delete already could) --
--   the app just runs a plain UPDATE to flip published = true for
--   the pupils/subjects/term/session it's publishing, so no extra
--   function is needed for that part.
--
-- Run once in the Supabase SQL editor (after patch 47). Safe to re-run.
-- ============================================================

alter table public.results add column if not exists published boolean not null default true;
alter table public.results alter column published set default false;

-- ------------------------------------------------------------
-- Students may only ever see their own PUBLISHED results. Teachers
-- and admins are unaffected -- their existing policies already see
-- every row in their class/scope regardless of published, so they
-- can tell a draft from a published mark while they work.
-- ------------------------------------------------------------
drop policy if exists "students view own results" on public.results;
create policy "students view own results"
  on public.results for select
  using (student_id = auth.uid() and published = true);

-- ------------------------------------------------------------
-- Teachers could already insert/delete their own class's result
-- rows but had no UPDATE policy -- needed now so the app can flip
-- published on a batch of rows without deleting/reinserting them.
-- ------------------------------------------------------------
drop policy if exists "teachers update results for their class" on public.results;
create policy "teachers update results for their class"
  on public.results for update
  using (
    public.current_role() = 'teacher'
    and exists (
      select 1 from public.profiles p
      where p.id = student_id and p.grade = public.current_assigned_class()
    )
  )
  with check (
    public.current_role() = 'teacher'
    and exists (
      select 1 from public.profiles p
      where p.id = student_id and p.grade = public.current_assigned_class()
    )
  );

-- ------------------------------------------------------------
-- subject_class_stats -- re-created unchanged except the class_scores
-- CTE now only counts published marks, so a classmate's still-draft
-- score can never shift the live average/highest/lowest/position
-- this returns, even behind the scenes.
-- ------------------------------------------------------------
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
  )
  select
    min(score)::numeric,
    round(avg(score)::numeric, 2),
    max(score)::numeric,
    (select student_rank from ranked where student_id = p_student_id),
    count(*)
  from class_scores;
$$;

grant execute on function public.subject_class_stats to authenticated;
