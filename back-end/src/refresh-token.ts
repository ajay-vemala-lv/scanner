import type { Prisma } from "@prisma/client";

export async function rotateRefreshToken(tx: Prisma.TransactionClient, tokenId: string, userId: string, nextHash: string, expiresAt: Date, now: Date): Promise<boolean> {
  const claimed = await tx.refreshToken.updateMany({ where: { id: tokenId, revokedAt: null, expiresAt: { gt: now } }, data: { revokedAt: now } });
  if (claimed.count !== 1) return false;
  await tx.refreshToken.create({ data: { userId, tokenHash: nextHash, expiresAt } });
  return true;
}
