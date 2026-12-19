export function getCompanionOffset(yaw: number): { x: number; z: number } {
  return {
    x: Math.cos(yaw) * 1.4 + Math.sin(yaw) * 0.9,
    z: -Math.sin(yaw) * 1.4 + Math.cos(yaw) * 0.9,
  };
}
