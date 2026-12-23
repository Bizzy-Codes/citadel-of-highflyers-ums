import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Eraser, Save, X } from 'lucide-react';

interface SignaturePadProps {
  title: string;
  saving?: boolean;
  onCancel: () => void;
  onSave: (dataUrl: string) => void;
}

type Point = { x: number; y: number };

const INK = '#0b1a4a';
const MAX_EXPORT_WIDTH = 700;

function drawStrokes(ctx: CanvasRenderingContext2D, strokes: Point[][], width: number) {
  ctx.strokeStyle = INK;
  ctx.fillStyle = INK;
  ctx.lineWidth = width;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (const s of strokes) {
    if (s.length === 1) {
      ctx.beginPath();
      ctx.arc(s[0].x, s[0].y, width / 2, 0, Math.PI * 2);
      ctx.fill();
      continue;
    }
    // Curve through the midpoints so a fast finger doesn't leave corners.
    ctx.beginPath();
    ctx.moveTo(s[0].x, s[0].y);
    for (let i = 1; i < s.length - 1; i++) {
      ctx.quadraticCurveTo(s[i].x, s[i].y, (s[i].x + s[i + 1].x) / 2, (s[i].y + s[i + 1].y) / 2);
    }
    ctx.lineTo(s[s.length - 1].x, s[s.length - 1].y);
    ctx.stroke();
  }
}

// Redraws just the inked area on a transparent background, with the pen
// thickness set relative to the signature's own size. That way a small
// scribble and a full-width one both come out bold on a report card.
function exportStrokes(strokes: Point[][]): string | null {
  const pts = strokes.flat();
  if (pts.length === 0) return null;
  const minX = Math.min(...pts.map((p) => p.x)), maxX = Math.max(...pts.map((p) => p.x));
  const minY = Math.min(...pts.map((p) => p.y)), maxY = Math.max(...pts.map((p) => p.y));
  const w = maxX - minX, h = maxY - minY;
  if (Math.max(w, h) < 30) return null; // a stray tap, not a signature

  const scale = Math.min(MAX_EXPORT_WIDTH / Math.max(w, 1), 300 / Math.max(h, 1));
  const pen = 9;
  const pad = pen;
  const canvas = document.createElement('canvas');
  canvas.width = Math.ceil(w * scale + pad * 2);
  canvas.height = Math.ceil(h * scale + pad * 2);
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  drawStrokes(ctx, strokes.map((s) => s.map((p) => ({ x: (p.x - minX) * scale + pad, y: (p.y - minY) * scale + pad }))), pen);
  return canvas.toDataURL('image/png');
}

// A plain white box to sign in with a finger, stylus or mouse.
const SignaturePad = ({ title, saving = false, onCancel, onSave }: SignaturePadProps) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const strokes = useRef<Point[][]>([]);
  const activePointer = useRef<number | null>(null);
  const [hasInk, setHasInk] = useState(false);
  const [error, setError] = useState('');

  const redraw = () => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    const ratio = window.devicePixelRatio || 1;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    drawStrokes(ctx, strokes.current, 3);
  };

  // Matches the canvas to its box (and again when a phone is rotated)
  // without losing what's already drawn.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ro = new ResizeObserver(() => {
      const ratio = window.devicePixelRatio || 1;
      canvas.width = Math.round(canvas.clientWidth * ratio);
      canvas.height = Math.round(canvas.clientHeight * ratio);
      redraw();
    });
    ro.observe(canvas);
    return () => ro.disconnect();
  }, []);

  const pointAt = (e: { clientX: number; clientY: number }): Point => {
    const rect = canvasRef.current!.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  };

  const start = (e: React.PointerEvent<HTMLCanvasElement>) => {
    // One finger draws; a resting palm or second finger is ignored.
    if (activePointer.current !== null || e.button !== 0) return;
    activePointer.current = e.pointerId;
    e.currentTarget.setPointerCapture(e.pointerId);
    strokes.current.push([pointAt(e)]);
    setHasInk(true);
    setError('');
    redraw();
  };

  const move = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (activePointer.current !== e.pointerId) return;
    const batch = e.nativeEvent.getCoalescedEvents?.() ?? [];
    strokes.current[strokes.current.length - 1].push(...(batch.length ? batch : [e.nativeEvent]).map(pointAt));
    redraw();
  };

  const end = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (activePointer.current === e.pointerId) activePointer.current = null;
  };

  const clear = () => {
    strokes.current = [];
    setHasInk(false);
    setError('');
    redraw();
  };

  const save = () => {
    const dataUrl = exportStrokes(strokes.current);
    if (!dataUrl) { setError('Please draw your full signature in the box first.'); return; }
    onSave(dataUrl);
  };

  // Rendered on <body>: a .glass card's backdrop-filter would otherwise
  // trap this full-screen overlay inside the card.
  return createPortal(
    <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.65)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 3000, padding: '12px' }}>
      <div role="dialog" aria-modal="true" aria-label={title} style={{ background: 'var(--bg-surface)', color: 'var(--text-main)', border: '1px solid var(--glass-border)', borderRadius: '20px', padding: '20px', width: '100%', maxWidth: '680px', maxHeight: '100%', overflowY: 'auto' }}>
        <h3 style={{ marginBottom: '4px' }}>{title}</h3>
        <p style={{ fontSize: '13px', color: 'var(--text-muted)', marginBottom: '14px' }}>Sign inside the box with your finger, a stylus or the mouse. Fill the space for the clearest result.</p>
        <div style={{ position: 'relative' }}>
          <canvas
            ref={canvasRef}
            onPointerDown={start}
            onPointerMove={move}
            onPointerUp={end}
            onPointerCancel={end}
            style={{ display: 'block', width: '100%', height: 'min(280px, 45vh)', background: '#fff', border: '2px dashed #9ca3af', borderRadius: '12px', touchAction: 'none', cursor: 'crosshair' }}
          />
          <div aria-hidden="true" style={{ position: 'absolute', left: '8%', right: '8%', bottom: '24%', borderBottom: '1px solid #d1d5db', pointerEvents: 'none' }} />
        </div>
        {error && <p style={{ fontSize: '13px', color: 'var(--error)', marginTop: '8px' }}>{error}</p>}
        <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap', marginTop: '16px' }}>
          <button type="button" className="btn btn-outline sm" onClick={clear} disabled={!hasInk || saving}><Eraser size={16} /> Clear</button>
          <button type="button" className="btn btn-outline sm" onClick={onCancel} disabled={saving} style={{ marginLeft: 'auto' }}><X size={16} /> Cancel</button>
          <button type="button" className="btn btn-primary sm" onClick={save} disabled={!hasInk || saving}><Save size={16} /> {saving ? 'Saving...' : 'Save Signature'}</button>
        </div>
      </div>
    </div>,
    document.body
  );
};

export default SignaturePad;
