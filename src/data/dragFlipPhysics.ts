export interface DragFlipFrame {
  turnToLeft: boolean;
  leafTransform: string;
  frontOpacity: number;
  backOpacity: number;
  revealShadowOpacity: number;
  revealShadowScaleX: number;
  landShadowOpacity: number;
  landShadowScaleX: number;
  glareFrontPos: string;
  glareBackPos: string;
  glareOpacity: number;
}

/**
 * Computes real-time 3D transform, face cut, cast shadow, and specular glare
 * values for interactive pointer/touch drag-to-flip curling (progress 0..1).
 */
export function computeDragFlipFrame(
  progress: number,
  isSpread: boolean,
  dir: 'next' | 'prev',
  isRtl: boolean
): DragFlipFrame {
  const p = Math.max(0, Math.min(1, Number.isFinite(progress) ? progress : 0));
  const turnToLeft = (dir === 'next') !== isRtl;

  if (isSpread) {
    const sign = turnToLeft ? -1 : 1;
    const angle = sign * p * 180;
    const liftZ = Math.sin(p * Math.PI) * 16;
    const skew = Math.sin(p * Math.PI * 2) * (turnToLeft ? -1.6 : 1.6);
    const frontOpacity = p < 0.5 ? 1 : 0;
    const backOpacity = p >= 0.5 ? 1 : 0;
    const revealShadowOpacity = Math.max(0, (1 - p) * 0.9);
    const revealShadowScaleX = Math.max(0.15, 1 - p * 0.85);
    const landProgress = Math.max(0, (p - 0.42) / 0.58);
    const landShadowOpacity = p < 0.42 ? 0 : Math.sin(landProgress * Math.PI) * 0.6;
    const landShadowScaleX = p < 0.42 ? 0.12 : 0.12 + landProgress * 0.88;
    return {
      turnToLeft,
      leafTransform: `rotateY(${angle.toFixed(2)}deg) translateZ(${liftZ.toFixed(2)}px) skewY(${skew.toFixed(2)}deg)`,
      frontOpacity,
      backOpacity,
      revealShadowOpacity: Number(revealShadowOpacity.toFixed(3)),
      revealShadowScaleX: Number(revealShadowScaleX.toFixed(3)),
      landShadowOpacity: Number(landShadowOpacity.toFixed(3)),
      landShadowScaleX: Number(landShadowScaleX.toFixed(3)),
      glareFrontPos: `${Math.round((1 - p) * 100)}% 0`,
      glareBackPos: `${Math.round(p * 100)}% 0`,
      glareOpacity: Number((0.12 + Math.sin(p * Math.PI) * 0.82).toFixed(3)),
    };
  }

  // Single-page peel (next) or return-land (prev) with real matte paper underside past ±90°
  const sign = isRtl ? 1 : -1;
  const angle = dir === 'next' ? sign * p * 154 : sign * (1 - p) * 154;
  const absAngle = Math.abs(angle);
  const liftZ = Math.sin(p * Math.PI) * 14;
  const skew = Math.sin(p * Math.PI * 2) * (sign < 0 ? -1.3 : 1.3);
  const frontOpacity = absAngle < 90 ? 1 : 0;
  const backOpacity = absAngle >= 90 ? 1 : 0;
  const revealShadowOpacity = dir === 'next' ? Math.max(0, (1 - p) * 0.85) : 0;
  const revealShadowScaleX = dir === 'next' ? Math.max(0.18, 1 - p * 0.82) : 1;
  const landShadowOpacity = dir === 'prev' ? Math.sin(p * Math.PI) * 0.58 : 0;
  const landShadowScaleX = dir === 'prev' ? 0.16 + p * 0.84 : 1;

  return {
    turnToLeft,
    leafTransform: `rotateY(${angle.toFixed(2)}deg) translateZ(${liftZ.toFixed(2)}px) skewY(${skew.toFixed(2)}deg)`,
    frontOpacity,
    backOpacity,
    revealShadowOpacity: Number(revealShadowOpacity.toFixed(3)),
    revealShadowScaleX: Number(revealShadowScaleX.toFixed(3)),
    landShadowOpacity: Number(landShadowOpacity.toFixed(3)),
    landShadowScaleX: Number(landShadowScaleX.toFixed(3)),
    glareFrontPos: `${Math.round((1 - p) * 100)}% 0`,
    glareBackPos: `${Math.round(p * 100)}% 0`,
    glareOpacity: Number((0.1 + Math.sin(p * Math.PI) * 0.78).toFixed(3)),
  };
}
