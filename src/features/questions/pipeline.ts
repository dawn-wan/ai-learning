import { and, desc, eq, inArray } from "drizzle-orm";
import { cosine, textSimilarity } from "@/core/similarity";
import { getDb } from "@/db";
import { knowledgePoints, questionBatches, questionKps, questions } from "@/db/schema";
import { describeSpec, type GoalSpec } from "@/features/goals/spec";
import { findExcerpts } from "@/features/materials/service";
import { loadSyllabus } from "@/features/syllabus/service";
import { AppError, notFound } from "@/lib/errors";
import { mapLimit } from "@/lib/map-limit";
import { embedTexts, runTask } from "@/llm/gateway";
import {
  questionGenerate,
  questionSolve,
  type GenerateInput,
  type Solution,
} from "@/llm/tasks/question";
import { answersMatch } from "./match";
import { checkDraft, type CheckedQuestion } from "./rules";
import { BLANK, DEFAULT_SCORE, type QuestionType, type VariantLevel } from "./types";

const BATCH = 5;
const SOLVE_CONCURRENCY = 3;
/** 最多生成目标数量的几倍，避免质量差的模型一直重试花钱 */
const MAX_FACTOR = 3;
const SAME_TEXT = 0.85;
const SAME_VECTOR = 0.95;

export type GenerateRequest = {
  kpId: string;
  type: QuestionType;
  difficulty: number;
  count: number;
  variant?: NonNullable<GenerateInput["variant"]> & { questionId: string; level: VariantLevel };
};

/** content 是题干加选项：「下列说法正确的是」这类题，题干相同也可能是不同的题 */
type Existing = { content: string; embedding: number[] | null; embeddingModelId: string | null };

const digits = (s: string) => s.match(/\d+(\.\d+)?/g)?.join() ?? "";

/** 选项排序后再拼接，避免打乱顺序影响比较。 */
const contentOf = (q: { stem: string; options: { text: string }[] }) =>
  [q.stem, ...q.options.map((o) => o.text).sort()].join("\n");

/** 数字不同的题（例如换了数据的方程）不算重复，否则没法出同类题。 */
export function isDuplicate(a: Existing, b: Existing): boolean {
  if (digits(a.content) !== digits(b.content)) return false;
  if (textSimilarity(a.content, b.content) >= SAME_TEXT) return true;
  return (
    !!a.embedding &&
    !!b.embedding &&
    a.embeddingModelId === b.embeddingModelId &&
    cosine(a.embedding, b.embedding) >= SAME_VECTOR
  );
}

/** 独立解题的结果和标准答案是否一致。 */
async function agrees(userId: string, q: Verifiable, s: Solution): Promise<boolean> {
  if (!s.answerable) return false;
  const { answer } = q;
  switch (answer.kind) {
    case "choice":
      return [...new Set(s.choices)].sort().join() === [...answer.keys].sort().join();
    case "judge":
      return s.judge === answer.value;
    case "fill":
      if (s.blanks.length !== answer.blanks.length) return false;
      for (const [i, expected] of answer.blanks.entries()) {
        if (!(await answersMatch(userId, q.stem, expected, s.blanks[i])).equal) return false;
      }
      return true;
    case "text":
      return (await answersMatch(userId, q.stem, [answer.final], s.finalAnswer)).equal;
  }
}

type Verifiable = Pick<CheckedQuestion, "stem" | "options" | "answer">;

/** 不告诉模型标准答案，让它独立解一次。一致返回 null，否则返回原因。 */
export async function verifyOnce(
  userId: string,
  type: QuestionType,
  q: Verifiable,
  doubt = "",
): Promise<string | null> {
  const s = await runTask(userId, questionSolve, {
    type,
    stem: q.stem,
    options: q.options.map(({ key, text }) => ({ key, text })),
    blankCount: type === "fill" ? (q.stem.match(BLANK)?.length ?? 0) : 0,
    doubt,
  });
  if (await agrees(userId, q, s)) return null;
  const got = [...s.choices, ...s.blanks, s.finalAnswer].filter(Boolean).join("、");
  return s.problem || `独立解题得到${got || (s.judge ? "正确" : "错误")}，和标准答案不一致`;
}

/** 返回校验结论，null 表示应当丢弃。 */
async function verifyQuestion(
  userId: string,
  type: QuestionType,
  q: Verifiable,
): Promise<{ status: "verified" | "doubtful" | null; reason: string }> {
  // 写作题没有唯一答案，只检查题目和评分标准是否完整（规则检查已做）
  if (type === "writing") return { status: "verified", reason: "" };
  let reason: string | null = null;
  for (const status of ["verified", "doubtful"] as const) {
    reason = await verifyOnce(userId, type, q);
    if (reason === null) return { status, reason: "" };
  }
  return { status: null, reason: reason! };
}

/**
 * 出题流水线：出题 → 规则检查 → 去重 → 独立解题校验 → 入库。
 * 返回入库的题目 id，数量可能少于要求。
 */
export async function generateQuestions(
  userId: string,
  spec: GoalSpec,
  req: GenerateRequest,
  onProgress?: (accepted: number) => Promise<void>,
): Promise<string[]> {
  const db = getDb();
  const [kp] = await db
    .select()
    .from(knowledgePoints)
    .where(and(eq(knowledgePoints.id, req.kpId), eq(knowledgePoints.userId, userId)));
  if (!kp || kp.level !== "point") throw notFound("知识点");
  const { modules, points } = await loadSyllabus(kp.syllabusId);
  const related = points.filter((k) => k.id !== kp.id);
  const codes = new Map(related.map((k, i) => [`K${i + 1}`, k]));

  const saved = await db
    .select({
      stem: questions.stem,
      options: questions.options,
      embedding: questions.embedding,
      embeddingModelId: questions.embeddingModelId,
    })
    .from(questions)
    .innerJoin(questionKps, eq(questionKps.questionId, questions.id))
    .where(and(eq(questionKps.kpId, kp.id), eq(questionKps.isPrimary, true)))
    .orderBy(desc(questions.createdAt));
  const stems = saved.map((q) => q.stem);
  const existing: Existing[] = saved.map((q) => ({ ...q, content: contentOf(q) }));

  const [batch] = await db
    .insert(questionBatches)
    .values({
      userId,
      syllabusId: kp.syllabusId,
      kpId: kp.id,
      type: req.type,
      difficulty: req.difficulty,
      requested: req.count,
    })
    .returning();
  const stats = {
    generated: 0,
    rejectedFormat: 0,
    rejectedDuplicate: 0,
    rejectedAnswer: 0,
    doubtful: 0,
    verified: 0,
    rejects: [] as { stem: string; reason: string }[],
  };
  const saveStats = () =>
    db.update(questionBatches).set(stats).where(eq(questionBatches.id, batch.id));
  const reject = (
    kind: "rejectedFormat" | "rejectedDuplicate" | "rejectedAnswer",
    stem: string,
    reason: string,
  ) => {
    stats[kind]++;
    stats.rejects.push({ stem: stem.slice(0, 500), reason: reason.slice(0, 500) });
  };

  const excerpts = await findExcerpts(userId, kp.syllabusId, `${kp.name}\n${kp.description}`, 4);
  const maxScore = DEFAULT_SCORE[req.type];
  const ids: string[] = [];
  try {
    while (ids.length < req.count && stats.generated < req.count * MAX_FACTOR) {
      const { questions: drafts } = await runTask(userId, questionGenerate, {
        spec: describeSpec(spec),
        point: {
          name: kp.name,
          module: modules.find((m) => m.id === kp.parentId)?.name ?? "",
          description: kp.description,
          requirement: kp.requirement,
        },
        type: req.type,
        difficulty: req.difficulty,
        count: Math.min(BATCH, req.count - ids.length),
        maxScore,
        avoid: stems.slice(0, 30).map((x) => x.slice(0, 200)),
        existingCount: existing.length + stats.generated,
        related: [...codes].map(([code, k]) => ({ code, name: k.name })),
        variant: req.variant ?? null,
        materials: excerpts.list,
      });
      stats.generated += drafts.length;

      const checked = drafts.flatMap((d) => {
        const q = checkDraft(d, req.type, maxScore);
        if (typeof q !== "string")
          return [{ q, codes: d.relatedCodes, refs: excerpts.resolve(d.refs) }];
        reject("rejectedFormat", d.stem, q);
        return [];
      });
      const embedded = await embedTexts(
        userId,
        checked.map((c) => contentOf(c.q)),
      );
      const fresh = checked.flatMap((c, i) => {
        const candidate: Existing = {
          content: contentOf(c.q),
          embedding: embedded?.vectors[i] ?? null,
          embeddingModelId: embedded?.modelId ?? null,
        };
        const same = existing.find((e) => isDuplicate(e, candidate));
        if (same) {
          reject("rejectedDuplicate", c.q.stem, `和已有的题重复：${same.content.slice(0, 80)}`);
          return [];
        }
        existing.unshift(candidate);
        stems.unshift(c.q.stem);
        return [{ ...c, candidate }];
      });

      await mapLimit(
        fresh,
        SOLVE_CONCURRENCY,
        async ({ q, codes: relatedCodes, refs, candidate }) => {
          const { status, reason } = await verifyQuestion(userId, req.type, q);
          if (!status) return reject("rejectedAnswer", q.stem, reason);
          const secondary = [...new Set(relatedCodes)].flatMap((c) => codes.get(c)?.id ?? []);
          const id = await db.transaction(async (tx) => {
            const [row] = await tx
              .insert(questions)
              .values({
                userId,
                syllabusId: kp.syllabusId,
                type: req.type,
                ...q,
                maxScore,
                difficulty: req.difficulty,
                verifyStatus: status,
                variantOf: req.variant?.questionId,
                variantLevel: req.variant?.level,
                embedding: candidate.embedding,
                embeddingModelId: candidate.embeddingModelId,
                promptVersion: questionGenerate.version,
                refs,
              })
              .returning({ id: questions.id });
            await tx.insert(questionKps).values([
              { questionId: row.id, kpId: kp.id, isPrimary: true },
              ...secondary.slice(0, 3).map((kpId) => ({
                questionId: row.id,
                kpId,
                isPrimary: false,
              })),
            ]);
            return row.id;
          });
          stats[status]++;
          ids.push(id);
        },
      );
      await saveStats();
      await onProgress?.(ids.length);
    }
  } finally {
    await saveStats();
  }
  return ids;
}

export async function assertPoints(userId: string, syllabusId: string, kpIds: string[]) {
  const rows = await getDb()
    .select({ id: knowledgePoints.id })
    .from(knowledgePoints)
    .where(
      and(
        eq(knowledgePoints.userId, userId),
        eq(knowledgePoints.syllabusId, syllabusId),
        eq(knowledgePoints.level, "point"),
        inArray(knowledgePoints.id, kpIds),
      ),
    );
  if (rows.length !== new Set(kpIds).size) throw new AppError("知识点不属于这个目标");
}
