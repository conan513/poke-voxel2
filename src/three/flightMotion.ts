export function getFlightClearance(height: number): number {
  return Math.min(2.2, Math.max(1.1, height * 0.3));
}

export function sampleFlightTarget(baseY: number, groundY: number, random: number): number {
  const variation = (Math.max(0, Math.min(1, random)) - 0.5) * 1.6;
  return Math.max(baseY + variation, groundY + 0.6);
}

export function advanceFlightAltitude(
  currentY: number,
  targetY: number,
  groundY: number,
  deltaSeconds: number,
): number {
  const minimumY = groundY + 0.6;
  const safeTargetY = Math.max(targetY, minimumY);
  const blend = 1 - Math.exp(-2 * Math.max(0, deltaSeconds));
  return Math.max(minimumY, currentY + (safeTargetY - currentY) * blend);
}
