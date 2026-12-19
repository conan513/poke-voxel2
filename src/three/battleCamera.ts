export function getBattleCameraYaw(playerYaw: number): number {
  return playerYaw + 1.45;
}

export function getBattleCameraOffset(
  yaw: number,
  pitch: number,
  distance: number,
): { x: number; y: number; z: number } {
  const horizontalDistance = distance * Math.cos(pitch);
  return {
    x: Math.sin(yaw) * horizontalDistance,
    y: Math.sin(pitch) * distance,
    z: Math.cos(yaw) * horizontalDistance,
  };
}
