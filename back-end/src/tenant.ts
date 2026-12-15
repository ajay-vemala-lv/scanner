export function organizationWhere<T extends Record<string, unknown>>(organizationId: string, filters: T): T & { organizationId: string } {
  return { ...filters, organizationId };
}
