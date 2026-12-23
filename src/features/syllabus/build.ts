import { eq } from "drizzle-orm";
import { removeCycles } from "@/core/graph";
import { getDb } from "@/db";
import { goals, kpEdges, knowledgePoints, syllabi } from "@/db/schema";
import { assertSafeMaterial } from "@/features/goals/safety";
import { getGoal } from "@/features/goals/service";
import { describeSpec } from "@/features/goals/spec";
import { runTask } from "@/llm/gateway";
import {
  syllabusEdges,
  syllabusExtract,
  syllabusModules,
  syllabusPoints,
} from "@/llm/tasks/syllabus";
import { mapLimit } from "@/lib/map-limit";
import type { JobContext } from "@/worker/types";
import { mergeOutline, splitOutline, type OutlineModule } from "./outline";
import { afterSyllabusChange, loadSyllabus } from "./service";

const POINT_CONCURRENCY = 4;

/**
 * 生成图谱：模块 → 逐个模块的知识点 → 前置关系。
 * 每一步都先看数据库里有没有结果，所以失败后重试会从断点继续。
 */
export async function buildSyllabus({ userId, input, report }: JobContext<"syllabus_build">) {
  const db = getDb();
  const goal = await getGoal(userId, input.goalId);
  const syllabusId = goal.syllabusId;
  const spec = describeSpec(goal.spec);
  let current = await loadSyllabus(syllabusId);

  if (!current.modules.length) {
    await report(0.05, "划分模块");
    const { modules } = await runTask(userId, syllabusModules, { spec });
    await db.insert(knowledgePoints).values(
      modules.map((m, sort) => ({
        userId,
        syllabusId,
        level: "module" as const,
        name: m.name,
        description: m.description,
        weight: m.weight,
        // 模块的预计知识点数暂存在这里，生成知识点时使用
        estMinutes: m.pointCount,
        sort,
      })),
    );
    current = await loadSyllabus(syllabusId);
  }

  const { modules } = current;
  let done = modules.filter((m) => m.points.length).length;
  const progress = () =>
    report(
      0.1 + (0.7 * done) / modules.length,
      `生成知识点：已完成 ${done} / ${modules.length} 个模块`,
    );
  await progress();
  const missing = modules.filter((m) => !m.points.length);
  const errors: unknown[] = [];
  await mapLimit(missing, POINT_CONCURRENCY, async (m) => {
    try {
      const { points } = await runTask(userId, syllabusPoints, {
        spec,
        module: { name: m.name, description: m.description, pointCount: m.estMinutes },
        otherModules: modules.filter((x) => x.id !== m.id).map((x) => x.name),
      });
      await db.insert(knowledgePoints).values(
        points.map((p, sort) => ({
          userId,
          syllabusId,
          parentId: m.id,
          level: "point" as const,
          ...p,
          sort,
        })),
      );
      done++;
      await progress();
    } catch (e) {
      errors.push(e);
    }
  });
  // 等全部模块结束再报错，否则立刻重试会和还在进行的请求重复写入
  if (errors.length) throw errors[0];

  await report(0.85, "整理前置关系");
  const loaded = await loadSyllabus(syllabusId);
  const byCode = new Map(loaded.points.map((p, i) => [`K${i + 1}`, p]));
  const moduleName = new Map(loaded.modules.map((m) => [m.id, m.name]));
  const { edges } = await runTask(userId, syllabusEdges, {
    points: [...byCode].map(([code, p]) => ({
      code,
      name: p.name,
      module: moduleName.get(p.parentId!)!,
    })),
  });
  const kept = removeCycles(
    loaded.points.map((p) => p.id),
    edges.map((e) => ({
      from: byCode.get(e.from)?.id ?? "",
      to: byCode.get(e.to)?.id ?? "",
      confidence: e.confidence,
    })),
  );

  await db.transaction(async (tx) => {
    await tx.delete(kpEdges).where(eq(kpEdges.syllabusId, syllabusId));
    if (kept.length) {
      await tx.insert(kpEdges).values(
        kept.map((e) => ({
          syllabusId,
          fromKpId: e.from,
          toKpId: e.to,
          confidence: e.confidence,
        })),
      );
    }
    await tx.update(syllabi).set({ status: "ready" }).where(eq(syllabi.id, syllabusId));
    await tx.update(goals).set({ status: "active" }).where(eq(goals.id, goal.id));
    await afterSyllabusChange(syllabusId, tx);
  });
  return { points: loaded.points.length, edges: kept.length };
}

/** 从用户粘贴的大纲提取知识点并合并进现有图谱。 */
export async function importOutline({ userId, input, report }: JobContext<"syllabus_import">) {
  const goal = await getGoal(userId, input.goalId);
  await report(0, "检查内容");
  await assertSafeMaterial(userId, input.text);
  const chunks = splitOutline(input.text);
  const extracted: OutlineModule[] = [];
  for (const [i, text] of chunks.entries()) {
    await report(i / chunks.length, `提取第 ${i + 1} / ${chunks.length} 段`);
    const existing = (await loadSyllabus(goal.syllabusId)).modules.map((m) => m.name);
    const r = await runTask(userId, syllabusExtract, {
      subject: goal.spec.subject,
      existingModules: [...new Set([...existing, ...extracted.map((m) => m.name)])],
      text,
    });
    extracted.push(...r.modules);
  }
  await report(0.95, "合并到图谱");
  return getDb().transaction((tx) =>
    mergeOutline(tx, userId, goal.syllabusId, input.text, extracted),
  );
}
