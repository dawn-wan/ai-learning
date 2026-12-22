import { eq } from "drizzle-orm";
import { textSimilarity } from "@/core/similarity";
import type { Tx } from "@/db";
import { knowledgePoints } from "@/db/schema";
import { afterSyllabusChange, loadSyllabus } from "./service";

export type OutlineModule = {
  name: string;
  points: { name: string; description: string; requirement: string; quote: string }[];
};

const SAME = 0.8;

/** 按行切成不超过 size 字的段，避免一次提取太多而遗漏。 */
export function splitOutline(text: string, size = 5000): string[] {
  const chunks: string[] = [];
  let current = "";
  for (const line of text.split(/\r?\n/)) {
    if (current && current.length + line.length > size) {
      chunks.push(current);
      current = "";
    }
    current += `${line}\n`;
  }
  if (current.trim()) chunks.push(current);
  return chunks;
}

const compact = (s: string) => s.replace(/\s+/g, "");

/**
 * 合并提取结果。只接受能在原文里找到引用的知识点；
 * 名称相近的视为同一个，改标为官方来源，其余新增。
 */
export async function mergeOutline(
  tx: Tx,
  userId: string,
  syllabusId: string,
  original: string,
  extracted: OutlineModule[],
) {
  const source = compact(original);
  const { modules } = await loadSyllabus(syllabusId, tx);
  const nodes = modules.map((m) => ({
    id: m.id,
    name: m.name,
    points: m.points.map((p) => ({ id: p.id, name: p.name })),
  }));
  let matched = 0;
  let added = 0;
  let rejected = 0;
  for (const em of extracted) {
    const valid = em.points.filter((p) => compact(p.quote) && source.includes(compact(p.quote)));
    rejected += em.points.length - valid.length;
    if (!valid.length) continue;
    let target = nodes.find((n) => textSimilarity(n.name, em.name) >= SAME);
    for (const p of valid) {
      const same =
        target?.points.find((x) => textSimilarity(x.name, p.name) >= SAME) ??
        nodes.flatMap((n) => n.points).find((x) => textSimilarity(x.name, p.name) >= SAME);
      if (same) {
        await tx
          .update(knowledgePoints)
          .set({
            source: "official",
            sourceQuote: p.quote,
            ...(p.requirement ? { requirement: p.requirement } : {}),
          })
          .where(eq(knowledgePoints.id, same.id));
        matched++;
        continue;
      }
      if (!target) {
        const [m] = await tx
          .insert(knowledgePoints)
          .values({
            userId,
            syllabusId,
            level: "module",
            name: em.name,
            weight: 100 / Math.max(1, nodes.length),
            sort: nodes.length,
            source: "official",
          })
          .returning({ id: knowledgePoints.id });
        target = { id: m.id, name: em.name, points: [] };
        nodes.push(target);
      }
      const [row] = await tx
        .insert(knowledgePoints)
        .values({
          userId,
          syllabusId,
          parentId: target.id,
          level: "point",
          name: p.name,
          description: p.description,
          requirement: p.requirement,
          sort: target.points.length,
          source: "official",
          sourceQuote: p.quote,
        })
        .returning({ id: knowledgePoints.id });
      target.points.push({ id: row.id, name: p.name });
      added++;
    }
  }
  await afterSyllabusChange(syllabusId, tx);
  return { matched, added, rejected };
}
