import { useEffect, useMemo, useState } from 'react';
import { GraduationCap } from 'lucide-react';
import { useAuth, type User, type Result, type ReportCardData, type SubjectStats } from '../../context/AuthContext';
import ReportCard from './ReportCard';
import ReportCardActions from './ReportCardActions';

interface TermSheet {
  key: string;
  term: Result['term'];
  session: string;
  grade?: string;
  results: Result[];
  // From a class the pupil has since left.
  archived: boolean;
}

// Every term that has published results, newest first: the live ones plus
// those archived when the pupil was promoted.
function termSheets(student: User): TermSheet[] {
  const sheets = new Map<string, TermSheet>();
  const add = (results: Result[], grade: string | undefined, archived: boolean) => {
    for (const r of results) {
      if (r.published === false) continue;
      const key = `${r.session}|${r.term}|${archived ? grade : 'current'}`;
      const sheet = sheets.get(key) ?? { key, term: r.term, session: r.session, grade, results: [], archived };
      sheet.results.push(r);
      sheets.set(key, sheet);
    }
  };
  add(student.results ?? [], student.grade, false);
  for (const h of student.history ?? []) add(h.results, h.grade, true);
  return [...sheets.values()].sort((a, b) => b.session.localeCompare(a.session) || b.term.localeCompare(a.term));
}

// Admin view of one pupil's report cards, picked by session and term.
const StudentTermResults = ({ student }: { student: User }) => {
  const { getReportCard, getSubjectStats, subjectsByClass } = useAuth();
  const sheets = useMemo(() => termSheets(student), [student]);
  const [selectedKey, setSelectedKey] = useState('');
  const sheet = sheets.find((s) => s.key === selectedKey);

  const [loaded, setLoaded] = useState<{ key: string; card: ReportCardData | null; stats: Record<string, SubjectStats> } | null>(null);

  useEffect(() => {
    if (!sheet) return;
    let cancelled = false;
    (async () => {
      // Class size comes with the subject stats, and only describes the
      // class the pupil is in now.
      const first = sheet.archived ? undefined : sheet.results[0];
      const [card, stats] = await Promise.all([
        getReportCard(student.id, sheet.term, sheet.session),
        first ? getSubjectStats(student.id, first.subject, sheet.term, sheet.session) : null,
      ]);
      if (!cancelled) setLoaded({ key: sheet.key, card, stats: first && stats ? { [first.subject]: stats } : {} });
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [student.id, sheet]);

  const ready = sheet && loaded?.key === sheet.key ? loaded : null;

  return (
    <div className="card glass report-card-wrapper" style={{ padding: '28px', borderRadius: '24px', gridColumn: '1 / -1', minWidth: 0 }}>
      <h3>Term Results</h3>
      <p style={{ fontSize: '13px', color: 'var(--text-muted)', marginBottom: '18px' }}>Choose a session and term to see {student.name}'s report card.</p>

      {sheets.length === 0 ? (
        <div style={{ textAlign: 'center', padding: '30px', color: 'var(--text-muted)' }}>
          <GraduationCap size={32} style={{ opacity: 0.5, marginBottom: '10px' }} />
          <p>No published results yet. A term appears here once the class teacher publishes it.</p>
        </div>
      ) : (
        <select
          aria-label="Session and term"
          value={sheet ? selectedKey : ''}
          onChange={(e) => setSelectedKey(e.target.value)}
          style={{ width: '100%', maxWidth: '460px', padding: '12px', borderRadius: '10px', border: '1px solid var(--glass-border)', background: 'var(--bg-light)' }}
        >
          <option value="">-- Select session and term --</option>
          {sheets.map((s) => (
            <option key={s.key} value={s.key}>{s.session} session, {s.term}{s.grade ? ` (${s.grade})` : ''}</option>
          ))}
        </select>
      )}

      {sheet && !ready && <p style={{ marginTop: '18px', color: 'var(--text-muted)' }}>Loading results...</p>}

      {sheet && ready && (
        <div style={{ marginTop: '20px' }}>
          <ReportCard
            student={{ ...student, grade: sheet.grade }}
            term={sheet.term}
            session={sheet.session}
            results={sheet.results}
            reportCard={ready.card}
            subjectStats={ready.stats}
            totalInClass={Object.values(ready.stats)[0]?.totalInClass ?? 0}
            classSubjects={sheet.archived ? undefined : subjectsByClass[sheet.grade ?? '']}
            archived={sheet.archived}
          />
          <div style={{ marginTop: '20px' }}><ReportCardActions /></div>
        </div>
      )}
    </div>
  );
};

export default StudentTermResults;
