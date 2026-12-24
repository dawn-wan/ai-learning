import type { Tx } from "@/db";
import { knowledgePoints } from "@/db/schema";
import type { SyllabusModule } from "@/llm/tasks/syllabus";

export async function saveSyllabusModules(
  db: Tx,
  userId: string,
  syllabusId: string,
  modules: SyllabusModule[],
) {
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
}
