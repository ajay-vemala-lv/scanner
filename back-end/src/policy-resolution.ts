type ScopedPolicy = { scope: "DEVICE" | "EMPLOYEE" | "DEPARTMENT" | "ORGANIZATION"; updatedAt: Date };

export function resolveEffectivePolicy<T extends ScopedPolicy>(policies: readonly T[]): T | undefined {
  const rank = { DEVICE: 0, EMPLOYEE: 1, DEPARTMENT: 2, ORGANIZATION: 3 } as const;
  return [...policies].sort((a, b) => rank[a.scope] - rank[b.scope] || b.updatedAt.getTime() - a.updatedAt.getTime())[0];
}
