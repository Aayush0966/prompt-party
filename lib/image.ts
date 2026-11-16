export const CHUNK = 48000;

export function chunkString(s: string, size = CHUNK): string[] {
  const out: string[] = [];
  for (let i = 0; i < s.length; i += size) out.push(s.slice(i, i + size));
  return out.length ? out : [''];
}

// Realtime messages have a size cap, so photos are scaled down before sharing.
// Returns null on failure (instead of silently returning the unshrunk
// original, which could be dozens of oversized broadcasts). Callers treat
// null as a failed generation and show an error instead of a picture.
export async function shrinkImage(dataUrl: string, max = 512, quality = 0.8): Promise<string | null> {
  if (typeof document === 'undefined' || dataUrl.startsWith('data:image/svg')) return dataUrl;
  try {
    const img = new Image();
    img.src = dataUrl;
    // img.decode() can hang on a corrupt data URL; time it out.
    await Promise.race([
      img.decode(),
      new Promise((_, reject) => setTimeout(() => reject(new Error('Image decode timed out.')), 5000)),
    ]);
    const scale = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
    const w = Math.max(1, Math.round(img.naturalWidth * scale));
    const h = Math.max(1, Math.round(img.naturalHeight * scale));
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.drawImage(img, 0, 0, w, h);
    return canvas.toDataURL('image/jpeg', quality);
  } catch {
    return null;
  }
}
