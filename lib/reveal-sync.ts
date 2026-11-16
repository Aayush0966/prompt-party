export interface RevealView {
  album: number;
  count: number;
  seg: number;
  segProgress: number;
  focalFrac: number;
}

export interface StepBounds {
  top: number;
  bottom: number;
}

export function isValidRevealView(m: unknown): m is RevealView {
  if (!m || typeof m !== 'object') return false;
  const v = m as Partial<RevealView>;
  return (
    Number.isInteger(v.album) && (v.album as number) >= 0 &&
    Number.isInteger(v.count) && (v.count as number) >= 1 &&
    Number.isInteger(v.seg) && (v.seg as number) >= 0 &&
    typeof v.segProgress === 'number' && Number.isFinite(v.segProgress) && v.segProgress >= 0 && v.segProgress <= 1 &&
    typeof v.focalFrac === 'number' && Number.isFinite(v.focalFrac) && v.focalFrac >= 0 && v.focalFrac <= 1
  );
}

// Anchors scroll positions to rendered step boundaries rather than total document height
// so appending new steps at the bottom never shifts coordinates or causes guest scroll jumps.
function buildLandmarks(steps: StepBounds[], scrollHeight: number, allStepsVisible: boolean): number[] {
  const pts = [0];
  for (const st of steps) {
    const top = Math.max(pts[pts.length - 1], st.top);
    const bottom = Math.max(top, st.bottom);
    pts.push(top, bottom);
  }
  if (allStepsVisible || pts.length < 2) {
    pts.push(Math.max(pts[pts.length - 1], scrollHeight));
  }
  return pts;
}

function hostFocalFraction(scrollY: number, viewportHeight: number, scrollHeight: number, allStepsVisible: boolean): number {
  if (scrollY <= 0 || viewportHeight <= 0) return 0;
  const half = viewportHeight * 0.5;
  if (!allStepsVisible) {
    return Math.min(0.5, (scrollY / half) * 0.5);
  }
  const maxScroll = scrollHeight - viewportHeight;
  if (maxScroll <= 0) return 0;
  if (maxScroll <= viewportHeight) {
    return Math.min(1, Math.max(0, scrollY / maxScroll));
  }
  if (scrollY <= half) {
    return (scrollY / half) * 0.5;
  }
  if (scrollY >= maxScroll - half) {
    return Math.min(1, 0.5 + ((scrollY - (maxScroll - half)) / half) * 0.5);
  }
  return 0.5;
}

export function captureRevealScroll(
  album: number,
  count: number,
  scrollY: number,
  viewportHeight: number,
  scrollHeight: number,
  steps: StepBounds[],
  allStepsVisible: boolean,
): RevealView {
  const safeScrollY = Math.max(0, scrollY);
  const focalFrac = hostFocalFraction(safeScrollY, viewportHeight, scrollHeight, allStepsVisible);
  const focalY = safeScrollY + focalFrac * Math.max(0, viewportHeight);
  const pts = buildLandmarks(steps, scrollHeight, allStepsVisible);
  const maxSeg = Math.max(0, pts.length - 2);

  let seg = 0;
  for (let i = 0; i <= maxSeg; i++) {
    if (focalY >= pts[i]) seg = i;
    else break;
  }
  const span = pts[seg + 1] - pts[seg];
  const segProgress = span > 0 ? Math.min(1, Math.max(0, (focalY - pts[seg]) / span)) : 0;

  return { album, count, seg, segProgress, focalFrac };
}

export function computeGuestScrollY(
  view: RevealView,
  viewportHeight: number,
  scrollHeight: number,
  steps: StepBounds[],
  allStepsVisible: boolean,
): number {
  const maxScroll = Math.max(0, scrollHeight - viewportHeight);
  if (maxScroll <= 0 || (view.seg === 0 && view.segProgress === 0 && view.focalFrac === 0)) return 0;

  const pts = buildLandmarks(steps, scrollHeight, allStepsVisible);
  const seg = Math.min(view.seg, Math.max(0, pts.length - 2));
  const focalY = pts[seg] + view.segProgress * (pts[seg + 1] - pts[seg]);
  const raw = focalY - view.focalFrac * Math.max(0, viewportHeight);
  return Math.min(maxScroll, Math.max(0, raw));
}
