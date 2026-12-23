import { useRef, useState } from 'react';
import { Camera, RotateCcw, Trash2, History, Loader2 } from 'lucide-react';
import { extractSignature, isSignatureImage, getSavedSignature, saveSignatureForReuse } from '../../lib/signatureScan';

interface SignatureCaptureProps {
  label: string;
  // May be a data:image/... URL (a scanned signature) or, for a report
  // card saved before this feature existed, a plain typed name -- shown
  // as-is so nothing already on a pupil's report card disappears.
  value?: string;
  onChange: (value: string) => void;
  role: 'classTeacher' | 'headmaster';
  // The signature registered on a Profile page, if there is one. It goes
  // on the report card by itself, so there is nothing to scan.
  registered?: string;
}

// Lets a teacher or admin sign a report card with their real signature
// instead of a typed name: take or pick a photo of it on plain paper,
// and it's cropped to the ink with the paper removed (see
// lib/signatureScan.ts). The result is remembered on this device, so
// the next pupil's report card offers it back with one tap instead of
// asking them to sign another sheet of paper.
const SignatureCapture = ({ label, value, onChange, role, registered }: SignatureCaptureProps) => {
  const fileRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const hasImage = isSignatureImage(value);
  const savedSignature = !hasImage ? getSavedSignature(role) : null;

  const handleFile = async (file: File | undefined) => {
    if (!file) return;
    setError(null);
    setBusy(true);
    const result = await extractSignature(file);
    setBusy(false);
    if ('error' in result) { setError(result.error); return; }
    onChange(result.dataUrl);
    saveSignatureForReuse(role, result.dataUrl);
  };

  if (registered) {
    return (
      <div className="input-group">
        <label>{label}</label>
        <div style={{ padding: '10px', borderRadius: '10px', border: '1px solid var(--glass-border)', background: '#fff' }}>
          <img src={registered} alt={label} style={{ display: 'block', height: '52px', maxWidth: '100%', objectFit: 'contain' }} />
        </div>
        <p style={{ fontSize: '12px', color: 'var(--text-muted)', margin: '6px 0 0' }}>Registered signature, added automatically.</p>
      </div>
    );
  }

  return (
    <div className="input-group">
      <label>{label}</label>
      <p style={{ fontSize: '12px', color: 'var(--text-muted)', margin: '0 0 6px' }}>
        {role === 'classTeacher'
          ? 'Tip: register your signature once on your Profile page and it will appear here by itself.'
          : 'Tip: the admin can register this once on their Profile page and it will appear here by itself.'}
      </p>

      {hasImage ? (
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px', padding: '10px', borderRadius: '10px', border: '1px solid var(--glass-border)', background: 'var(--bg-light)' }}>
          <img src={value} alt={`${label} preview`} style={{ maxHeight: '52px', maxWidth: '160px', objectFit: 'contain', background: '#fff', borderRadius: '6px', padding: '4px' }} />
          <div style={{ display: 'flex', gap: '8px', marginLeft: 'auto' }}>
            <button type="button" className="btn btn-outline sm" onClick={() => fileRef.current?.click()} disabled={busy}>
              <RotateCcw size={14} /> Rescan
            </button>
            <button type="button" className="btn btn-outline sm" onClick={() => onChange('')} disabled={busy}>
              <Trash2 size={14} />
            </button>
          </div>
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
          {value && (
            <p style={{ fontSize: '12px', color: 'var(--text-muted)', margin: 0 }}>Currently a typed name: "{value}". Scan a real signature to replace it.</p>
          )}
          <button type="button" className="btn btn-outline" onClick={() => fileRef.current?.click()} disabled={busy} style={{ justifyContent: 'center' }}>
            {busy ? <Loader2 size={16} className="animate-spin" /> : <Camera size={16} />} {busy ? 'Reading signature...' : 'Scan Signature'}
          </button>
          {savedSignature && (
            <button
              type="button"
              onClick={() => onChange(savedSignature)}
              disabled={busy}
              style={{ display: 'flex', alignItems: 'center', gap: '10px', padding: '8px 10px', borderRadius: '10px', border: '1px dashed var(--glass-border)', background: 'var(--bg-light)', cursor: 'pointer' }}
            >
              <History size={14} style={{ color: 'var(--text-muted)', flexShrink: 0 }} />
              <img src={savedSignature} alt="Previously scanned signature" style={{ maxHeight: '32px', maxWidth: '140px', objectFit: 'contain', background: '#fff', borderRadius: '6px', padding: '3px' }} />
              <span style={{ fontSize: '12px', color: 'var(--text-muted)', marginLeft: 'auto' }}>Use this</span>
            </button>
          )}
        </div>
      )}

      {error && <p style={{ fontSize: '12px', color: 'var(--error)', margin: '6px 0 0' }}>{error}</p>}

      <input
        ref={fileRef}
        type="file"
        accept="image/*"
        capture="environment"
        style={{ display: 'none' }}
        onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; handleFile(f); }}
      />
    </div>
  );
};

export default SignatureCapture;
