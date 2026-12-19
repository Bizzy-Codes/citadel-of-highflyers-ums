// Drafts multiple-choice questions from a teacher's lesson video, so a
// teacher does not have to write them from scratch. Teachers and admins
// only (the caller's login is checked).
//
// Two ways in:
//   - youtubeId: Gemini watches the video itself. The video must be PUBLIC
//     on YouTube (Gemini cannot open unlisted or private videos).
//   - audio: the teacher's browser sends just the sound of the lesson
//     (a small WAV), which works for any video wherever it is stored.
//
// Uses the same GEMINI_API_KEY secret as citadel-ai. The teacher always
// reviews and edits the questions before any pupil sees them.
//
// Deploy WITH jwt verification (the default).
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const SERVICE_ROLE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const GEMINI_API_KEY = Deno.env.get('GEMINI_API_KEY') ?? '';
const MODELS = [Deno.env.get('GEMINI_MODEL'), 'gemini-3.6-flash', 'gemini-flash-latest', 'gemini-flash-lite-latest']
  .filter((m): m is string => !!m);

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });

const MAX_AUDIO_BASE64 = 16_000_000;   // about 12 MB of sound = roughly 6 minutes
const YOUTUBE_ID = /^[A-Za-z0-9_-]{11}$/;
const AUDIO_MIME = /^audio\/(wav|x-wav|wave|mpeg|mp3|mp4|aac|ogg|webm|flac)$/;

function levelOf(className: string): string {
  const c = className.toLowerCase();
  if (/grade\s*[345]/.test(c)) return 'Nigerian primary pupils aged 8 to 11 (Grades 3 to 5). Use clear, simple sentences.';
  if (/grade\s*[12]/.test(c)) return 'Nigerian primary pupils aged 6 to 8 (Grades 1 and 2). Use very short, simple sentences and common words.';
  return 'Nigerian nursery pupils aged 2 to 5. Use the simplest words, one idea per question, and very short answers.';
}

const SCHEMA = {
  type: 'OBJECT',
  properties: {
    summary: { type: 'STRING' },
    questions: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: {
          prompt: { type: 'STRING' },
          options: {
            type: 'ARRAY',
            items: { type: 'OBJECT', properties: { key: { type: 'STRING' }, text: { type: 'STRING' } }, required: ['key', 'text'] },
          },
          correctKey: { type: 'STRING' },
          explanation: { type: 'STRING' },
        },
        required: ['prompt', 'options', 'correctKey'],
      },
    },
  },
  required: ['questions'],
};

function instructions(level: string, subject: string, title: string, count: number): string {
  return `You help a Nigerian primary school teacher. You are given a short teaching video (or just its sound) from a lesson called "${title}"${subject ? ` in ${subject}` : ''}. Write ${count} multiple-choice questions that check whether a child understood THIS lesson.

The children are ${level}

Rules:
- Only ask about things the teacher actually said or showed in the video. Never use outside facts and never invent anything.
- Cover different parts of the lesson, from the easiest idea to the harder one. Do not ask two questions about the same fact.
- Each question has exactly 3 answers (A, B, C) for children aged under 8, otherwise 4 answers (A, B, C, D). Only ONE answer is right. The wrong answers must be believable but clearly wrong to a child who watched. Do not use "all of the above" or "none of the above".
- Spread the right answer across different letters.
- "correctKey" is the letter of the right answer.
- "explanation" is one short, kind sentence that tells the child why the answer is right, in the same simple words as the lesson.
- "summary" is one sentence saying what the lesson was about.
- Write in plain text. Mathematics: 1/2, 2^3, x for multiplication. No emojis.
- If the video has no usable teaching in it (silent, unclear, or not a lesson), return an empty list of questions and say why in "summary".`;
}

type GeminiResult = { ok: true; text: string } | { ok: false; status: number; detail: string };

async function askGemini(system: string, parts: Record<string, unknown>[]): Promise<GeminiResult> {
  let last: GeminiResult = { ok: false, status: 429, detail: '' };
  for (const model of MODELS) {
    const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': GEMINI_API_KEY },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: system }] },
        contents: [{ role: 'user', parts }],
        generationConfig: { responseMimeType: 'application/json', responseSchema: SCHEMA, temperature: 0.3 },
      }),
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok) {
      const text = (data?.candidates?.[0]?.content?.parts ?? []).map((p: { text?: string }) => p.text ?? '').join('');
      return { ok: true, text };
    }
    const detail = JSON.stringify(data).slice(0, 400);
    last = { ok: false, status: res.status, detail };
    if (res.status === 404 || res.status === 429 || res.status >= 500) {
      console.error('gemini unavailable, trying next model', model, res.status, detail);
      continue;
    }
    console.error('gemini error', model, res.status, detail);
    return last;
  }
  return last;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: corsHeaders });
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);

  const authHeader = req.headers.get('Authorization');
  if (!authHeader) return json({ error: 'Missing authorization' }, 401);
  const callerClient = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, { global: { headers: { Authorization: authHeader } } });
  const { data: { user }, error: userError } = await callerClient.auth.getUser();
  if (userError || !user) return json({ error: 'Invalid session' }, 401);
  const db = createClient(SUPABASE_URL, SERVICE_ROLE_KEY);
  const { data: caller } = await db.from('profiles').select('role').eq('id', user.id).maybeSingle();
  if (caller?.role !== 'teacher' && caller?.role !== 'admin') return json({ error: 'Teachers only' }, 403);

  if (!GEMINI_API_KEY) return json({ error: 'The question helper is not set up yet.' }, 503);

  let body: { youtubeId?: string; audio?: { mimeType?: string; data?: string }; title?: string; subject?: string; className?: string; count?: number };
  try { body = await req.json(); } catch { return json({ error: 'Bad request' }, 400); }

  const count = Math.min(Math.max(Math.round(Number(body.count) || 5), 3), 8);
  const system = instructions(
    levelOf(String(body.className ?? '')),
    String(body.subject ?? '').slice(0, 80),
    String(body.title ?? 'a lesson').slice(0, 120),
    count,
  );

  let parts: Record<string, unknown>[];
  if (body.youtubeId) {
    if (!YOUTUBE_ID.test(body.youtubeId)) return json({ error: 'That does not look like a YouTube video link.' }, 400);
    parts = [
      { fileData: { fileUri: `https://www.youtube.com/watch?v=${body.youtubeId}` } },
      { text: `Write the ${count} questions for this lesson video.` },
    ];
  } else if (body.audio?.data && body.audio.mimeType) {
    if (!AUDIO_MIME.test(body.audio.mimeType)) return json({ error: 'That sound file type is not supported.' }, 400);
    if (body.audio.data.length > MAX_AUDIO_BASE64) return json({ error: 'That lesson is too long for the question helper. Please use a video under 6 minutes.' }, 413);
    parts = [
      { inlineData: { mimeType: body.audio.mimeType, data: body.audio.data } },
      { text: `This is the sound of the lesson video. Write the ${count} questions for it.` },
    ];
  } else {
    return json({ error: 'Nothing to read.' }, 400);
  }

  const result = await askGemini(system, parts);
  if (!result.ok) {
    if (body.youtubeId && result.status === 400) {
      return json({
        error: 'The helper could not open that video. On YouTube it must be set to Public (not Unlisted or Private). You can also choose the video file from your phone instead.',
        code: 'video_not_public',
      }, 422);
    }
    return json({ error: result.status === 429 ? 'The question helper is busy. Please try again in a minute.' : 'The question helper could not read that lesson. Please try again.' }, 503);
  }

  try {
    const parsed = JSON.parse(result.text) as {
      summary?: string;
      questions?: { prompt?: string; options?: { key?: string; text?: string }[]; correctKey?: string; explanation?: string }[];
    };
    const questions = (parsed.questions ?? [])
      .map((q) => {
        const options = (q.options ?? [])
          .map((o, i) => ({ key: String.fromCharCode(65 + i), text: (o.text ?? '').toString().trim() }))
          .filter((o) => o.text)
          .slice(0, 4);
        // the model gave us a letter; find which of the kept options it meant
        const asked = (q.correctKey ?? '').toString().trim().toUpperCase();
        const idx = (q.options ?? []).findIndex((o, i) => (o.key || String.fromCharCode(65 + i)).toString().trim().toUpperCase() === asked);
        const correctText = idx >= 0 ? (q.options?.[idx]?.text ?? '').toString().trim() : '';
        const correct = options.find((o) => o.text === correctText)?.key ?? '';
        return {
          prompt: (q.prompt ?? '').toString().trim(),
          options,
          correct_key: correct,
          explanation: (q.explanation ?? '').toString().trim(),
        };
      })
      .filter((q) => q.prompt && q.options.length >= 2 && q.correct_key)
      .slice(0, count);
    if (questions.length === 0) {
      return json({ error: parsed.summary || 'No questions could be made from that video. Is the sound clear?', questions: [] }, 422);
    }
    return json({ questions, summary: parsed.summary ?? '' });
  } catch {
    return json({ error: 'The question helper gave an unreadable answer. Please try again.' }, 502);
  }
});
