import { useEffect, useRef, useState } from 'react';
import { Loader2, Sparkles, Trash2, Plus, Film, Save } from 'lucide-react';
import {
  type EditLevel, type EditQuestion,
  draftQuestions, extractLessonAudio, getLevelForEdit, parseYouTubeId, saveLevel,
} from '../../lib/lessons';

interface Props {
  pathId: string;
  className: string;
  subject: string;
  levelId: string | null;
  onClose: () => void;
  onSaved: () => void;
}

const emptyQuestion = (): EditQuestion => ({
  prompt: '',
  options: [{ key: 'A', text: '' }, { key: 'B', text: '' }, { key: 'C', text: '' }],
  correct_key: 'A',
  explanation: '',
});

// Edits one level: title, video link, questions (typed or drafted by the AI).
const LevelEditor = ({ pathId, className, subject, levelId, onClose, onSaved }: Props) => {
  const [loadedFor, setLoadedFor] = useState<string | null>(levelId ? null : 'new');
  const [loadError, setLoadError] = useState<string | null>(null);
  const [title, setTitle] = useState('');
  const [link, setLink] = useState('');
  const [pass, setPass] = useState(80);
  const [published, setPublished] = useState(false);
  const [questions, setQuestions] = useState<EditQuestion[]>([]);
  const [busy, setBusy] = useState<'save' | 'ai' | null>(null);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  // open an existing level (the form starts empty for a new one)
  useEffect(() => {
    if (!levelId) return;
    let cancelled = false;
    getLevelForEdit(levelId).then((res) => {
      if (cancelled) return;
      if (res.error || !res.data) { setLoadError(res.error ?? 'Could not open that level.'); return; }
      const d: EditLevel = res.data;
      setTitle(d.title); setLink(d.video_ref ? `https://youtu.be/${d.video_ref}` : ''); setPass(d.pass_percent);
      setPublished(d.published); setQuestions(d.questions);
      setLoadedFor(levelId);
    });
    return () => { cancelled = true; };
  }, [levelId]);

  const videoId = parseYouTubeId(link);
  const patchQ = (i: number, patch: Partial<EditQuestion>) =>
    setQuestions((qs) => qs.map((q, j) => (j === i ? { ...q, ...patch } : q)));
  const patchOpt = (qi: number, oi: number, text: string) =>
    setQuestions((qs) => qs.map((q, j) => (j === qi ? { ...q, options: q.options.map((o, k) => (k === oi ? { ...o, text } : o)) } : q)));
  const addOpt = (qi: number) =>
    setQuestions((qs) => qs.map((q, j) => (j === qi && q.options.length < 4 ? { ...q, options: [...q.options, { key: String.fromCharCode(65 + q.options.length), text: '' }] } : q)));
  const dropOpt = (qi: number, oi: number) =>
    setQuestions((qs) => qs.map((q, j) => {
      if (j !== qi || q.options.length <= 2) return q;
      const options = q.options.filter((_, k) => k !== oi).map((o, k) => ({ ...o, key: String.fromCharCode(65 + k) }));
      const oldKey = q.options[oi].key;
      let correct = q.correct_key;
      if (correct === oldKey) correct = 'A';
      else if (correct.charCodeAt(0) > oldKey.charCodeAt(0)) correct = String.fromCharCode(correct.charCodeAt(0) - 1);
      return { ...q, options, correct_key: correct };
    }));

  const runAi = async (file?: File) => {
    setMessage(null);
    if (!title.trim()) { setMessage({ ok: false, text: 'Give the level a title first.' }); return; }
    setBusy('ai');
    let input: Parameters<typeof draftQuestions>[0] = { title, subject, className, count: 5 };
    if (file) {
      const audio = await extractLessonAudio(file);
      if ('error' in audio) { setBusy(null); setMessage({ ok: false, text: audio.error }); return; }
      input = { ...input, audio: { mimeType: audio.mimeType, data: audio.data } };
    } else if (videoId) {
      input = { ...input, youtubeId: videoId };
    } else {
      setBusy(null); setMessage({ ok: false, text: 'Paste the YouTube link first, or choose the video file from your phone.' }); return;
    }
    const res = await draftQuestions(input);
    setBusy(null);
    if (res.error || !res.data) { setMessage({ ok: false, text: res.error ?? 'Could not make questions.' }); return; }
    setQuestions(res.data.questions);
    setMessage({ ok: true, text: `${res.data.questions.length} questions are ready below. Please read each one and fix anything before you save.` });
  };

  const save = async (publish: boolean) => {
    setMessage(null);
    if (!title.trim()) { setMessage({ ok: false, text: 'Please give the level a title.' }); return; }
    if (link.trim() && !videoId) { setMessage({ ok: false, text: 'That does not look like a YouTube link.' }); return; }
    const cleaned = questions
      .map((q) => ({ ...q, prompt: q.prompt.trim(), options: q.options.map((o) => ({ ...o, text: o.text.trim() })).filter((o) => o.text) }))
      .filter((q) => q.prompt);
    if (cleaned.some((q) => q.options.length < 2)) { setMessage({ ok: false, text: 'Every question needs at least two answers.' }); return; }
    if (cleaned.some((q) => !q.options.some((o) => o.key === q.correct_key))) { setMessage({ ok: false, text: 'Tick the right answer for every question.' }); return; }
    setBusy('save');
    const res = await saveLevel({ id: levelId, pathId, title, videoRef: videoId ?? '', passPercent: pass, published: publish, questions: cleaned });
    setBusy(null);
    if (res.error) { setMessage({ ok: false, text: res.error }); return; }
    setPublished(publish);
    onSaved();
  };

  if (loadError) return <div className="ls-card"><p className="ls-error">{loadError}</p><button type="button" className="ls-btn small ghost" onClick={onClose}>Close</button></div>;
  if (loadedFor === null) return <p className="ls-muted" style={{ textAlign: 'center' }}><Loader2 size={18} className="ls-spin" /> Opening…</p>;

  return (
    <div className="ls-card" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <h2 style={{ margin: 0, fontSize: 20 }}>{levelId ? 'Edit level' : 'New level'} <span className="ls-chip">{subject}</span></h2>

      <label className="ls-field">Level title
        <input value={title} maxLength={120} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Parts of a plant" />
      </label>

      <label className="ls-field">YouTube link of the teaching video
        <input value={link} onChange={(e) => setLink(e.target.value)} placeholder="https://youtu.be/..." inputMode="url" />
        <span className="ls-muted" style={{ fontWeight: 400 }}>
          {link.trim() === '' ? 'Upload the video to the school YouTube channel first, then paste its link here. 2 to 4 minutes works best for children.'
            : videoId ? 'Link looks good.' : 'This does not look like a YouTube link.'}
        </span>
      </label>

      <label className="ls-field" style={{ maxWidth: 260 }}>Pass mark to open the next level (%)
        <input type="number" min={20} max={100} step={5} value={pass} onChange={(e) => setPass(Math.min(100, Math.max(20, Number(e.target.value) || 80)))} />
      </label>

      <div className="ls-card" style={{ background: 'rgba(14,165,233,0.07)', display: 'flex', flexDirection: 'column', gap: 10 }}>
        <b><Sparkles size={15} /> Let the AI write the questions</b>
        <span className="ls-muted">It listens to the lesson and drafts 5 questions at your class's level. You check and fix them before pupils see anything.</span>
        <div className="ls-row">
          <button type="button" className="ls-btn small" disabled={busy !== null} onClick={() => runAi()}>
            {busy === 'ai' ? <Loader2 size={15} className="ls-spin" /> : <Sparkles size={15} />} From the YouTube link
          </button>
          <button type="button" className="ls-btn small ghost" disabled={busy !== null} onClick={() => fileRef.current?.click()}>
            <Film size={15} /> From a video file on this device
          </button>
          <input ref={fileRef} type="file" accept="video/*,audio/*" hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) runAi(f); }} />
        </div>
        <span className="ls-muted">The YouTube link needs the video to be <b>Public</b>. The file option works with any video up to 6 minutes.</span>
      </div>

      <div>
        <div className="ls-row" style={{ justifyContent: 'space-between', marginBottom: 8 }}>
          <b>Questions ({questions.length})</b>
          <button type="button" className="ls-btn small ghost" onClick={() => setQuestions((qs) => [...qs, emptyQuestion()])}><Plus size={15} /> Add a question</button>
        </div>
        {questions.length === 0 && <p className="ls-muted">No questions yet. Use the AI above or add your own.</p>}
        {questions.map((q, qi) => (
          <div key={qi} className="ls-qedit">
            <div className="ls-row" style={{ justifyContent: 'space-between' }}>
              <b>Question {qi + 1}</b>
              <button type="button" className="ls-icon-btn" aria-label="Remove question" onClick={() => setQuestions((qs) => qs.filter((_, j) => j !== qi))}><Trash2 size={15} /></button>
            </div>
            <textarea rows={2} value={q.prompt} maxLength={400} onChange={(e) => patchQ(qi, { prompt: e.target.value })} placeholder="Type the question" className="ls-field" style={{ padding: 10, borderRadius: 10, border: '1px solid var(--glass-border)', background: 'var(--bg-surface)', color: 'var(--text-main)', font: 'inherit' }} />
            {q.options.map((o, oi) => (
              <div key={oi} className="ls-opt-edit">
                <input type="radio" name={`correct-${qi}`} checked={q.correct_key === o.key} onChange={() => patchQ(qi, { correct_key: o.key })} aria-label={`Answer ${o.key} is correct`} />
                <b style={{ width: 18 }}>{o.key}</b>
                <input type="text" value={o.text} maxLength={160} onChange={(e) => patchOpt(qi, oi, e.target.value)} placeholder="Answer" style={{ padding: 9, borderRadius: 10, border: '1px solid var(--glass-border)', background: 'var(--bg-surface)', color: 'var(--text-main)', font: 'inherit' }} />
                {q.options.length > 2 && <button type="button" className="ls-icon-btn" aria-label="Remove answer" onClick={() => dropOpt(qi, oi)}><Trash2 size={13} /></button>}
              </div>
            ))}
            {q.options.length < 4 && <button type="button" className="ls-link" style={{ alignSelf: 'flex-start' }} onClick={() => addOpt(qi)}>+ Add another answer</button>}
            <input value={q.explanation} maxLength={400} onChange={(e) => patchQ(qi, { explanation: e.target.value })} placeholder="Why is it right? (shown to the child after they pass)" style={{ padding: 9, borderRadius: 10, border: '1px solid var(--glass-border)', background: 'var(--bg-surface)', color: 'var(--text-main)', font: 'inherit' }} />
          </div>
        ))}
      </div>

      {message && <p className={message.ok ? 'ls-ok' : 'ls-error'} style={{ margin: 0 }}>{message.text}</p>}

      <div className="ls-row">
        <button type="button" className="ls-btn small" disabled={busy !== null} onClick={() => save(true)}>
          {busy === 'save' ? <Loader2 size={15} className="ls-spin" /> : <Save size={15} />} {published ? 'Save changes' : 'Save and open to pupils'}
        </button>
        {!published && <button type="button" className="ls-btn small ghost" disabled={busy !== null} onClick={() => save(false)}>Save as draft</button>}
        {published && <button type="button" className="ls-btn small ghost" disabled={busy !== null} onClick={() => save(false)}>Hide from pupils</button>}
        <button type="button" className="ls-link" onClick={onClose}>Cancel</button>
      </div>
    </div>
  );
};

export default LevelEditor;
