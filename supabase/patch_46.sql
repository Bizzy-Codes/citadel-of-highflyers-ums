-- ============================================================
-- Citadel Highflyers UMS -- patch 46
--
-- LESSON PATHS ("learn at home" levels)
--   A teacher builds a Lesson Path for a class and subject: an ordered
--   list of LEVELS. Each level is one short teaching video plus a few
--   multiple-choice questions (the AI can draft them from the video;
--   the teacher always checks them). A pupil watches the video, answers
--   the questions, and only when they pass does the next level open.
--   Stars are earned for each level.
--
--   Everything is read and written through functions, so a pupil can
--   never see the answer key or someone else's progress.
--
-- Run once in the Supabase SQL editor (after patch 45). Safe to re-run.
-- ============================================================

-- ------------------------------------------------------------
-- tables
-- ------------------------------------------------------------
create table if not exists public.lesson_paths (
  id uuid primary key default gen_random_uuid(),
  class_name text not null,
  subject text not null,
  title text not null check (char_length(title) between 2 and 120),
  description text check (description is null or char_length(description) <= 400),
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists lesson_paths_class_idx on public.lesson_paths (class_name, subject);

create table if not exists public.lesson_levels (
  id uuid primary key default gen_random_uuid(),
  path_id uuid not null references public.lesson_paths(id) on delete cascade,
  position int not null default 1,
  title text not null check (char_length(title) between 2 and 120),
  video_provider text not null default 'youtube' check (video_provider in ('youtube', 'storage')),
  video_ref text not null default '',          -- YouTube video id (or a storage path later)
  pass_percent int not null default 80 check (pass_percent between 20 and 100),
  published boolean not null default false,
  notified_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists lesson_levels_path_idx on public.lesson_levels (path_id, position);

create table if not exists public.lesson_questions (
  id uuid primary key default gen_random_uuid(),
  level_id uuid not null references public.lesson_levels(id) on delete cascade,
  position int not null default 1,
  prompt text not null check (char_length(prompt) between 3 and 400),
  options jsonb not null,                      -- [{"key":"A","text":"..."}, ...]
  correct_key text not null,
  explanation text check (explanation is null or char_length(explanation) <= 400)
);
create index if not exists lesson_questions_level_idx on public.lesson_questions (level_id, position);

create table if not exists public.lesson_progress (
  student_id uuid not null references public.profiles(id) on delete cascade,
  level_id uuid not null references public.lesson_levels(id) on delete cascade,
  attempts int not null default 0,
  best_score int not null default 0,
  best_total int not null default 0,
  passed boolean not null default false,
  passed_at timestamptz,
  updated_at timestamptz not null default now(),
  primary key (student_id, level_id)
);

alter table public.lesson_paths enable row level security;
alter table public.lesson_levels enable row level security;
alter table public.lesson_questions enable row level security;
alter table public.lesson_progress enable row level security;
-- No table policies on purpose: the functions below are the only way in.
revoke all on public.lesson_paths, public.lesson_levels, public.lesson_questions, public.lesson_progress from anon, authenticated;

-- ------------------------------------------------------------
-- helpers
-- ------------------------------------------------------------
-- Admins manage any class. A class teacher manages their class. A
-- subject teacher manages only the subjects they were given.
create or replace function public.lesson_can_manage(p_class text, p_subject text)
returns boolean
language plpgsql stable security definer set search_path = public as $$
declare
  v_role text := coalesce(public.current_role(), '');
  v_kind text;
begin
  if v_role = 'admin' then return true; end if;
  if v_role <> 'teacher' or p_class is null then return false; end if;
  if public.my_class() is distinct from p_class then return false; end if;
  select teacher_kind into v_kind from public.profiles where id = auth.uid();
  if coalesce(v_kind, 'main') <> 'sub' then return true; end if;
  return exists (
    select 1 from public.teacher_classes tc
     where tc.teacher_id = auth.uid() and tc.class_name = p_class and p_subject = any (tc.subjects)
  );
end;
$$;

-- Has this pupil passed every earlier published level of the path?
create or replace function public.lesson_level_unlocked(p_level uuid, p_student uuid)
returns boolean
language sql stable security definer set search_path = public as $$
  select not exists (
    select 1
      from public.lesson_levels me
      join public.lesson_levels prev
        on prev.path_id = me.path_id and prev.published and prev.position < me.position
     where me.id = p_level
       and not exists (
         select 1 from public.lesson_progress pr
          where pr.level_id = prev.id and pr.student_id = p_student and pr.passed
       )
  );
$$;

create or replace function public.lesson_stars(p_score int, p_total int, p_passed boolean)
returns int language sql immutable as $$
  select case
           when not p_passed then 0
           when p_total > 0 and p_score >= p_total then 3
           else 2
         end;
$$;

-- ------------------------------------------------------------
-- pupil side
-- ------------------------------------------------------------
-- The level map for a class: every published level, and whether it is
-- locked, open or done for the signed-in pupil.
create or replace function public.lesson_map(p_class text)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_staff boolean := public.spotlight_is_staff_of(p_class);
  v_out jsonb := '[]'::jsonb;
  v_levels jsonb;
  v_prev_ok boolean;
  v_done int;
  v_total int;
  pth record;
  lv record;
  v_status text;
begin
  if not public.spotlight_can_access(p_class) then raise exception 'Not allowed'; end if;

  for pth in
    select * from public.lesson_paths where class_name = p_class order by subject, created_at
  loop
    v_levels := '[]'::jsonb;
    v_prev_ok := true;
    v_done := 0; v_total := 0;
    for lv in
      select l.id, l.position, l.title, l.pass_percent,
             coalesce(pr.passed, false) as passed,
             coalesce(pr.best_score, 0) as best_score,
             coalesce(pr.best_total, 0) as best_total,
             coalesce(pr.attempts, 0) as attempts
        from public.lesson_levels l
        left join public.lesson_progress pr on pr.level_id = l.id and pr.student_id = v_uid
       where l.path_id = pth.id and l.published
       order by l.position, l.created_at
    loop
      v_total := v_total + 1;
      if lv.passed then v_status := 'done'; v_done := v_done + 1;
      elsif v_prev_ok or v_staff then v_status := 'open';
      else v_status := 'locked'; end if;
      v_levels := v_levels || jsonb_build_array(jsonb_build_object(
        'id', lv.id, 'position', lv.position, 'title', lv.title, 'status', v_status,
        'best_score', lv.best_score, 'best_total', lv.best_total, 'attempts', lv.attempts,
        'stars', public.lesson_stars(lv.best_score, lv.best_total, lv.passed)
      ));
      if not lv.passed then v_prev_ok := false; end if;
    end loop;

    if v_total > 0 then
      v_out := v_out || jsonb_build_array(jsonb_build_object(
        'id', pth.id, 'subject', pth.subject, 'title', pth.title, 'description', pth.description,
        'done', v_done, 'total', v_total, 'levels', v_levels
      ));
    end if;
  end loop;
  return v_out;
end;
$$;

-- One level: the video and the questions (never the answers).
create or replace function public.lesson_level_get(p_level uuid)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_l record;
  v_manage boolean;
  v_staff boolean;
  v_qs jsonb;
  v_next uuid;
  v_prog record;
begin
  select l.id, l.title, l.video_provider, l.video_ref, l.pass_percent, l.published, l.position, l.path_id,
         p.class_name, p.subject, p.title as path_title
    into v_l
    from public.lesson_levels l join public.lesson_paths p on p.id = l.path_id
   where l.id = p_level;
  if not found then raise exception 'Lesson not found'; end if;
  if not public.spotlight_can_access(v_l.class_name) then raise exception 'Not allowed'; end if;

  v_manage := public.lesson_can_manage(v_l.class_name, v_l.subject);
  v_staff := public.spotlight_is_staff_of(v_l.class_name);
  if not v_manage then
    if not v_l.published then raise exception 'This lesson is not open yet'; end if;
    if not v_staff and not public.lesson_level_unlocked(p_level, v_uid) then
      raise exception 'Finish the earlier levels first';
    end if;
  end if;

  select coalesce(jsonb_agg(jsonb_build_object('id', q.id, 'prompt', q.prompt, 'options', q.options) order by q.position), '[]'::jsonb)
    into v_qs from public.lesson_questions q where q.level_id = p_level;

  select n.id into v_next from public.lesson_levels n
   where n.path_id = v_l.path_id and n.published and n.position > v_l.position
   order by n.position limit 1;

  select * into v_prog from public.lesson_progress where student_id = v_uid and level_id = p_level;

  return jsonb_build_object(
    'id', v_l.id, 'title', v_l.title, 'subject', v_l.subject, 'path_title', v_l.path_title,
    'position', v_l.position, 'video_provider', v_l.video_provider, 'video_ref', v_l.video_ref,
    'pass_percent', v_l.pass_percent, 'questions', v_qs, 'next_level_id', v_next,
    'is_preview', v_staff,
    'passed', coalesce(v_prog.passed, false),
    'best_score', coalesce(v_prog.best_score, 0),
    'best_total', coalesce(v_prog.best_total, 0)
  );
end;
$$;

-- Mark a level's answers. Only pupils earn progress.
create or replace function public.lesson_level_submit(p_level uuid, p_answers jsonb)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_l record;
  q record;
  v_total int := 0;
  v_score int := 0;
  v_pct int;
  v_passed boolean;
  v_chosen text;
  v_ok boolean;
  v_results jsonb := '[]'::jsonb;
  v_was_passed boolean := false;
  v_next uuid;
  v_best_score int;
  v_best_total int;
begin
  if coalesce(public.current_role(), '') <> 'student' then raise exception 'Only pupils can take lessons'; end if;
  select l.id, l.pass_percent, l.published, l.position, l.path_id, p.class_name
    into v_l
    from public.lesson_levels l join public.lesson_paths p on p.id = l.path_id
   where l.id = p_level;
  if not found or not v_l.published then raise exception 'Lesson not found'; end if;
  if not public.spotlight_can_access(v_l.class_name) then raise exception 'Not allowed'; end if;
  if not public.lesson_level_unlocked(p_level, v_uid) then raise exception 'Finish the earlier levels first'; end if;

  for q in select * from public.lesson_questions where level_id = p_level order by position loop
    v_total := v_total + 1;
    v_chosen := upper(coalesce(p_answers ->> q.id::text, ''));
    v_ok := v_chosen = upper(q.correct_key);
    if v_ok then v_score := v_score + 1; end if;
    v_results := v_results || jsonb_build_array(jsonb_build_object(
      'question_id', q.id, 'correct', v_ok, 'chosen', v_chosen,
      'correct_key', q.correct_key, 'explanation', q.explanation
    ));
  end loop;
  if v_total = 0 then raise exception 'This lesson has no questions yet'; end if;

  v_pct := round(100.0 * v_score / v_total);
  v_passed := v_pct >= v_l.pass_percent;

  select passed into v_was_passed from public.lesson_progress where student_id = v_uid and level_id = p_level;
  v_was_passed := coalesce(v_was_passed, false);

  insert into public.lesson_progress as pr (student_id, level_id, attempts, best_score, best_total, passed, passed_at, updated_at)
  values (v_uid, p_level, 1, v_score, v_total, v_passed, case when v_passed then now() end, now())
  on conflict (student_id, level_id) do update
    set attempts = pr.attempts + 1,
        best_score = case when v_score::numeric / v_total > pr.best_score::numeric / greatest(pr.best_total, 1)
                          then v_score else pr.best_score end,
        best_total = case when v_score::numeric / v_total > pr.best_score::numeric / greatest(pr.best_total, 1)
                          then v_total else pr.best_total end,
        passed = pr.passed or v_passed,
        passed_at = coalesce(pr.passed_at, case when v_passed then now() end),
        updated_at = now()
  returning pr.best_score, pr.best_total into v_best_score, v_best_total;

  select n.id into v_next from public.lesson_levels n
   where n.path_id = v_l.path_id and n.published and n.position > v_l.position
   order by n.position limit 1;

  -- Only a pass shows the right answers and the reasons; a miss just shows
  -- which ones to look at again, so the level still has to be learned.
  if not v_passed then
    select coalesce(jsonb_agg(r - 'correct_key' - 'explanation'), '[]'::jsonb) into v_results
      from jsonb_array_elements(v_results) r;
  end if;

  return jsonb_build_object(
    'score', v_score, 'total', v_total, 'percent', v_pct, 'passed', v_passed,
    'first_pass', v_passed and not v_was_passed,
    'stars', public.lesson_stars(v_score, v_total, v_passed),
    'best_stars', public.lesson_stars(v_best_score, v_best_total, v_passed or v_was_passed),
    'results', v_results, 'next_level_id', v_next
  );
end;
$$;

-- ------------------------------------------------------------
-- teacher side
-- ------------------------------------------------------------
create or replace function public.lesson_paths_list(p_class text)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_out jsonb := '[]'::jsonb;
  v_levels jsonb;
  v_pupils int;
  pth record;
  lv record;
begin
  if not public.spotlight_is_staff_of(p_class) then raise exception 'Not allowed'; end if;
  select count(*) into v_pupils from public.profiles
   where role = 'student' and grade = p_class and coalesce(status, 'Active') = 'Active' and graduated_at is null;

  for pth in
    select * from public.lesson_paths where class_name = p_class order by subject, created_at
  loop
    continue when not public.lesson_can_manage(p_class, pth.subject);
    v_levels := '[]'::jsonb;
    for lv in
      select l.id, l.position, l.title, l.published, l.video_ref, l.pass_percent,
             (select count(*) from public.lesson_questions q where q.level_id = l.id) as questions,
             (select count(*) from public.lesson_progress pr where pr.level_id = l.id and pr.passed) as passed_count
        from public.lesson_levels l
       where l.path_id = pth.id
       order by l.position, l.created_at
    loop
      v_levels := v_levels || jsonb_build_array(jsonb_build_object(
        'id', lv.id, 'position', lv.position, 'title', lv.title, 'published', lv.published,
        'video_ref', lv.video_ref, 'pass_percent', lv.pass_percent,
        'questions', lv.questions, 'passed_count', lv.passed_count
      ));
    end loop;
    v_out := v_out || jsonb_build_array(jsonb_build_object(
      'id', pth.id, 'subject', pth.subject, 'title', pth.title, 'description', pth.description,
      'levels', v_levels
    ));
  end loop;
  return jsonb_build_object('paths', v_out, 'pupils', v_pupils);
end;
$$;

create or replace function public.lesson_path_save(p_id uuid, p_class text, p_subject text, p_title text, p_description text default null)
returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_id uuid := p_id;
  v_class text;
  v_subject text;
begin
  if p_id is null then
    if not public.lesson_can_manage(p_class, p_subject) then raise exception 'Not allowed'; end if;
    insert into public.lesson_paths (class_name, subject, title, description, created_by)
    values (p_class, trim(p_subject), trim(p_title), nullif(trim(coalesce(p_description, '')), ''), auth.uid())
    returning id into v_id;
  else
    select class_name, subject into v_class, v_subject from public.lesson_paths where id = p_id;
    if not found then raise exception 'Path not found'; end if;
    if not public.lesson_can_manage(v_class, v_subject) then raise exception 'Not allowed'; end if;
    update public.lesson_paths
       set title = trim(p_title), description = nullif(trim(coalesce(p_description, '')), '')
     where id = p_id;
  end if;
  return v_id;
end;
$$;

create or replace function public.lesson_path_delete(p_id uuid)
returns void
language plpgsql security definer set search_path = public as $$
declare v_class text; v_subject text;
begin
  select class_name, subject into v_class, v_subject from public.lesson_paths where id = p_id;
  if not found then return; end if;
  if not public.lesson_can_manage(v_class, v_subject) then raise exception 'Not allowed'; end if;
  delete from public.lesson_paths where id = p_id;
end;
$$;

-- A level for editing, with the answer key.
create or replace function public.lesson_level_get_edit(p_level uuid)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_l record;
  v_qs jsonb;
begin
  select l.*, p.class_name, p.subject, p.title as path_title
    into v_l
    from public.lesson_levels l join public.lesson_paths p on p.id = l.path_id
   where l.id = p_level;
  if not found then raise exception 'Lesson not found'; end if;
  if not public.lesson_can_manage(v_l.class_name, v_l.subject) then raise exception 'Not allowed'; end if;

  select coalesce(jsonb_agg(jsonb_build_object(
           'prompt', q.prompt, 'options', q.options, 'correct_key', q.correct_key, 'explanation', q.explanation
         ) order by q.position), '[]'::jsonb)
    into v_qs from public.lesson_questions q where q.level_id = p_level;

  return jsonb_build_object(
    'id', v_l.id, 'path_id', v_l.path_id, 'path_title', v_l.path_title, 'subject', v_l.subject,
    'class_name', v_l.class_name, 'title', v_l.title, 'video_provider', v_l.video_provider,
    'video_ref', v_l.video_ref, 'pass_percent', v_l.pass_percent, 'published', v_l.published,
    'questions', v_qs
  );
end;
$$;

-- Create or update a level together with all of its questions.
create or replace function public.lesson_level_save(
  p_id uuid, p_path uuid, p_title text, p_video_provider text, p_video_ref text,
  p_pass_percent int, p_published boolean, p_questions jsonb)
returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_id uuid := p_id;
  v_path uuid := p_path;
  v_class text; v_subject text; v_path_title text;
  v_notified timestamptz;
  v_pos int;
  v_n int := 0;
  q jsonb;
  v_keys text[];
  v_ref text := trim(coalesce(p_video_ref, ''));
begin
  if v_id is not null then
    select path_id, notified_at into v_path, v_notified from public.lesson_levels where id = v_id;
    if not found then raise exception 'Lesson not found'; end if;
  end if;
  select class_name, subject, title into v_class, v_subject, v_path_title from public.lesson_paths where id = v_path;
  if not found then raise exception 'Path not found'; end if;
  if not public.lesson_can_manage(v_class, v_subject) then raise exception 'Not allowed'; end if;

  if p_video_provider = 'youtube' and v_ref !~ '^[A-Za-z0-9_-]{11}$' and (p_published or v_ref <> '') then
    raise exception 'That does not look like a YouTube video link';
  end if;
  if jsonb_typeof(coalesce(p_questions, '[]'::jsonb)) <> 'array' then raise exception 'Bad questions'; end if;
  if p_published and jsonb_array_length(coalesce(p_questions, '[]'::jsonb)) < 1 then
    raise exception 'Add at least one question before opening the lesson to pupils';
  end if;
  if p_published and v_ref = '' then raise exception 'Add the video before opening the lesson to pupils'; end if;

  if v_id is null then
    select coalesce(max(position), 0) + 1 into v_pos from public.lesson_levels where path_id = v_path;
    insert into public.lesson_levels (path_id, position, title, video_provider, video_ref, pass_percent, published)
    values (v_path, v_pos, trim(p_title), p_video_provider, v_ref, p_pass_percent, p_published)
    returning id into v_id;
  else
    update public.lesson_levels
       set title = trim(p_title), video_provider = p_video_provider, video_ref = v_ref,
           pass_percent = p_pass_percent, published = p_published
     where id = v_id;
    delete from public.lesson_questions where level_id = v_id;
  end if;

  for q in select * from jsonb_array_elements(coalesce(p_questions, '[]'::jsonb)) loop
    v_n := v_n + 1;
    select array_agg(upper(o ->> 'key')) into v_keys from jsonb_array_elements(q -> 'options') o;
    if v_keys is null or array_length(v_keys, 1) not between 2 and 4 then
      raise exception 'Question % needs 2 to 4 answers', v_n;
    end if;
    if not (upper(q ->> 'correct_key') = any (v_keys)) then
      raise exception 'Question % has no right answer chosen', v_n;
    end if;
    insert into public.lesson_questions (level_id, position, prompt, options, correct_key, explanation)
    values (v_id, v_n, trim(q ->> 'prompt'), q -> 'options', upper(q ->> 'correct_key'),
            nullif(trim(coalesce(q ->> 'explanation', '')), ''));
  end loop;

  -- Tell the class the first time a level opens.
  if p_published and v_notified is null then
    update public.lesson_levels set notified_at = now() where id = v_id;
    begin
      insert into public.notifications (title, message, type, audience, recipient_id)
      select 'New lesson: ' || trim(p_title),
             'A new ' || v_subject || ' level is ready. Watch the video, answer the questions and earn your stars!',
             'info', 'direct', s.id
      from public.profiles s
      where s.role = 'student' and s.grade = v_class
        and coalesce(s.status, 'Active') = 'Active' and s.graduated_at is null;
    exception when others then null;
    end;
  end if;
  return v_id;
end;
$$;

create or replace function public.lesson_level_set_published(p_level uuid, p_published boolean)
returns void
language plpgsql security definer set search_path = public as $$
declare v_class text; v_subject text; v_ref text; v_qs int;
begin
  select p.class_name, p.subject, l.video_ref into v_class, v_subject, v_ref
    from public.lesson_levels l join public.lesson_paths p on p.id = l.path_id where l.id = p_level;
  if not found then raise exception 'Lesson not found'; end if;
  if not public.lesson_can_manage(v_class, v_subject) then raise exception 'Not allowed'; end if;
  select count(*) into v_qs from public.lesson_questions where level_id = p_level;
  if p_published and (v_qs < 1 or v_ref = '') then
    raise exception 'A lesson needs a video and at least one question before pupils can see it';
  end if;
  update public.lesson_levels set published = p_published where id = p_level;
end;
$$;

create or replace function public.lesson_level_delete(p_level uuid)
returns void
language plpgsql security definer set search_path = public as $$
declare v_class text; v_subject text;
begin
  select p.class_name, p.subject into v_class, v_subject
    from public.lesson_levels l join public.lesson_paths p on p.id = l.path_id where l.id = p_level;
  if not found then return; end if;
  if not public.lesson_can_manage(v_class, v_subject) then raise exception 'Not allowed'; end if;
  delete from public.lesson_levels where id = p_level;
end;
$$;

-- Move a level up (-1) or down (+1) by swapping with its neighbour.
create or replace function public.lesson_level_move(p_level uuid, p_dir int)
returns void
language plpgsql security definer set search_path = public as $$
declare
  v_path uuid; v_class text; v_subject text;
  v_ids uuid[];
  v_i int;
  v_j int;
begin
  select l.path_id, p.class_name, p.subject into v_path, v_class, v_subject
    from public.lesson_levels l join public.lesson_paths p on p.id = l.path_id where l.id = p_level;
  if not found then return; end if;
  if not public.lesson_can_manage(v_class, v_subject) then raise exception 'Not allowed'; end if;

  select array_agg(id order by position, created_at) into v_ids from public.lesson_levels where path_id = v_path;
  v_i := array_position(v_ids, p_level);
  v_j := v_i + case when p_dir < 0 then -1 else 1 end;
  if v_j < 1 or v_j > array_length(v_ids, 1) then return; end if;
  v_ids[v_i] := v_ids[v_j];
  v_ids[v_j] := p_level;
  for v_i in 1 .. array_length(v_ids, 1) loop
    update public.lesson_levels set position = v_i where id = v_ids[v_i];
  end loop;
end;
$$;

-- Who has passed what, for one path.
create or replace function public.lesson_class_progress(p_path uuid)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_class text; v_subject text;
  v_levels jsonb;
  v_pupils jsonb;
begin
  select class_name, subject into v_class, v_subject from public.lesson_paths where id = p_path;
  if not found then raise exception 'Path not found'; end if;
  if not public.lesson_can_manage(v_class, v_subject) then raise exception 'Not allowed'; end if;

  select coalesce(jsonb_agg(jsonb_build_object('id', l.id, 'title', l.title, 'position', l.position) order by l.position, l.created_at), '[]'::jsonb)
    into v_levels from public.lesson_levels l where l.path_id = p_path and l.published;

  select coalesce(jsonb_agg(jsonb_build_object(
           'id', s.id, 'name', s.name,
           'cells', (
             select coalesce(jsonb_agg(jsonb_build_object(
                      'level_id', l.id,
                      'passed', coalesce(pr.passed, false),
                      'best_score', coalesce(pr.best_score, 0),
                      'best_total', coalesce(pr.best_total, 0),
                      'attempts', coalesce(pr.attempts, 0)
                    ) order by l.position, l.created_at), '[]'::jsonb)
               from public.lesson_levels l
               left join public.lesson_progress pr on pr.level_id = l.id and pr.student_id = s.id
              where l.path_id = p_path and l.published
           )
         ) order by s.name), '[]'::jsonb)
    into v_pupils
    from public.profiles s
   where s.role = 'student' and s.grade = v_class
     and coalesce(s.status, 'Active') = 'Active' and s.graduated_at is null;

  return jsonb_build_object('levels', v_levels, 'pupils', v_pupils);
end;
$$;

-- ------------------------------------------------------------
-- permissions: signed-in users only (each function checks the role itself)
-- ------------------------------------------------------------
do $$
declare f record;
begin
  for f in
    select p.oid::regprocedure as sig
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public' and p.proname like 'lesson\_%'
  loop
    execute format('revoke execute on function %s from anon, public', f.sig);
    execute format('grant execute on function %s to authenticated', f.sig);
  end loop;
end $$;
