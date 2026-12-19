import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, Loader2, PlayCircle, Rocket, RotateCcw, ArrowRight, X, Check } from 'lucide-react';
import PortalLayout from '../../components/layout/PortalLayout';
import YouTubePlayer from '../../components/lessons/YouTubePlayer';
import { BigStars } from '../../components/lessons/StarRow';
import { type PlayLevel, type SubmitResult, getLevel, submitLevel, STAR_WORDS } from '../../lib/lessons';
import '../../components/lessons/Lessons.css';

type Phase = 'watch' | 'quiz' | 'result';
const WATCHED_AT = 0.85;       // share of the video that counts as "watched"
const SKIP_AFTER_MS = 90_000;  // if the video will not play, let the child carry on

const LessonPlay = () => {
  const { levelId = '' } = useParams();
  const navigate = useNavigate();
  const [level, setLevel] = useState<PlayLevel | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loadedId, setLoadedId] = useState<string | null>(null);

  const [phase, setPhase] = useState<Phase>('watch');
  const [progress, setProgress] = useState(0);
  const [canSkip, setCanSkip] = useState(false);
  const [videoFailed, setVideoFailed] = useState(false);
  const [step, setStep] = useState(0);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [result, setResult] = useState<SubmitResult | null>(null);
  const [sending, setSending] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const loading = loadedId !== levelId;

  useEffect(() => {
    let cancelled = false;
    getLevel(levelId).then((res) => {
      if (cancelled) return;
      if (res.error) setError(res.error); else { setError(null); setLevel(res.data ?? null); }
      setPhase('watch'); setProgress(0); setCanSkip(false); setVideoFailed(false);
      setStep(0); setAnswers({}); setResult(null);
      setLoadedId(levelId);
    });
    return () => { cancelled = true; };
  }, [levelId]);

  useEffect(() => {
    if (phase !== 'watch') return;
    const t = setTimeout(() => setCanSkip(true), SKIP_AFTER_MS);
    return () => clearTimeout(t);
  }, [phase, loadedId]);

  const watched = progress >= WATCHED_AT || canSkip || videoFailed || (level?.passed ?? false);
  const questions = level?.questions ?? [];
  const q = questions[step];

  const finish = async () => {
    if (!level) return;
    if (level.is_preview) {
      setSubmitError('This is a preview, so answers are not checked here. Pupils will see their result at this point.');
      return;
    }
    setSending(true); setSubmitError(null);
    const res = await submitLevel(level.id, answers);
    setSending(false);
    if (res.error || !res.data) { setSubmitError(res.error ?? 'Could not check your answers. Please try again.'); return; }
    setResult(res.data);
    setPhase('result');
  };

  const retry = () => {
    setAnswers({}); setStep(0); setResult(null); setPhase('watch');
  };

  const back = () => navigate('/portal/lessons');

  return (
    <PortalLayout title="Lesson">
      <div className="ls-page animate-fade-in">
        <button type="button" className="ls-back" onClick={back}><ArrowLeft size={16} /> All lessons</button>

        {loading ? (
          <p className="ls-muted" style={{ textAlign: 'center' }}><Loader2 size={18} className="ls-spin" /> Opening your lesson…</p>
        ) : error || !level ? (
          <div className="ls-empty"><h3>Can't open this lesson</h3><p>{error ?? 'Something went wrong.'}</p></div>
        ) : (
          <>
            <div>
              <div className="ls-crumbs"><span className="ls-chip">{level.subject}</span> {level.path_title} · Level {level.position}</div>
              <h1 className="ls-title">{level.title}</h1>
            </div>
            {level.is_preview && <div className="ls-preview">Teacher preview. Your answers are not saved.</div>}

            {phase === 'watch' && (
              <div className="ls-card">
                {level.video_provider === 'youtube' && (
                  <YouTubePlayer videoId={level.video_ref} onProgress={setProgress} onEnded={() => setProgress(1)} onFailed={() => setVideoFailed(true)} />
                )}
                <div className="ls-go">
                  {!watched && <div className="ls-watch-bar" aria-hidden><i style={{ width: `${Math.min(100, (progress / WATCHED_AT) * 100)}%` }} /></div>}
                  <button type="button" className="ls-btn green" disabled={!watched || questions.length === 0} onClick={() => { setStep(0); setPhase('quiz'); }}>
                    <Rocket size={20} /> {watched ? "I'm ready for the questions!" : 'Watch the video to unlock the questions'}
                  </button>
                  {!watched && <span className="ls-muted" style={{ textAlign: 'center' }}><PlayCircle size={13} /> Keep watching, you are nearly there.</span>}
                  {level.best_total > 0 && <span className="ls-muted" style={{ textAlign: 'center' }}>Your best so far: {level.best_score} out of {level.best_total}</span>}
                </div>
              </div>
            )}

            {phase === 'quiz' && q && (
              <div className="ls-card">
                <div className="ls-qhead">
                  <span className="ls-muted">Question {step + 1} of {questions.length}</span>
                  <span className="ls-qdots" aria-hidden>
                    {questions.map((x, i) => <i key={x.id} className={i === step ? 'on' : answers[x.id] ? 'done' : ''} />)}
                  </span>
                </div>
                <p className="ls-q">{q.prompt}</p>
                <div className="ls-opts">
                  {q.options.map((o) => (
                    <button key={o.key} type="button" className={`ls-opt${answers[q.id] === o.key ? ' picked' : ''}`} onClick={() => setAnswers((a) => ({ ...a, [q.id]: o.key }))}>
                      <b>{o.key}</b> {o.text}
                    </button>
                  ))}
                </div>
                <div className="ls-go">
                  {submitError && <span className="ls-error">{submitError}</span>}
                  {step < questions.length - 1 ? (
                    <button type="button" className="ls-btn" disabled={!answers[q.id]} onClick={() => setStep(step + 1)}>Next <ArrowRight size={18} /></button>
                  ) : (
                    <button type="button" className="ls-btn green" disabled={!answers[q.id] || sending} onClick={finish}>
                      {sending ? <Loader2 size={18} className="ls-spin" /> : <Check size={18} />} Check my answers
                    </button>
                  )}
                  {step > 0 && <button type="button" className="ls-link" onClick={() => setStep(step - 1)}>Back</button>}
                </div>
              </div>
            )}

            {phase === 'result' && result && (
              <div className="ls-card ls-result">
                <BigStars n={result.stars} />
                <h2>{result.passed ? STAR_WORDS[result.stars] : 'Nearly there!'}</h2>
                <p style={{ margin: 0, fontSize: 17 }}>
                  You got <b>{result.score}</b> out of <b>{result.total}</b> right.
                </p>
                <p className="ls-muted" style={{ margin: 0 }}>
                  {result.passed
                    ? (result.next_level_id ? 'The next level is open!' : 'You finished every level here. Well done!')
                    : `You need ${level.pass_percent}% to open the next level. Watch the video again and have another go.`}
                </p>

                <div className="ls-review">
                  {questions.map((qq) => {
                    const r = result.results.find((x) => x.question_id === qq.id);
                    if (!r) return null;
                    const right = qq.options.find((o) => o.key === r.correct_key);
                    return (
                      <div key={qq.id} className={`ls-review-row ${r.correct ? 'ok' : 'bad'}`}>
                        <p>{r.correct ? <Check size={14} color="#16a34a" /> : <X size={14} color="#ef4444" />} {qq.prompt}</p>
                        {result.passed && !r.correct && right && <div className="ls-muted">Right answer: <b>{right.key}. {right.text}</b></div>}
                        {result.passed && r.explanation && <div className="ls-muted">{r.explanation}</div>}
                      </div>
                    );
                  })}
                </div>

                <div className="ls-go" style={{ width: '100%' }}>
                  {result.passed && result.next_level_id ? (
                    <button type="button" className="ls-btn green" onClick={() => navigate(`/portal/lessons/${result.next_level_id}`)}>Next level <ArrowRight size={18} /></button>
                  ) : result.passed ? (
                    <button type="button" className="ls-btn green" onClick={back}>Back to my lessons</button>
                  ) : (
                    <button type="button" className="ls-btn" onClick={retry}><RotateCcw size={18} /> Watch and try again</button>
                  )}
                  {result.passed && <button type="button" className="ls-link" onClick={retry}>Watch it again</button>}
                  {!result.passed && <button type="button" className="ls-link" onClick={back}>Back to my lessons</button>}
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </PortalLayout>
  );
};

export default LessonPlay;
