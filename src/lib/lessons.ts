import { supabase } from './supabaseClient';

// Lesson Paths: a class's subject is a path of levels. Each level is a short
// teaching video plus a few questions; passing opens the next level.
// Everything goes through database functions (patch_46), so the answer key
// never reaches a pupil's phone.

export interface QuizOption { key: string; text: string }

// ---- pupil side ---------------------------------------------------------
export interface MapLevel {
  id: string;
  position: number;
  title: string;
  status: 'locked' | 'open' | 'done';
  best_score: number;
  best_total: number;
  attempts: number;
  stars: number;
}
export interface MapPath {
  id: string;
  subject: string;
  title: string;
  description: string | null;
  done: number;
  total: number;
  levels: MapLevel[];
}

export interface PlayQuestion { id: string; prompt: string; options: QuizOption[] }
export interface PlayLevel {
  id: string;
  title: string;
  subject: string;
  path_title: string;
  position: number;
  video_provider: 'youtube' | 'storage';
  video_ref: string;
  pass_percent: number;
  questions: PlayQuestion[];
  next_level_id: string | null;
  is_preview: boolean;
  passed: boolean;
  best_score: number;
  best_total: number;
}

export interface SubmitResult {
  score: number;
  total: number;
  percent: number;
  passed: boolean;
  first_pass: boolean;
  stars: number;
  best_stars: number;
  next_level_id: string | null;
  results: { question_id: string; correct: boolean; chosen: string; correct_key?: string; explanation?: string | null }[];
}

// ---- teacher side -------------------------------------------------------
export interface EditQuestion {
  prompt: string;
  options: QuizOption[];
  correct_key: string;
  explanation: string;
}
export interface TeacherLevel {
  id: string;
  position: number;
  title: string;
  published: boolean;
  video_ref: string;
  pass_percent: number;
  questions: number;
  passed_count: number;
}
export interface TeacherPath {
  id: string;
  subject: string;
  title: string;
  description: string | null;
  levels: TeacherLevel[];
}
export interface EditLevel {
  id: string;
  path_id: string;
  path_title: string;
  subject: string;
  class_name: string;
  title: string;
  video_provider: 'youtube' | 'storage';
  video_ref: string;
  pass_percent: number;
  published: boolean;
  questions: EditQuestion[];
}
export interface ClassProgress {
  levels: { id: string; title: string; position: number }[];
  pupils: { id: string; name: string; cells: { level_id: string; passed: boolean; best_score: number; best_total: number; attempts: number }[] }[];
}

// A database error becomes something a teacher can read.
function friendly(message: string): string {
  if (/Not allowed/i.test(message)) return "You can't change that one.";
  return message.replace(/^.*?exception:\s*/i, '');
}

async function rpc<T>(fn: string, args: Record<string, unknown>): Promise<{ data?: T; error?: string }> {
  const { data, error } = await supabase.rpc(fn, args);
  if (error) return { error: friendly(error.message) };
  return { data: data as T };
}

export const getMap = (className: string) => rpc<MapPath[]>('lesson_map', { p_class: className });
export const getLevel = (levelId: string) => rpc<PlayLevel>('lesson_level_get', { p_level: levelId });
export const submitLevel = (levelId: string, answers: Record<string, string>) =>
  rpc<SubmitResult>('lesson_level_submit', { p_level: levelId, p_answers: answers });

export const listPaths = (className: string) => rpc<{ paths: TeacherPath[]; pupils: number }>('lesson_paths_list', { p_class: className });
export const getLevelForEdit = (levelId: string) => rpc<EditLevel>('lesson_level_get_edit', { p_level: levelId });
export const getClassProgress = (pathId: string) => rpc<ClassProgress>('lesson_class_progress', { p_path: pathId });

export async function savePath(input: { id?: string | null; className: string; subject: string; title: string; description?: string }) {
  return rpc<string>('lesson_path_save', {
    p_id: input.id ?? null, p_class: input.className, p_subject: input.subject, p_title: input.title, p_description: input.description ?? null,
  });
}
export async function deletePath(id: string): Promise<string | null> {
  return (await rpc<null>('lesson_path_delete', { p_id: id })).error ?? null;
}
export async function saveLevel(input: {
  id?: string | null; pathId: string; title: string; videoRef: string; passPercent: number; published: boolean; questions: EditQuestion[];
}) {
  return rpc<string>('lesson_level_save', {
    p_id: input.id ?? null, p_path: input.pathId, p_title: input.title, p_video_provider: 'youtube', p_video_ref: input.videoRef,
    p_pass_percent: input.passPercent, p_published: input.published, p_questions: input.questions,
  });
}
export async function setPublished(levelId: string, published: boolean): Promise<string | null> {
  return (await rpc<null>('lesson_level_set_published', { p_level: levelId, p_published: published })).error ?? null;
}
export async function deleteLevel(levelId: string): Promise<string | null> {
  return (await rpc<null>('lesson_level_delete', { p_level: levelId })).error ?? null;
}
export async function moveLevel(levelId: string, dir: -1 | 1): Promise<string | null> {
  return (await rpc<null>('lesson_level_move', { p_level: levelId, p_dir: dir })).error ?? null;
}

// ---- YouTube links ------------------------------------------------------
// Accepts a full link (watch, share, shorts, embed) or the bare 11-character id.
export function parseYouTubeId(input: string): string | null {
  const text = input.trim();
  if (/^[A-Za-z0-9_-]{11}$/.test(text)) return text;
  try {
    const url = new URL(text.startsWith('http') ? text : `https://${text}`);
    const host = url.hostname.replace(/^www\.|^m\./, '');
    if (host === 'youtu.be') return url.pathname.slice(1).slice(0, 11) || null;
    if (host.endsWith('youtube.com') || host.endsWith('youtube-nocookie.com')) {
      const v = url.searchParams.get('v');
      if (v && /^[A-Za-z0-9_-]{11}$/.test(v)) return v;
      const m = url.pathname.match(/\/(?:embed|shorts|live|v)\/([A-Za-z0-9_-]{11})/);
      if (m) return m[1];
    }
  } catch { /* not a link */ }
  return null;
}

// ---- AI questions -------------------------------------------------------
const MAX_VIDEO_BYTES = 300 * 1024 * 1024;
const MAX_SECONDS = 6 * 60;

const toBase64 = (bytes: Uint8Array): string => {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  return btoa(binary);
};

// Takes just the sound out of a video file on the teacher's own phone or
// laptop (small mono WAV), so the video itself never has to be uploaded.
export async function extractLessonAudio(file: File): Promise<{ mimeType: string; data: string; seconds: number } | { error: string }> {
  if (file.size > MAX_VIDEO_BYTES) return { error: 'That video file is very large. Please pick one under 300 MB.' };
  const AC = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  const OAC = window.OfflineAudioContext || (window as unknown as { webkitOfflineAudioContext?: typeof OfflineAudioContext }).webkitOfflineAudioContext;
  if (!AC || !OAC) return { error: "This browser can't read the sound from a video. Use Chrome, or paste a public YouTube link." };

  let decoded: AudioBuffer;
  const ctx = new AC();
  try {
    decoded = await ctx.decodeAudioData(await file.arrayBuffer());
  } catch {
    return { error: "Couldn't read the sound in that file. Try a different video, or paste a public YouTube link." };
  } finally {
    ctx.close().catch(() => undefined);
  }
  if (decoded.duration > MAX_SECONDS) return { error: 'That lesson is longer than 6 minutes. Short lessons work best for children - please use a shorter video.' };
  if (decoded.duration < 5) return { error: 'That video is too short to make questions from.' };

  const rate = 16000;
  const off = new OAC(1, Math.ceil(decoded.duration * rate), rate);
  const src = off.createBufferSource();
  src.buffer = decoded;
  src.connect(off.destination);
  src.start();
  const mono = (await off.startRendering()).getChannelData(0);

  const wav = new Uint8Array(44 + mono.length * 2);
  const view = new DataView(wav.buffer);
  const text = (o: number, s: string) => { for (let i = 0; i < s.length; i++) view.setUint8(o + i, s.charCodeAt(i)); };
  text(0, 'RIFF'); view.setUint32(4, 36 + mono.length * 2, true); text(8, 'WAVE'); text(12, 'fmt ');
  view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 1, true);
  view.setUint32(24, rate, true); view.setUint32(28, rate * 2, true); view.setUint16(32, 2, true); view.setUint16(34, 16, true);
  text(36, 'data'); view.setUint32(40, mono.length * 2, true);
  for (let i = 0; i < mono.length; i++) {
    const s = Math.max(-1, Math.min(1, mono[i]));
    view.setInt16(44 + i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true);
  }
  return { mimeType: 'audio/wav', data: toBase64(wav), seconds: Math.round(decoded.duration) };
}

export interface QuizDraft { questions: EditQuestion[]; summary: string }

export async function draftQuestions(input: {
  youtubeId?: string; audio?: { mimeType: string; data: string };
  title: string; subject: string; className: string; count?: number;
}): Promise<{ data?: QuizDraft; error?: string }> {
  const { data, error } = await supabase.functions.invoke('lesson-quiz', { body: input });
  if (error) {
    let message = 'Could not make the questions. Please try again.';
    try {
      const ctx = (error as { context?: Response }).context;
      const parsed = ctx ? await ctx.json() : null;
      if (parsed?.error) message = parsed.error as string;
    } catch { /* keep the generic message */ }
    return { error: message };
  }
  if (data?.error) return { error: data.error as string };
  return { data: { questions: (data?.questions ?? []) as EditQuestion[], summary: (data?.summary ?? '') as string } };
}

export const STAR_WORDS = ['Keep going!', 'Good try!', 'Well done!', 'Superstar!'];
