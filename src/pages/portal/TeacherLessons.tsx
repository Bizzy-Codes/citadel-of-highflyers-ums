import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Plus, Loader2, ChevronUp, ChevronDown, Pencil, Trash2, Eye, Users, ArrowLeft } from 'lucide-react';
import PortalLayout from '../../components/layout/PortalLayout';
import LevelEditor from '../../components/lessons/LevelEditor';
import { useAuth } from '../../context/AuthContext';
import { CLASSES } from '../../lib/accounts';
import {
  type TeacherPath, type ClassProgress,
  listPaths, savePath, deletePath, deleteLevel, moveLevel, setPublished, getClassProgress,
} from '../../lib/lessons';
import '../../components/lessons/Lessons.css';

type View =
  | { kind: 'list' }
  | { kind: 'level'; pathId: string; subject: string; levelId: string | null }
  | { kind: 'progress'; pathId: string };

const TeacherLessons = () => {
  const { currentUser, classChatNames, subjectsByClass, teachingClasses } = useAuth();
  const isAdmin = currentUser?.role === 'admin';
  const [adminClass, setAdminClass] = useState<string>(CLASSES[CLASSES.length - 1]);
  const className = isAdmin ? adminClass : (classChatNames[0] ?? '');

  const [paths, setPaths] = useState<TeacherPath[]>([]);
  const [pupils, setPupils] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [loadedFor, setLoadedFor] = useState<string | null>(null);
  const [view, setView] = useState<View>({ kind: 'list' });
  const [busy, setBusy] = useState(false);
  const loading = loadedFor !== className;

  // new path form
  const [adding, setAdding] = useState(false);
  const [newSubject, setNewSubject] = useState('');
  const [newTitle, setNewTitle] = useState('');
  const [progress, setProgress] = useState<ClassProgress | null>(null);

  // a subject teacher can only build for the subjects they were given
  const subjects = useMemo(() => {
    const all = subjectsByClass[className] ?? [];
    if (currentUser?.teacherKind !== 'sub') return all;
    const mine = new Set((teachingClasses.find((c) => c.className === className)?.subjects ?? []).map((s) => s.trim().toLowerCase()));
    return all.filter((s) => mine.has(s.trim().toLowerCase()));
  }, [subjectsByClass, className, currentUser?.teacherKind, teachingClasses]);

  const load = useCallback(async () => {
    if (!className) return;
    const res = await listPaths(className);
    if (res.error) setError(res.error); else { setError(null); setPaths(res.data?.paths ?? []); setPupils(res.data?.pupils ?? 0); }
    setLoadedFor(className);
  }, [className]);

  useEffect(() => {
    const t = setTimeout(() => load(), 0);
    return () => clearTimeout(t);
  }, [load]);

  const act = async (fn: () => Promise<string | null>) => {
    setBusy(true);
    const err = await fn();
    setBusy(false);
    if (err) setError(err); else { setError(null); await load(); }
  };

  const createPath = async () => {
    if (!newSubject || !newTitle.trim()) { setError('Pick the subject and give the path a name.'); return; }
    setBusy(true);
    const res = await savePath({ className, subject: newSubject, title: newTitle.trim() });
    setBusy(false);
    if (res.error) { setError(res.error); return; }
    setAdding(false); setNewTitle(''); setNewSubject(''); setError(null);
    await load();
  };

  const openProgress = async (pathId: string) => {
    setView({ kind: 'progress', pathId });
    setProgress(null);
    const res = await getClassProgress(pathId);
    if (res.error) setError(res.error); else setProgress(res.data ?? null);
  };

  const editing = view.kind === 'level' ? view : null;

  return (
    <PortalLayout title="Lesson Builder">
      <div className="ls-page animate-fade-in">
        <div className="ls-hero">
          <h1>Lesson Builder</h1>
          <p>Build levels from your teaching videos. Pupils watch, answer the questions, and unlock the next level.</p>
        </div>

        {isAdmin && (
          <label className="ls-pick">Class
            <select value={adminClass} onChange={(e) => { setAdminClass(e.target.value); setView({ kind: 'list' }); }}>
              {CLASSES.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
          </label>
        )}

        {error && <p className="ls-error">{error}</p>}

        {!className ? (
          <div className="ls-empty"><h3>No class yet</h3><p>You have not been given a class yet. Ask the office.</p></div>
        ) : loading ? (
          <p className="ls-muted" style={{ textAlign: 'center' }}><Loader2 size={18} className="ls-spin" /> Loading…</p>
        ) : editing ? (
          <LevelEditor
            key={editing.levelId ?? 'new'}
            pathId={editing.pathId}
            className={className}
            subject={editing.subject}
            levelId={editing.levelId}
            onClose={() => setView({ kind: 'list' })}
            onSaved={() => { setView({ kind: 'list' }); load(); }}
          />
        ) : view.kind === 'progress' ? (
          <div className="ls-card">
            <button type="button" className="ls-back" onClick={() => setView({ kind: 'list' })}><ArrowLeft size={16} /> Back</button>
            <h2 style={{ margin: '4px 0 12px' }}>Who has finished what</h2>
            {!progress ? <p className="ls-muted"><Loader2 size={16} className="ls-spin" /> Loading…</p>
              : progress.levels.length === 0 ? <p className="ls-muted">No levels are open to pupils yet.</p>
              : (
                <div className="ls-table-wrap">
                  <table className="ls-table">
                    <thead><tr><th>Pupil</th>{progress.levels.map((l, i) => <th key={l.id} title={l.title}>L{i + 1}</th>)}</tr></thead>
                    <tbody>
                      {progress.pupils.map((p) => (
                        <tr key={p.id}>
                          <td>{p.name}</td>
                          {p.cells.map((c) => (
                            <td key={c.level_id} className={c.passed ? 'ls-cell-ok' : c.attempts > 0 ? 'ls-cell-try' : 'ls-cell-none'}>
                              {c.passed ? `${c.best_score}/${c.best_total}` : c.attempts > 0 ? `${c.best_score}/${c.best_total}…` : '-'}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  <p className="ls-muted">Green = passed. Orange = tried but not passed yet. A dash = not started.</p>
                </div>
              )}
          </div>
        ) : (
          <>
            {paths.length === 0 && !adding && (
              <div className="ls-empty">
                <h3>No lesson paths yet</h3>
                <p>A path is one subject's series of levels, for example "Basic Science: Plants".</p>
              </div>
            )}

            {paths.map((p) => (
              <section key={p.id} className="ls-path">
                <div className="ls-path-head">
                  <h2>{p.title}</h2>
                  <span className="ls-chip">{p.subject}</span>
                </div>
                <div style={{ marginTop: 10 }}>
                  {p.levels.map((l, i) => (
                    <div key={l.id} className="ls-lvl-row">
                      <span className="ls-lvl-num">{i + 1}</span>
                      <div className="ls-lvl-main">
                        <b>{l.title}</b>
                        <span className="ls-muted">{l.questions} question{l.questions === 1 ? '' : 's'} · {l.passed_count} of {pupils} passed</span>
                      </div>
                      <span className={`ls-pill ${l.published ? 'live' : 'draft'}`}>{l.published ? 'Open to pupils' : 'Draft'}</span>
                      <button type="button" className="ls-icon-btn" aria-label="Move up" disabled={busy || i === 0} onClick={() => act(() => moveLevel(l.id, -1))}><ChevronUp size={15} /></button>
                      <button type="button" className="ls-icon-btn" aria-label="Move down" disabled={busy || i === p.levels.length - 1} onClick={() => act(() => moveLevel(l.id, 1))}><ChevronDown size={15} /></button>
                      <Link to={`/portal/lessons/${l.id}`} className="ls-icon-btn" aria-label="Preview"><Eye size={15} /></Link>
                      <button type="button" className="ls-icon-btn" aria-label="Edit" onClick={() => setView({ kind: 'level', pathId: p.id, subject: p.subject, levelId: l.id })}><Pencil size={15} /></button>
                      <button type="button" className="ls-btn small ghost" disabled={busy} onClick={() => act(() => setPublished(l.id, !l.published))}>{l.published ? 'Hide' : 'Open'}</button>
                      <button type="button" className="ls-icon-btn" aria-label="Delete level" disabled={busy} onClick={() => { if (window.confirm(`Delete "${l.title}"? Pupils' scores for it will be lost.`)) act(() => deleteLevel(l.id)); }}><Trash2 size={15} /></button>
                    </div>
                  ))}
                </div>
                <div className="ls-row" style={{ marginTop: 12 }}>
                  <button type="button" className="ls-btn small" onClick={() => setView({ kind: 'level', pathId: p.id, subject: p.subject, levelId: null })}><Plus size={15} /> Add a level</button>
                  <button type="button" className="ls-btn small ghost" onClick={() => openProgress(p.id)}><Users size={15} /> Who has finished</button>
                  <button type="button" className="ls-link" onClick={() => { if (window.confirm(`Delete the whole path "${p.title}" and all its levels?`)) act(() => deletePath(p.id)); }}>Delete path</button>
                </div>
              </section>
            ))}

            {adding ? (
              <div className="ls-card" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                <h2 style={{ margin: 0, fontSize: 19 }}>New lesson path</h2>
                <div className="ls-grid2">
                  <label className="ls-field">Subject
                    <select value={newSubject} onChange={(e) => setNewSubject(e.target.value)}>
                      <option value="">Choose…</option>
                      {subjects.map((s) => <option key={s} value={s}>{s}</option>)}
                    </select>
                  </label>
                  <label className="ls-field">Name
                    <input value={newTitle} maxLength={120} onChange={(e) => setNewTitle(e.target.value)} placeholder="e.g. All about plants" />
                  </label>
                </div>
                {subjects.length === 0 && <p className="ls-muted">This class has no subjects set up yet, or you have not been given any here.</p>}
                <div className="ls-row">
                  <button type="button" className="ls-btn small" disabled={busy} onClick={createPath}>Create path</button>
                  <button type="button" className="ls-link" onClick={() => setAdding(false)}>Cancel</button>
                </div>
              </div>
            ) : (
              <div><button type="button" className="ls-btn small" onClick={() => setAdding(true)}><Plus size={15} /> New lesson path</button></div>
            )}
          </>
        )}
      </div>
    </PortalLayout>
  );
};

export default TeacherLessons;
