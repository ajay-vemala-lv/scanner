export function heartbeatIsFresh(presence: string, lastConnectedAt: Date | null, now: Date, timeoutSeconds: number): boolean {
  return presence === "ONLINE" && lastConnectedAt !== null && now.getTime() - lastConnectedAt.getTime() <= timeoutSeconds * 1000;
}
