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
}

// Lets a teacher or admin sign a report card with their real signature
// instead of a typed name: take or pick a photo of it on plain paper,
// and it's cropped to the ink with the paper removed (see
// lib/signatureScan.ts). The result is remembered on this device, so
// the next pupil's report card offers it back with one tap instead of
// asking them to sign another sheet of paper.
const SignatureCapture = ({ label, value, onChange, role }: SignatureCaptureProps) => {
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

  return (
    <div className="input-group">
      <label>{label}</label>

      {hasImage ? (
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px', padding: '10px', borderRadius: '10px', border: '1px solid var(--glass-border)', background: 'var(--bg-light)' }}>
          <img src={value} alt={`${label} preview`} style={{ maxHeight: '44px', maxWidth: '160px', objectFit: 'contain' }} />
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
              <img src={savedSignature} alt="Previously scanned signature" style={{ maxHeight: '28px', maxWidth: '140px', objectFit: 'contain' }} />
              <span style={{ fontSize: '12px', color: 'var(--text-muted)', marginLeft: 'auto' }}>Use this</span>
            </button>
          )}
        </div>
      )}

      {error && <p style={{ fontSize: '12px', color: 'var(--danger)', margin: '6px 0 0' }}>{error}</p>}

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
