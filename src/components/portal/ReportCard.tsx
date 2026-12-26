import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useAuth, type User, type Result, type ReportCardData, type SubjectStats, type RegisteredSignatures } from '../../context/AuthContext';
import { gradeFromScore, commentFromGrade, pointsForRating, GRADING_SYSTEM } from '../../lib/grading';
import { isSignatureImage } from '../../lib/signatureScan';
import logo from '../../assets/logo.jpg';
import { User as UserIcon, Star } from 'lucide-react';
import './ReportCard.css';

interface ReportCardProps {
  student: User;
  term: string;
  session: string;
  results: Result[];
  reportCard: ReportCardData | null;
  subjectStats: Record<string, SubjectStats>;
  totalInClass: number;
  // Every subject the class offers. When given, the subjects table
  // lists all of them -- subjects with no marks yet show blank cells --
  // so the printed sheet matches the class's full subject list.
  classSubjects?: string[];
  // From a class the pupil has since left, so the current class
  // teacher's signature must not be put on it.
  archived?: boolean;
}

const formatDate = (value?: string) => {
  if (!value) return '-';
  const d = new Date(`${value.slice(0, 10)}T00:00:00`);
  return Number.isNaN(d.getTime()) ? value : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
};

const Signature = ({ value, alt }: { value?: string; alt: string }) => (isSignatureImage(value)
  ? <div className="signature"><img src={value} alt={alt} className="signature-image" /></div>
  : <p className="signature">{value || ''}</p>);

const PSYCHOMOTOR_ITEMS: [keyof ReportCardData, string][] = [
  ['commOralRating', 'Communication (Oral)'],
  ['creativityRating', 'Creativity'],
  ['drawingPaintingRating', 'Drawing & Painting'],
  ['musicRating', 'Music'],
  ['sportsRating', 'Sports'],
];

const AFFECTIVE_ITEMS: [keyof ReportCardData, string][] = [
  ['honestyRating', 'Honesty'],
  ['punctualityRating', 'Punctuality and Cleanliness'],
  ['attentivenessRating', 'Attentiveness and Promptness at Work'],
  ['politenessRating', 'Politeness and Considerate'],
  ['obedienceRating', 'Obedience and Does Homework Regularly'],
  ['independenceRating', 'Works Independently'],
  ['socialRating', 'Enjoys Company of Peers and Participates in Social Activities'],
];

const DomainTable = ({ title, items, reportCard }: { title: string; items: [keyof ReportCardData, string][]; reportCard: ReportCardData | null }) => {
  let total = 0;
  const rows = items.map(([key, label]) => {
    const rating = reportCard?.[key] as string | undefined;
    const points = pointsForRating(rating);
    if (points) total += points;
    return (
      <tr key={key}>
        <td>{label}</td>
        <td>{rating || '-'}</td>
        <td>{points ?? '-'}</td>
      </tr>
    );
  });
  return (
    <table className="report-card-domain-table">
      <colgroup>
        <col className="domain-col-item" />
        <col className="domain-col-rating" />
        <col className="domain-col-points" />
      </colgroup>
      <thead>
        <tr><th colSpan={3}>{title}</th></tr>
        <tr><th>Item</th><th>Rating</th><th>Points</th></tr>
      </thead>
      <tbody>
        {rows}
        <tr className="total-row"><td>Total</td><td></td><td>{total}</td></tr>
      </tbody>
    </table>
  );
};

const ReportCard = ({ student, term, session, results, reportCard, subjectStats, totalInClass, classSubjects, archived = false }: ReportCardProps) => {
  const { academicCalendar, termDates, getRegisteredSignatures } = useAuth();

  // Term dates are the admin's, for the whole school. Dates typed on an
  // individual card in the past only show until the admin sets them.
  const schoolDates = termDates.find((d) => d.term === term && d.session === session);
  const termEnds = schoolDates?.termEnds ?? reportCard?.termEnds;
  const nextTermBegins = schoolDates?.nextTermBegins ?? reportCard?.nextTermBegins;

  // Registered signatures apply to the running term. Earlier terms show
  // what was signed at the time, which the database keeps on the card.
  const isCurrentTerm = !archived && academicCalendar?.currentTerm === term && academicCalendar?.currentSession === session;
  const [registered, setRegistered] = useState<{ studentId: string; signatures: RegisteredSignatures } | null>(null);
  useEffect(() => {
    if (!isCurrentTerm) return;
    let cancelled = false;
    getRegisteredSignatures(student.id).then((signatures) => {
      if (!cancelled) setRegistered({ studentId: student.id, signatures });
    });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [student.id, isCurrentTerm]);
  const live = isCurrentTerm && registered?.studentId === student.id ? registered.signatures : {};
  const headmasterSignature = live.headmaster ?? reportCard?.headmasterSignature;
  const classTeacherSignature = live.classTeacher ?? reportCard?.classTeacherSignature;

  // Rows to print: every class subject (blank where unmarked) merged
  // with any result whose subject isn't on the class list. Falls back
  // to just the results when no class list was supplied.
  const rows: (Result | { subject: string; placeholder: true })[] = (() => {
    if (!classSubjects || classSubjects.length === 0) return results;
    const bySubject = new Map(results.map((r) => [r.subject, r] as const));
    const ordered = classSubjects.map((subject) => bySubject.get(subject) ?? { subject, placeholder: true as const });
    const extra = results.filter((r) => !classSubjects.includes(r.subject));
    return [...ordered, ...extra];
  })();

  const totalScore = results.reduce((sum, r) => sum + r.score, 0);
  const totalPossible = results.length * 100;
  const percentage = totalPossible > 0 ? ((totalScore / totalPossible) * 100).toFixed(1) : '0.0';
  const overall = gradeFromScore(totalPossible > 0 ? (totalScore / totalPossible) * 100 : 0);

  // The subjects table alone has 10 columns of real data (plus the two
  // domain tables side by side below it) -- there's no column-width
  // tuning that makes that legible AND scroll-free on a phone. Instead
  // of fighting that, render the card at its natural, fully-readable
  // width and scale the whole thing down as one image-like unit to fit
  // whatever space is actually available, the same way a PDF viewer
  // fits a page to your screen. Print is unaffected -- the print
  // stylesheet resets this transform and sizes the card for A4 itself.
  const outerRef = useRef<HTMLDivElement>(null);
  const innerRef = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(1);
  const [scaledHeight, setScaledHeight] = useState<number | undefined>(undefined);

  useLayoutEffect(() => {
    const outer = outerRef.current;
    const inner = innerRef.current;
    if (!outer || !inner) return;

    const recompute = () => {
      const naturalWidth = inner.scrollWidth;
      const naturalHeight = inner.scrollHeight;
      if (naturalWidth <= 0) return;
      const nextScale = Math.min(1, outer.clientWidth / naturalWidth);
      setScale(nextScale);
      setScaledHeight(naturalHeight * nextScale);
    };

    recompute();
    const ro = new ResizeObserver(recompute);
    ro.observe(outer);
    ro.observe(inner);
    return () => ro.disconnect();
  }, [student.id, term, session, results, reportCard, subjectStats, classSubjects]);

  return (
    <div ref={outerRef} className="report-card-scale-outer" style={{ height: scaledHeight }}>
    <div ref={innerRef} className="report-card" data-file-name={`${student.name} - ${term} ${session} Report Card`.replace(/[\\/:*?"<>|]+/g, '-')} style={{ transform: `scale(${scale})` }}>
      <div className="report-card-doodles" aria-hidden="true">
        {/* top corners sit under the header banner, which bleeds edge-to-edge and covers them -- only the bottom corners are ever visible */}
        <Star className="rc-doodle-bl" size={12} fill="currentColor" strokeWidth={1} />
        <Star className="rc-doodle-br" size={12} fill="currentColor" strokeWidth={1} />
      </div>
      <div className="report-card-content">
      <div className="report-card-header">
        <img src={logo} alt="" className="report-card-logo" />
        <div className="report-card-title">
          <h1>CITADEL OF HIGHFLYERS INT'L ACADEMY</h1>
          <p>B3, Rock Heaven Opposite Deeperlife Bible Church off Goodluck Jonathan Road, (Former Zaria Road), Jos</p>
          <p>Tel: 07064970003 &nbsp;|&nbsp; Email: citadelofhighflyersintlacademy@gmail.com</p>
        </div>
        <div className="report-card-photo">
          {student.avatarUrl
            ? <img src={student.avatarUrl} alt={student.name} className="report-card-student-photo" />
            : <div className="report-card-photo-placeholder"><UserIcon size={28} /></div>}
        </div>
      </div>

      <div className="report-card-student-info">
        <div><span>Name</span><strong>{student.name}</strong></div>
        <div><span>Session</span><strong>{session}</strong></div>
        <div><span>Term</span><strong>{term}</strong></div>
        <div><span>Class</span><strong>{student.grade}</strong></div>
        <div><span>Total in Class</span><strong>{totalInClass || '-'}</strong></div>
        <div><span>This Term Ends</span><strong>{formatDate(termEnds)}</strong></div>
        <div><span>Next Term Begins</span><strong>{formatDate(nextTermBegins)}</strong></div>
      </div>

      <table className="report-card-subjects">
        <thead>
          <tr>
            <th>Subjects</th>
            <th>1st CA (20)</th>
            <th>2nd CA (20)</th>
            <th>Exam (60)</th>
            <th>Total (100)</th>
            <th>Grade</th>
            <th>Comment</th>
          </tr>
        </thead>
        <tbody>
          {rows.length > 0 ? rows.map((row, i) => {
            if ('placeholder' in row) {
              return (
                <tr key={`ph-${i}`}>
                  <td>{row.subject}</td>
                  <td>-</td><td>-</td><td>-</td><td>-</td><td>-</td><td>-</td>
                </tr>
              );
            }
            return (
              <tr key={i}>
                <td>{row.subject}</td>
                <td>{row.ca1 ?? '-'}</td>
                <td>{row.ca2 ?? '-'}</td>
                <td>{row.exam ?? '-'}</td>
                <td>{row.score}</td>
                <td>{row.grade}</td>
                <td>{commentFromGrade(row.grade)}</td>
              </tr>
            );
          }) : (
            <tr><td colSpan={7} style={{ textAlign: 'center', padding: '16px' }}>No results recorded for this term yet.</td></tr>
          )}
        </tbody>
      </table>

      <div className="report-card-domains">
        <DomainTable title="Psychomotor Domain (Skills & Sports)" items={PSYCHOMOTOR_ITEMS} reportCard={reportCard} />
        <DomainTable title="Affective Domain (Observations of Conduct)" items={AFFECTIVE_ITEMS} reportCard={reportCard} />
      </div>

      <div className="report-card-summary">
        <div className="report-card-remark">
          <div className="remark-stats">
            <div><span>Total Score</span><strong>{totalScore}</strong></div>
            <div><span>Out of</span><strong>{totalPossible}</strong></div>
            <div><span>Percentage</span><strong>{percentage}%</strong></div>
          </div>
          <div className="remark-box">
            <span>Remark</span>
            <p>{reportCard?.remark || overall.comment}</p>
          </div>
        </div>
        <table className="report-card-grading-system">
          <thead><tr><th colSpan={3}>Grading System</th></tr></thead>
          <tbody>
            {GRADING_SYSTEM.map(g => (
              <tr key={g.grade}><td>{g.range}</td><td>{g.grade}</td><td>{g.comment}</td></tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="report-card-footer">
        <div>
          <span>Head Teacher's Comment</span>
          <p>{reportCard?.headmasterComment || '-'}</p>
          <Signature value={headmasterSignature} alt="Head Teacher's signature" />
        </div>
        <div>
          <span>Class Teacher's Comment</span>
          <p>{reportCard?.classTeacherComment || '-'}</p>
          <Signature value={classTeacherSignature} alt="Class Teacher's signature" />
        </div>
      </div>
      </div>
    </div>
    </div>
  );
};

export default ReportCard;
