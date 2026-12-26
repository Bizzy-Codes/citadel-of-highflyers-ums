import { useEffect, useState } from 'react';
import { Loader2, PenLine, Trash2 } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import SignaturePad from './SignaturePad';

// Profile section where a class teacher registers, changes or deletes
// their signature. On an admin's profile it is the Head Teacher's.
const SignatureSettings = () => {
  const { currentUser, getMySignature, saveMySignature } = useAuth();
  const isAdmin = currentUser?.role === 'admin';
  const name = isAdmin ? "Head Teacher's Signature" : 'My Signature';

  const [signature, setSignature] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [drawing, setDrawing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;
    getMySignature().then((res) => {
      if (cancelled) return;
      setSignature(res.signature);
      if (res.error) setError(res.error);
      setLoading(false);
    });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentUser?.id]);

  const store = async (value: string | null) => {
    setSaving(true);
    setError('');
    const res = await saveMySignature(value);
    setSaving(false);
    setDrawing(false);
    if (res.error) { setError('Could not save the signature: ' + res.error); return; }
    setSignature(value);
  };

  const handleDelete = () => {
    if (window.confirm("Delete this signature? It will stop appearing on this term's report cards.")) store(null);
  };

  return (
    <div style={{ marginTop: '30px', padding: '20px', borderRadius: '16px', border: '1px solid var(--glass-border)', background: 'var(--bg-light)' }}>
      <h4 style={{ fontSize: '16px', fontWeight: 700, display: 'flex', alignItems: 'center', gap: '8px' }}><PenLine size={18} /> {name}</h4>
      <p style={{ fontSize: '13px', color: 'var(--text-muted)', margin: '4px 0 16px' }}>
        {isAdmin
          ? "Sign once here and it appears as the Head Teacher's signature on every pupil's report card."
          : 'Sign once here and it appears on every report card in your class automatically.'}
      </p>

      {loading ? <Loader2 size={20} className="animate-spin" /> : (
        <div style={{ display: 'flex', alignItems: 'center', gap: '16px', flexWrap: 'wrap' }}>
          {signature && (
            <div style={{ background: '#fff', border: '1px solid var(--glass-border)', borderRadius: '12px', padding: '12px 18px' }}>
              <img src={signature} alt={name} style={{ display: 'block', height: '80px', maxWidth: '240px', objectFit: 'contain' }} />
            </div>
          )}
          <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
            <button type="button" className={`btn sm ${signature ? 'btn-outline' : 'btn-primary'}`} onClick={() => setDrawing(true)} disabled={saving}>
              <PenLine size={16} /> {signature ? 'Change Signature' : 'Register Signature'}
            </button>
            {signature && (
              <button type="button" className="btn sm" onClick={handleDelete} disabled={saving} style={{ color: 'var(--error)', border: '1.5px solid var(--error)' }}>
                <Trash2 size={16} /> Delete
              </button>
            )}
          </div>
        </div>
      )}
      {error && <p style={{ fontSize: '13px', color: 'var(--error)', marginTop: '12px' }}>{error}</p>}

      {drawing && <SignaturePad title={name} saving={saving} onCancel={() => setDrawing(false)} onSave={store} />}
    </div>
  );
};

export default SignatureSettings;
