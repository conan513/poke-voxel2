export interface FallbackWildPose {
  x: number;
  z: number;
  yaw: number;
  flightBob: number;
}

export function getMovementAnimationWeight(distanceMoved: number, dt: number): number {
  const localSpeed = distanceMoved / Math.max(dt, 0.001);
  return Math.min(1, Math.max(0, localSpeed / 1.45));
}

function stablePhase(id: string): number {
  let hash = 2166136261;
  for (let i = 0; i < id.length; i++) {
    hash = Math.imul(hash ^ id.charCodeAt(i), 16777619);
  }
  return ((hash >>> 0) / 4294967296) * Math.PI * 2;
}

export function getFallbackWildPose(
  id: string,
  originX: number,
  originZ: number,
  timeSeconds: number,
): FallbackWildPose {
  const phase = stablePhase(id);
  const xAngle = timeSeconds * 0.32 + phase;
  const zAngle = timeSeconds * 0.26 + phase;
  const x = originX + Math.cos(xAngle) * 2.4;
  const z = originZ + Math.sin(zAngle) * 2.4;
  const velocityX = -Math.sin(xAngle) * 0.32 * 2.4;
  const velocityZ = Math.cos(zAngle) * 0.26 * 2.4;

  return {
    x,
    z,
    yaw: Math.atan2(-velocityX, -velocityZ),
    flightBob: Math.sin(timeSeconds * 0.55 + phase) * 0.35,
  };
}
