import { and, asc, desc, eq, sql } from "drizzle-orm";
import { z } from "zod";
import { splitText } from "@/core/chunk";
import { retrieve } from "@/core/retrieve";
import { cosine } from "@/core/similarity";
import { getDb } from "@/db";
import { goals, materialChunks, materials } from "@/db/schema";
import { assertSafeMaterial } from "@/features/goals/safety";
import { getGoal } from "@/features/goals/service";
import { enqueueJob, findActiveJob } from "@/features/jobs/service";
import { AppError, notFound } from "@/lib/errors";
import { download } from "@/lib/public-fetch";
import { embedTexts } from "@/llm/gateway";
import type { JobContext } from "@/worker/types";
import { parseMaterial } from "./parse";
import { MAX_FILE_MB, type MaterialKind, type MaterialRef } from "./types";

const MAX_BYTES = MAX_FILE_MB * 1024 * 1024;
const MAX_PER_GOAL = 30;
const EMBED_BATCH = 50;

export const materialInput = z.discriminatedUnion("from", [
  z.object({ from: z.literal("url"), url: z.url({ protocol: /^https?$/, error: "网址不正确" }) }),
  z.object({
    from: z.literal("text"),
    name: z.string().trim().min(1, "请填写名称").max(100),
    text: z.string().trim().min(20, "内容太短").max(500_000, "内容太长，请存成文件后导入"),
  }),
]);

const EXTENSIONS: Record<string, MaterialKind> = {
  pdf: "pdf",
  docx: "docx",
  html: "html",
  htm: "html",
  txt: "text",
  md: "text",
};

/** 按内容识别类型，不只看扩展名。 */
export function detectKind(name: string, data: Buffer): MaterialKind {
  if (data.subarray(0, 1024).includes("%PDF-")) return "pdf";
  const ext = /\.(\w+)$/.exec(name)?.[1].toLowerCase() ?? "";
  if (ext === "doc") throw new AppError("不支持旧版 .doc，请在 Word 里另存为 .docx");
  const kind = EXTENSIONS[ext];
  if (!kind) throw new AppError("只支持 PDF、Word（.docx）、网页和文本文件");
  if (kind === "pdf") throw new AppError("PDF 文件损坏或格式不支持");
  return kind;
}

const materialJobKey = (id: string) => `material:${id}`;

async function create(
  userId: string,
  goalId: string,
  values: Pick<typeof materials.$inferInsert, "name" | "kind" | "url" | "file">,
) {
  await getGoal(userId, goalId);
  const count = await getDb().$count(materials, eq(materials.goalId, goalId));
  if (count >= MAX_PER_GOAL) throw new AppError(`一个目标最多导入 ${MAX_PER_GOAL} 份资料`);
  const [row] = await getDb()
    .insert(materials)
    .values({ userId, goalId, ...values })
    .returning({ id: materials.id });
  const job = await enqueueJob(
    userId,
    "material_import",
    { materialId: row.id },
    materialJobKey(row.id),
  );
  return { id: row.id, jobId: job.id };
}

export async function addFile(userId: string, goalId: string, file: File) {
  if (!file.size) throw new AppError("文件是空的");
  if (file.size > MAX_BYTES) throw new AppError(`文件不能超过 ${MAX_FILE_MB} MB`);
  const data = Buffer.from(await file.arrayBuffer());
  return create(userId, goalId, {
    name: file.name.replace(/\.\w+$/, "").slice(0, 100) || "未命名",
    kind: detectKind(file.name, data),
    file: data,
  });
}

export function addMaterial(userId: string, goalId: string, input: z.infer<typeof materialInput>) {
  return input.from === "url"
    ? create(userId, goalId, {
        name: new URL(input.url).hostname,
        kind: "html",
        url: input.url,
      })
    : create(userId, goalId, { name: input.name, kind: "text", file: Buffer.from(input.text) });
}

async function findMaterial(userId: string, id: string) {
  const [row] = await getDb()
    .select()
    .from(materials)
    .where(and(eq(materials.id, id), eq(materials.userId, userId)));
  if (!row) throw notFound("资料");
  return row;
}

/** 解析 → 切块 → 算向量（配置了向量模型时）。失败后可以重试，成功后删除原文件。 */
export async function importMaterial({ userId, input, report }: JobContext<"material_import">) {
  const db = getDb();
  const m = await findMaterial(userId, input.materialId);
  if (m.status === "ready") return;
  await db.update(materials).set({ status: "processing" }).where(eq(materials.id, m.id));
  try {
    await report(0.05, m.url && !m.file ? "打开网页" : "提取文字");
    let { file, kind, name } = m;
    let type = "";
    if (!file) {
      if (!m.url) throw new AppError("原文件已经不在，请重新导入");
      const page = await download(m.url, { maxBytes: MAX_BYTES, timeoutMs: 30_000 });
      ({ data: file, type } = page);
      const isPdf = file.subarray(0, 1024).includes("%PDF-");
      if (!isPdf && !/text\/|html|xml/.test(type)) throw new AppError("这个网址不是网页或 PDF");
      kind = isPdf ? "pdf" : /text\/plain/.test(type) ? "text" : "html";
      const title =
        kind === "html" ? /<title[^>]*>([^<]+)/i.exec(file.toString("utf8"))?.[1] : null;
      if (title && !title.includes("\uFFFD")) name = title.trim().slice(0, 100) || name;
    }
    const parsed = await parseMaterial(kind, file, type);
    await report(0.3, "检查内容");
    await assertSafeMaterial(userId, parsed.pages.map((p) => p.text).join("\n"));
    await report(0.4, "整理内容");
    const chunks = parsed.pages.flatMap((p) =>
      splitText(p.text).map((content) => ({ page: p.page, content })),
    );
    const vectors: { embedding: number[]; embeddingModelId: string }[] = [];
    for (let i = 0; i < chunks.length; i += EMBED_BATCH) {
      const r = await embedTexts(
        userId,
        chunks.slice(i, i + EMBED_BATCH).map((c) => c.content),
      );
      // 没有向量模型，或中途失败：只用关键词检索
      if (!r) break;
      vectors.push(...r.vectors.map((embedding) => ({ embedding, embeddingModelId: r.modelId })));
      await report(0.4 + (0.5 * i) / chunks.length, "建立索引");
    }
    await db.transaction(async (tx) => {
      await tx.delete(materialChunks).where(eq(materialChunks.materialId, m.id));
      for (let i = 0; i < chunks.length; i += 500) {
        await tx.insert(materialChunks).values(
          chunks.slice(i, i + 500).map((c, k) => ({
            userId,
            materialId: m.id,
            sort: i + k,
            ...c,
            ...vectors[i + k],
          })),
        );
      }
      await tx
        .update(materials)
        .set({
          status: "ready",
          error: null,
          note: parsed.note,
          pages: parsed.pageCount,
          kind,
          name,
          file: null,
        })
        .where(eq(materials.id, m.id));
    });
  } catch (e) {
    await db
      .update(materials)
      .set({
        status: "failed",
        error: e instanceof AppError ? e.message : "导入时出错，请重试",
      })
      .where(eq(materials.id, m.id));
    throw e;
  }
}

export async function retryMaterial(userId: string, id: string) {
  const m = await findMaterial(userId, id);
  if (m.status !== "failed") throw new AppError("只有失败的资料可以重试");
  await getDb().update(materials).set({ status: "processing" }).where(eq(materials.id, id));
  await enqueueJob(userId, "material_import", { materialId: id }, materialJobKey(id));
}

export async function listMaterials(userId: string, goalId: string) {
  const rows = await getDb()
    .select({
      id: materials.id,
      name: materials.name,
      kind: materials.kind,
      url: materials.url,
      status: materials.status,
      error: materials.error,
      note: materials.note,
      pages: materials.pages,
      // 写 ${materials}.id 而不是 ${materials.id}，原因见 listLessons
      characters: sql<number>`(select coalesce(sum(length(c.content)), 0)::int from material_chunks c where c.material_id = ${materials}.id)`,
    })
    .from(materials)
    .where(and(eq(materials.goalId, goalId), eq(materials.userId, userId)))
    .orderBy(desc(materials.createdAt));
  return Promise.all(
    rows.map(async (r) => ({
      ...r,
      jobId: r.status === "processing" ? await findActiveJob(userId, materialJobKey(r.id)) : null,
    })),
  );
}

export async function getMaterial(userId: string, id: string) {
  const { name, kind, goalId, note } = await findMaterial(userId, id);
  const chunks = await getDb()
    .select({ page: materialChunks.page, content: materialChunks.content })
    .from(materialChunks)
    .where(eq(materialChunks.materialId, id))
    .orderBy(asc(materialChunks.sort));
  return {
    name,
    kind,
    goalId,
    note,
    content: [...Map.groupBy(chunks, (c) => c.page)].map(([page, list]) => ({
      page,
      text: list.map((c) => c.content).join("\n"),
    })),
  };
}

export async function removeMaterial(userId: string, id: string) {
  await findMaterial(userId, id);
  await getDb().delete(materials).where(eq(materials.id, id));
}

/** 给模型看的资料片段，用编号引用。 */
export type Excerpt = { code: string; source: string; content: string };
export type Excerpts = { list: Excerpt[]; resolve: (codes: string[]) => MaterialRef[] };

/** 从这个目标的资料里找相关内容。没有资料或都不相关时返回空列表。 */
export async function findExcerpts(
  userId: string,
  syllabusId: string,
  query: string,
  limit: number,
): Promise<Excerpts> {
  const rows = await getDb()
    .select({
      materialId: materials.id,
      name: materials.name,
      page: materialChunks.page,
      content: materialChunks.content,
      embedding: materialChunks.embedding,
      embeddingModelId: materialChunks.embeddingModelId,
    })
    .from(materialChunks)
    .innerJoin(materials, eq(materialChunks.materialId, materials.id))
    .innerJoin(goals, eq(materials.goalId, goals.id))
    .where(
      and(
        eq(goals.syllabusId, syllabusId),
        eq(materials.userId, userId),
        eq(materials.status, "ready"),
      ),
    )
    .orderBy(asc(materials.createdAt), asc(materialChunks.sort));
  if (!rows.length) return { list: [], resolve: () => [] };
  const vector = rows.some((r) => r.embedding) ? await embedTexts(userId, [query]) : null;
  const found = retrieve(
    query,
    rows.map((r) => ({
      text: r.content,
      cosine:
        vector && r.embedding && r.embeddingModelId === vector.modelId
          ? cosine(vector.vectors[0], r.embedding)
          : null,
    })),
    limit,
  ).map((i) => rows[i]);
  const byCode = new Map(found.map((r, i) => [`M${i + 1}`, r]));
  return {
    list: [...byCode].map(([code, r]) => ({
      code,
      source: r.page ? `${r.name} 第 ${r.page} 页` : r.name,
      content: r.content,
    })),
    // 只接受给出的编号，模型编造的出处会被丢弃
    resolve: (codes) => {
      const refs = new Map<string, MaterialRef>();
      for (const c of codes) {
        const r = byCode.get(c.replace(/[^\w]/g, ""));
        if (r) {
          refs.set(`${r.materialId}:${r.page}`, {
            materialId: r.materialId,
            name: r.name,
            page: r.page,
          });
        }
      }
      return [...refs.values()];
    },
  };
}
