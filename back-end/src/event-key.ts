export function deviceEventKey(deviceId: string, eventId: string): string {
  return `${deviceId}:${eventId}`;
}
