// Turns a photo of a handwritten signature on plain paper into a small
// transparent-background PNG, cropped tight to the ink -- so it can be
// dropped onto a report card and look like an actual signature instead
// of a photo of one. Everything happens on-device with <canvas>; the
// photo itself never leaves the browser.
//
// The result is returned as a data: URL (not uploaded anywhere), small
// enough to store directly in the report card's existing signature
// text column -- see ReportCard.tsx's isSignatureImage().

const MAX_DIM = 900; // longest side while finding the ink, and of the output
const MIN_INK_SIZE = 16; // a crop narrower/shorter than this (px) isn't a signature

async function loadBitmap(file: File): Promise<ImageBitmap | HTMLImageElement> {
  if (typeof createImageBitmap === 'function') {
    try {
      return await createImageBitmap(file, { imageOrientation: 'from-image' });
    } catch {
      // fall through to the <img> path below
    }
  }
  return await new Promise<HTMLImageElement>((resolve, reject) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('decode failed')); };
    img.src = url;
  });
}

// Otsu's method: the threshold that best splits a two-population
// histogram (here, dark ink vs. light paper) by maximising the
// variance between the two sides.
function otsuThreshold(hist: number[], total: number): number {
  let sum = 0;
  for (let t = 0; t < 256; t++) sum += t * hist[t];
  let sumB = 0, weightB = 0, best = 0, threshold = 127;
  for (let t = 0; t < 256; t++) {
    weightB += hist[t];
    if (weightB === 0) continue;
    const weightF = total - weightB;
    if (weightF === 0) break;
    sumB += t * hist[t];
    const meanB = sumB / weightB;
    const meanF = (sum - sumB) / weightF;
    const between = weightB * weightF * (meanB - meanF) * (meanB - meanF);
    if (between > best) { best = between; threshold = t; }
  }
  return threshold;
}

export async function extractSignature(file: File): Promise<{ dataUrl: string } | { error: string }> {
  let bitmap: ImageBitmap | HTMLImageElement;
  try {
    bitmap = await loadBitmap(file);
  } catch {
    return { error: "Couldn't read that photo. Please try a different one." };
  }
  const srcW = 'width' in bitmap ? bitmap.width : 0;
  const srcH = 'height' in bitmap ? bitmap.height : 0;
  if (!srcW || !srcH) return { error: "Couldn't read that photo. Please try a different one." };

  const scale = Math.min(1, MAX_DIM / Math.max(srcW, srcH));
  const w = Math.max(1, Math.round(srcW * scale));
  const h = Math.max(1, Math.round(srcH * scale));

  const canvas = document.createElement('canvas');
  canvas.width = w; canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return { error: "This browser can't process a photo here. Please try another device." };
  ctx.drawImage(bitmap, 0, 0, w, h);

  const imageData = ctx.getImageData(0, 0, w, h);
  const { data } = imageData;
  const pixelCount = w * h;

  // Grayscale + histogram, one pass.
  const gray = new Uint8ClampedArray(pixelCount);
  const hist = new Array(256).fill(0);
  for (let i = 0, p = 0; i < data.length; i += 4, p++) {
    const g = Math.round(0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]);
    gray[p] = g;
    hist[g]++;
  }
  const threshold = otsuThreshold(hist, pixelCount);
  const SOFT = 22; // width (in gray levels) of the anti-aliased edge around the threshold

  let minX = w, minY = h, maxX = -1, maxY = -1;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const p = y * w + x;
      const g = gray[p];
      let alpha = Math.round(((threshold + SOFT - g) / (2 * SOFT)) * 255);
      if (alpha < 0) alpha = 0; else if (alpha > 255) alpha = 255;
      const idx = p * 4;
      // Ink becomes solid black (the pen colour/camera white-balance
      // doesn't matter once it's isolated); the alpha ramp keeps the
      // stroke edges smooth instead of jagged.
      data[idx] = 0; data[idx + 1] = 0; data[idx + 2] = 0; data[idx + 3] = alpha;
      if (alpha > 16) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }

  if (maxX < minX || maxY < minY || (maxX - minX) < MIN_INK_SIZE || (maxY - minY) < MIN_INK_SIZE) {
    return { error: "Couldn't find a clear signature in that photo. Sign in dark ink on plain white paper, in good light, with the whole signature in frame, and try again." };
  }

  ctx.putImageData(imageData, 0, 0);

  const inkW = maxX - minX + 1, inkH = maxY - minY + 1;
  const pad = Math.round(Math.max(inkW, inkH) * 0.08) + 6;
  const cropX = Math.max(0, minX - pad);
  const cropY = Math.max(0, minY - pad);
  const cropW = Math.min(w, maxX + pad + 1) - cropX;
  const cropH = Math.min(h, maxY + pad + 1) - cropY;

  const out = document.createElement('canvas');
  out.width = cropW; out.height = cropH;
  const outCtx = out.getContext('2d');
  if (!outCtx) return { error: "This browser can't process a photo here. Please try another device." };
  outCtx.drawImage(canvas, cropX, cropY, cropW, cropH, 0, 0, cropW, cropH);

  return { dataUrl: out.toDataURL('image/png') };
}

// A signature captured by extractSignature is stored as a data: URL in
// the same text column that used to hold a typed name -- this tells
// the two apart wherever a signature is displayed.
export function isSignatureImage(value: string | undefined | null): value is string {
  return !!value && value.startsWith('data:image/');
}

// Remembers the last signature scanned on this device for each role, so
// the next report card offers "use the one you already scanned" instead
// of making the headmaster or class teacher sign another sheet of paper
// for every single pupil. Same idea (and same localStorage approach) as
// lib/commentHistory.ts's recently-used comments.
const SAVED_SIGNATURE_KEY = 'citadel_saved_signatures';
type SignatureRole = 'classTeacher' | 'headmaster';

export function getSavedSignature(role: SignatureRole): string | null {
  try {
    const stored = JSON.parse(localStorage.getItem(SAVED_SIGNATURE_KEY) ?? '{}');
    const value = stored[role];
    return isSignatureImage(value) ? value : null;
  } catch {
    return null;
  }
}

export function saveSignatureForReuse(role: SignatureRole, dataUrl: string) {
  try {
    const stored = JSON.parse(localStorage.getItem(SAVED_SIGNATURE_KEY) ?? '{}');
    stored[role] = dataUrl;
    localStorage.setItem(SAVED_SIGNATURE_KEY, JSON.stringify(stored));
  } catch {
    // Signature just won't be offered again next time -- not worth failing the save over.
  }
}
