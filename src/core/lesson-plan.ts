const MAX_POINTS = 3;
const MAX_MINUTES = 40;

/**
 * 把排好序的知识点编成课：同一模块里相邻的小知识点合成一课，
 * 每课最多 3 个知识点、40 分钟。
 *
 * 合并不能打乱前置顺序：输入已经是拓扑序，只合并相邻的，所以天然满足。
 */
export function groupLessons<T extends { id: string; parentId: string | null; estMinutes: number }>(
  ordered: T[],
): T[][] {
  const groups: T[][] = [];
  for (const kp of ordered) {
    const last = groups.at(-1);
    const minutes = last?.reduce((s, k) => s + k.estMinutes, 0) ?? 0;
    if (
      last &&
      last[0].parentId === kp.parentId &&
      last.length < MAX_POINTS &&
      minutes + kp.estMinutes <= MAX_MINUTES
    ) {
      last.push(kp);
    } else {
      groups.push([kp]);
    }
  }
  return groups;
}
