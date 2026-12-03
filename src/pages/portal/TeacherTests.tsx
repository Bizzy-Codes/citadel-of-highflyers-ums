import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useLocalDraft } from '../../lib/useLocalDraft';
import PortalLayout from '../../components/layout/PortalLayout';
import { useAuth, type NewTestInput } from '../../context/AuthContext';
import { ClipboardList, Plus, Pencil, Radio, Trash2, Send, Lock, RotateCcw, Save } from 'lucide-react';
import './Tests.css';

const emptyInput = { subject: '', title: '', instructions: '' };
const DEFAULT_DURATION = '30';

const TeacherTests = ({ kind = 'test' }: { kind?: 'test' | 'exam' }) => {
  const navigate = useNavigate();
  const { currentUser, tests: allTests, createTest, publishTest, closeTest, deleteTest, subjectsByClass, teachingClasses } = useAuth();
  const isExam = kind === 'exam';
  const Word = isExam ? 'Exam' : 'Test';
  const word = isExam ? 'exam' : 'test';
  const tests = allTests.filter((t) => t.kind === kind);
  // Exam marks go onto the report card by subject, so an exam's subject is
  // picked from the class's subject list (a subject teacher sees only theirs).
  const className = currentUser?.assignedClass ?? '';
  const classSubjects = (() => {
    const all = subjectsByClass[className] ?? [];
    if (currentUser?.teacherKind !== 'sub') return all;
    const mine = new Set((teachingClasses.find((c) => c.className === className)?.subjects ?? []).map((s) => s.trim().toLowerCase()));
    return all.filter((s) => mine.has(s.trim().toLowerCase()));
  })();
  const [isCreating, setIsCreating] = useState(false);
  const [input, setInput] = useState(emptyInput);
  // Kept as raw text, not a number -- a number-typed value bound
  // straight to a number input snaps back to a literal "0" the
  // instant the field is cleared (Number('') is 0), which is exactly
  // the stuck-zero bug this avoids. Converted to a real number only
  // when the test is actually created.
  const [durationText, setDurationText] = useState(DEFAULT_DURATION);
  const [busyId, setBusyId] = useState<string | null>(null);

  // What is typed in "Create Test" is kept on this device as it is typed, so
  // a browser refresh does not wipe it.
  const draftKey = currentUser ? `citadel:draft:${word}:${currentUser.id}` : null;
  const draft = useLocalDraft(draftKey, { input, durationText }, isCreating && !!(input.title || input.subject || input.instructions));
  const [restored, setRestored] = useState(false);
  useEffect(() => {
    if (!draftKey) return;
    const saved = draft.load();
    if (saved && (saved.input.title || saved.input.subject || saved.input.instructions)) {
      setInput(saved.input); setDurationText(saved.durationText); setRestored(true); setIsCreating(true);
    }
    // Runs once when the page opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draftKey]);

  const startCreate = () => {
    const saved = draft.load();
    if (saved && (saved.input.title || saved.input.subject || saved.input.instructions)) {
      setInput(saved.input); setDurationText(saved.durationText); setRestored(true);
    }
    setIsCreating(true);
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    const payload: NewTestInput = { ...input, durationMinutes: Number(durationText) || 0, kind };
    const { error, testId } = await createTest(payload);
    if (error) { alert(`Failed to create ${word}: ` + error); return; }
    draft.clear();
    setRestored(false);
    setIsCreating(false);
    setInput(emptyInput);
    setDurationText(DEFAULT_DURATION);
    if (testId) navigate(`/portal/teacher/tests/${testId}`);
  };

  const handlePublish = async (id: string) => {
    setBusyId(id);
    const { error } = await publishTest(id);
    setBusyId(null);
    if (error) alert('Failed to publish: ' + error);
  };

  const handleClose = async (id: string) => {
    setBusyId(id);
    const { error } = await closeTest(id);
    setBusyId(null);
    if (error) alert('Failed to close: ' + error);
  };

  const handleDelete = async (id: string, title: string) => {
    if (!confirm(`Delete "${title}"? This removes all questions and pupil attempts. This cannot be undone.`)) return;
    setBusyId(id);
    await deleteTest(id);
    setBusyId(null);
  };

  return (
    <PortalLayout title={`Manage ${Word}s`}>
      <div className="animate-fade-in" style={{ display: 'flex', flexDirection: 'column', gap: '24px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '16px' }}>
          <div>
            <h2 style={{ marginBottom: '4px' }}>{Word}s {currentUser?.assignedClass ? `— ${currentUser.assignedClass}` : ''}</h2>
            <p style={{ color: 'var(--text-muted)', fontSize: '14px' }}>
              {isExam
                ? 'Set timed exams the same way as tests. When the exam is done, send the marks to the report card.'
                : 'Create timed tests, publish them, and monitor attempts live.'}
            </p>
          </div>
          <button className="btn btn-primary" onClick={startCreate}><Plus size={18} /> Create {Word}</button>
        </div>

        <div className="card glass" style={{ padding: '0' }}>
          {tests.length === 0 && (
            <div style={{ textAlign: 'center', padding: '60px', color: 'var(--text-muted)' }}>
              <ClipboardList size={40} style={{ opacity: 0.2, marginBottom: '16px' }} />
              <p>No {word}s yet. Create one to get started.</p>
            </div>
          )}
          {tests.map((t) => (
            <div key={t.id} className="test-row">
              <div style={{ flex: 1, minWidth: '200px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                  <strong>{t.title}</strong>
                  <span className={`test-status-badge test-status-${t.status}`}>{t.status}</span>
                </div>
                <p style={{ fontSize: '13px', color: 'var(--text-muted)', marginTop: '4px' }}>
                  {t.subject} &middot; {t.durationMinutes} min &middot; {t.totalPoints} pts
                </p>
              </div>
              <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                <button className="btn btn-outline sm" onClick={() => navigate(`/portal/teacher/tests/${t.id}`)}><Pencil size={16} /> Edit</button>
                <button className="btn btn-outline sm" onClick={() => navigate(`/portal/teacher/tests/${t.id}/monitor`)}><Radio size={16} /> Monitor</button>
                {t.status !== 'published' && t.status !== 'closed' && (
                  <button className="btn btn-primary sm" disabled={busyId === t.id} onClick={() => handlePublish(t.id)}><Send size={16} /> Publish</button>
                )}
                {t.status === 'published' && (
                  <button className="btn btn-outline sm" disabled={busyId === t.id} onClick={() => handleClose(t.id)}><Lock size={16} /> Close</button>
                )}
                {t.status === 'closed' && (
                  <button className="btn btn-primary sm" disabled={busyId === t.id} onClick={() => handlePublish(t.id)} title={`Open this ${word} again, e.g. for a pupil who was ill. Pupils who have not taken it can start it.`}><RotateCcw size={16} /> Republish</button>
                )}
                <button className="icon-btn" title="Delete" disabled={busyId === t.id} onClick={() => handleDelete(t.id, t.title)}><Trash2 size={18} /></button>
              </div>
            </div>
          ))}
        </div>
      </div>

      {isCreating && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.6)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000 }}>
          <div className="glass animate-fade-in" style={{ background: 'var(--bg-surface)', padding: '32px', borderRadius: '24px', width: '90%', maxWidth: '440px' }}>
            <h3 style={{ marginBottom: '24px' }}>Create {Word}</h3>
            {restored && (
              <p style={{ fontSize: '13px', padding: '10px 12px', borderRadius: '10px', background: 'var(--accent)', marginBottom: '14px' }}>
                We kept what you were typing. It is back here.
              </p>
            )}
            <form onSubmit={handleCreate} style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
              <div className="input-group">
                <label>Title</label>
                <input type="text" required value={input.title} onChange={(e) => setInput({ ...input, title: e.target.value })}
                  style={{ width: '100%', padding: '12px', borderRadius: '10px', border: '1px solid var(--glass-border)', background: 'var(--bg-light)' }} />
              </div>
              <div className="input-group">
                <label>Subject</label>
                {isExam && classSubjects.length > 0 ? (
                  <select required value={input.subject} onChange={(e) => setInput({ ...input, subject: e.target.value })}
                    style={{ width: '100%', padding: '12px', borderRadius: '10px', border: '1px solid var(--glass-border)', background: 'var(--bg-light)' }}>
                    <option value="">Choose the subject…</option>
                    {classSubjects.map((s) => <option key={s} value={s}>{s}</option>)}
                  </select>
                ) : (
                  <input type="text" required placeholder="e.g. Mathematics" value={input.subject} onChange={(e) => setInput({ ...input, subject: e.target.value })}
                    style={{ width: '100%', padding: '12px', borderRadius: '10px', border: '1px solid var(--glass-border)', background: 'var(--bg-light)' }} />
                )}
              </div>
              <div className="input-group">
                <label>Instructions (optional)</label>
                <textarea rows={3} value={input.instructions} onChange={(e) => setInput({ ...input, instructions: e.target.value })}
                  style={{ width: '100%', padding: '12px', borderRadius: '10px', border: '1px solid var(--glass-border)', background: 'var(--bg-light)', resize: 'none' }} />
              </div>
              <div className="input-group">
                <label>Duration (minutes)</label>
                <input type="number" min={1} required value={durationText} onChange={(e) => setDurationText(e.target.value)}
                  style={{ width: '100%', padding: '12px', borderRadius: '10px', border: '1px solid var(--glass-border)', background: 'var(--bg-light)' }} />
              </div>
              <div style={{ display: 'flex', gap: '12px', marginTop: '8px' }}>
                <button type="button" className="btn btn-outline" style={{ flex: 1 }} onClick={() => setIsCreating(false)}>Close</button>
                <button type="button" className="btn btn-outline" style={{ flex: 1 }} onClick={draft.save} title="Keep what you have typed on this device"><Save size={16} /> Save draft</button>
                <button type="submit" className="btn btn-primary" style={{ flex: 1 }}>Create &amp; Add Questions</button>
              </div>
            </form>
          </div>
        </div>
      )}
    </PortalLayout>
  );
};

export default TeacherTests;
