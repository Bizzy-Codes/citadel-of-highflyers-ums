import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Lock, Check, Loader2, GraduationCap, Wrench } from 'lucide-react';
import PortalLayout from '../../components/layout/PortalLayout';
import { useAuth } from '../../context/AuthContext';
import { CLASSES } from '../../lib/accounts';
import { type MapPath, getMap } from '../../lib/lessons';
import { LevelStars } from '../../components/lessons/StarRow';
import '../../components/lessons/Lessons.css';

const Lessons = () => {
  const { currentUser, classChatNames } = useAuth();
  const navigate = useNavigate();
  const isAdmin = currentUser?.role === 'admin';
  const isStaff = isAdmin || currentUser?.role === 'teacher';
  const [adminClass, setAdminClass] = useState<string>(CLASSES[CLASSES.length - 1]);
  const className = isAdmin ? adminClass : (classChatNames[0] ?? '');

  const [paths, setPaths] = useState<MapPath[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loadedFor, setLoadedFor] = useState<string | null>(null);
  const loading = loadedFor !== className;

  const load = useCallback(async () => {
    if (!className) return;
    const res = await getMap(className);
    if (res.error) setError(res.error); else { setError(null); setPaths(res.data ?? []); }
    setLoadedFor(className);
  }, [className]);

  useEffect(() => {
    const t = setTimeout(() => load(), 0);
    return () => clearTimeout(t);
  }, [load]);

  return (
    <PortalLayout title="My Lessons">
      <div className="ls-page animate-fade-in">
        <div className="ls-hero">
          <h1>My Lessons</h1>
          <p>Watch the video, answer the questions, earn stars, and open the next level!</p>
        </div>

        {isAdmin && (
          <label className="ls-pick">Class
            <select value={adminClass} onChange={(e) => setAdminClass(e.target.value)}>
              {CLASSES.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
          </label>
        )}
        {isStaff && (
          <div>
            <Link to="/portal/teacher/lessons" className="ls-btn small ghost" style={{ textDecoration: 'none', display: 'inline-flex' }}>
              <Wrench size={15} /> Build lessons
            </Link>
          </div>
        )}

        {!className ? (
          <div className="ls-empty"><h3>No class yet</h3><p>Lessons appear as soon as you are placed in a class.</p></div>
        ) : loading ? (
          <p className="ls-muted" style={{ textAlign: 'center' }}><Loader2 size={18} className="ls-spin" /> Loading your lessons…</p>
        ) : error ? (
          <p className="ls-error">{error}</p>
        ) : paths.length === 0 ? (
          <div className="ls-empty">
            <GraduationCap size={38} />
            <h3>No lessons yet</h3>
            <p>Your teachers are getting them ready. Check back soon!</p>
          </div>
        ) : (
          paths.map((p) => (
            <section key={p.id} className="ls-path">
              <div className="ls-path-head">
                <h2>{p.title}</h2>
                <span className="ls-chip">{p.subject}</span>
              </div>
              {p.description && <p className="ls-muted" style={{ margin: 0 }}>{p.description}</p>}
              <div className="ls-bar" aria-label={`${p.done} of ${p.total} levels done`}>
                <i style={{ width: `${p.total ? (100 * p.done) / p.total : 0}%` }} />
              </div>
              <div className="ls-levels">
                {p.levels.map((l, i) => (
                  <button
                    key={l.id}
                    type="button"
                    className={`ls-node ${l.status}`}
                    disabled={l.status === 'locked'}
                    onClick={() => navigate(`/portal/lessons/${l.id}`)}
                  >
                    <span className="ls-orb">
                      {l.status === 'locked' ? <Lock size={24} /> : l.status === 'done' ? <Check size={30} strokeWidth={3} /> : i + 1}
                    </span>
                    <span className="ls-node-title">{l.title}</span>
                    {l.status === 'done' ? <LevelStars n={l.stars} /> : l.status === 'open' ? <span className="ls-muted">{l.attempts > 0 ? 'Try again' : 'Start'}</span> : null}
                  </button>
                ))}
              </div>
            </section>
          ))
        )}
      </div>
    </PortalLayout>
  );
};

export default Lessons;
