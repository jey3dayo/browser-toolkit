// 並び替えの間に増減した項目を失わないように、最新の一覧へ順序だけを反映する
export function applyOrder<T extends { id: string }>(
  base: T[],
  ordered: T[]
): T[] {
  const byId = new Map(base.map((item) => [item.id, item]));
  const next: T[] = [];
  for (const { id } of ordered) {
    const latest = byId.get(id);
    if (latest) {
      next.push(latest);
      byId.delete(id);
    }
  }
  return [...next, ...byId.values()];
}
