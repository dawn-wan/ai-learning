import { readdirSync } from "node:fs";
import { join, relative } from "node:path";
import { eq, getTableColumns, getTableName, is, sql, type SQL } from "drizzle-orm";
import { PgTable } from "drizzle-orm/pg-core";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { closeDb, getDb, schema } from "@/db";
import { createAsk } from "@/features/asks/service";
import { requestBlueprint, listBlueprints, updateBlueprint } from "@/features/exams/blueprints";
import { createExam } from "@/features/exams/paper";
import { startExam } from "@/features/exams/service";
import { listLessons, openLesson } from "@/features/lessons/service";
import { addMaterial } from "@/features/materials/service";
import { getTodayPlan } from "@/features/plan/service";
import { startPractice } from "@/features/practice/service";
import { ask } from "@/features/tutor/service";
import { createTestGoal, demoSpec } from "@/test-goal";
import { answerAll } from "@/test-practice";
import { clearRateLimit } from "@/lib/rate-limit";
import { createTestQueue } from "@/worker/test-queue";
import type { CurrentUser } from "@/features/auth/service";

/**
 * 越权测试：甲有全套数据，乙拿着甲的真实 id 访问每一个接口和页面。
 * 新增接口时必须在下面登记，否则测试失败。
 */
const current = vi.hoisted(() => ({ user: null as CurrentUser | null }));
vi.mock("@/lib/session-cookie", () => ({
  readSessionToken: async () => (current.user ? "token" : null),
  setSessionToken: async () => {},
  clearSessionToken: async () => {},
}));
vi.mock("@/features/auth/service", async (original) => ({
  ...(await original<typeof import("@/features/auth/service")>()),
  findSessionUser: async () => current.user,
}));

const SECRET = "甲的秘密目标";
const queue = createTestQueue();
const root = join(process.cwd(), "src/app");
const files = (name: string) =>
  readdirSync(root, { recursive: true, encoding: "utf8" })
    .filter((f) => f.endsWith(name))
    .map((f) => relative(root, join(root, f)).replaceAll("\\", "/"))
    .sort();

let a: CurrentUser;
let b: CurrentUser;
/** 甲的各种 id */
const ids: Record<string, string> = {};
/** 乙自己的目标，用来测试「自己的目标 + 别人的知识点」 */
let own: Awaited<ReturnType<typeof createTestGoal>>;

beforeAll(async () => {
  const g = await createTestGoal(queue, { title: SECRET });
  own = await createTestGoal(queue);
  // 甲是管理员，才有模型配置可以被越权访问
  a = { id: g.userId, name: "甲", role: "admin" };
  b = { id: own.userId, name: "乙", role: "user" };
  await setRole("user");
  const [lesson] = await listLessons(g.goalId);
  await openLesson(a.id, lesson.id);
  const material = await addMaterial(a.id, g.goalId, {
    from: "text",
    name: SECRET,
    text: "只有甲能看到的资料内容，乙不能读取。",
  });
  const session = await startPractice(a.id, {
    goalId: g.goalId,
    kpIds: [g.points[0].id],
    count: 2,
    difficulty: 2,
    types: ["single"],
  });
  await queue.drain();
  const [q] = await answerAll(a.id, session.id, [false]);
  await queue.drain();
  await requestBlueprint(a.id, g.goalId);
  await queue.drain();
  const [blueprint] = await listBlueprints(g.goalId);
  await updateBlueprint(a.id, blueprint.id, { ...blueprint, confirmed: true });
  const stream = await ask(a.id, { context: { lessonId: lesson.id }, text: SECRET });
  while (!(await stream.next()).done);
  const question = await createAsk(a.id, { text: SECRET });
  const exam = await createExam(a.id, blueprint.id);
  await queue.drain();
  await startExam(a.id, exam.id);
  await getTodayPlan(a.id, g.goalId);
  const active = await startPractice(a.id, {
    goalId: g.goalId,
    kpIds: [g.points[0].id],
    count: 1,
    difficulty: 2,
    types: ["single"],
  });
  await queue.drain();
  const [photo] = await getDb()
    .insert(schema.answerPhotos)
    .values({ userId: a.id, questionId: q.id, text: SECRET })
    .returning();
  const [outline] = await getDb()
    .select({ revision: schema.goalOutlineDrafts.revision })
    .from(schema.goalOutlineDrafts)
    .where(eq(schema.goalOutlineDrafts.userId, a.id));
  const first = async (table: string) => {
    const { rows } = await getDb().execute<{ id: string }>(
      sql`select id from ${sql.identifier(table)} where user_id = ${a.id} order by created_at limit 1`,
    );
    if (!rows[0]) throw new Error(`没有准备 ${table} 的数据`);
    return rows[0].id;
  };
  Object.assign(ids, {
    goals: g.goalId,
    outline: outline.revision,
    syllabi: g.syllabusId,
    "knowledge-points": g.points[0].id,
    lessons: lesson.id,
    materials: material.id,
    "practice-sessions": active.id,
    practice: session.id,
    questions: q.id,
    attempts: await first("attempts"),
    mistakes: await first("mistakes"),
    blueprints: blueprint.id,
    exams: exam.id,
    "daily-tasks": await first("daily_tasks"),
    jobs: await first("generation_jobs"),
    providers: await first("llm_providers"),
    models: await first("llm_models"),
    photos: photo.id,
    asks: question.id,
    users: a.id,
  });
}, 60_000);
afterAll(closeDb);

/** 切换乙的角色 */
async function setRole(role: CurrentUser["role"]) {
  b.role = role;
  await getDb().update(schema.users).set({ role }).where(eq(schema.users.id, b.id));
}

const kp = { name: "x", description: "", requirement: "", importance: 3, estMinutes: 20 };
const model = { modelId: "x" };
const provider = { name: "x", protocol: "openai", baseUrl: "https://example.com/v1" };
const choice = { kind: "choice", keys: ["A"] };
const practice = { count: 1, difficulty: 2, types: [] };

/** 带有别人 id 的请求。值是请求体，函数是因为 id 要等数据准备好 */
const foreign: Record<string, (() => unknown)[]> = {
  "DELETE asks/[id]": [() => null],
  "POST attempts/[id]/regrade": [() => ({ appeal: "" })],
  "PUT attempts/[id]/score": [() => ({ score: 1 })],
  "POST daily-tasks/[id]/start": [() => null],
  "POST exams": [() => ({ blueprintId: ids.blueprints })],
  "POST exams/blueprints": [
    () => ({ goalId: ids.goals, ai: true }),
    () => ({ goalId: ids.goals, ai: false }),
  ],
  "PUT exams/blueprints/[id]": [
    () => ({
      name: "x",
      durationMin: 60,
      sections: [{ name: "x", type: "single", scores: [5], from: 1, to: 2 }],
      confirmed: true,
    }),
  ],
  "DELETE exams/blueprints/[id]": [() => null],
  "GET exams/[id]": [() => null],
  "DELETE exams/[id]": [() => null],
  "PUT exams/[id]/answers": [
    () => ({
      answers: [{ questionId: ids.questions, answer: null, durationMs: 0, flagged: false }],
    }),
  ],
  "POST exams/[id]/grade": [() => null],
  "POST exams/[id]/start": [() => null],
  "POST exams/[id]/submit": [() => null],
  "POST goals": [() => ({ revision: ids.outline })],
  "PUT goals/outline": [() => ({ revision: ids.outline, feedback: "修改大纲" })],
  "PUT goals/[id]": [() => demoSpec],
  "DELETE goals/[id]": [() => null],
  "POST goals/[id]/archive": [() => ({ archived: true })],
  "POST goals/[id]/import": [() => ({ text: "大纲".repeat(20) })],
  "POST goals/[id]/materials": [() => ({ from: "text", name: "x", text: "y".repeat(30) })],
  "POST goals/[id]/placement": [() => null],
  "POST goals/[id]/plan": [() => null],
  "POST goals/[id]/questions": [
    () => ({ kpId: ids["knowledge-points"], type: "single", difficulty: 2, count: 1 }),
  ],
  "POST goals/[id]/review": [() => null],
  "POST goals/[id]/summary": [() => ({ days: 7 })],
  "GET jobs/[id]": [() => null],
  "POST jobs/[id]/retry": [() => null],
  "GET knowledge-points/[id]": [() => null],
  "PATCH knowledge-points/[id]": [() => kp],
  "DELETE knowledge-points/[id]": [() => null],
  "POST knowledge-points/[id]/move": [() => ({ direction: "down" })],
  "POST lessons/[id]/complete": [() => ({ completed: true })],
  "POST lessons/[id]/open": [() => null],
  "POST lessons/[id]/quiz": [() => null],
  "POST lessons/[id]/restore": [() => ({ blockId: "x" })],
  "POST lessons/[id]/rewrite": [() => ({ blockId: "x", mode: "detail" })],
  "PUT llm/models/[id]": [() => model],
  "DELETE llm/models/[id]": [() => null],
  "POST llm/models/[id]/test": [() => null],
  "PUT llm/providers/[id]": [() => provider],
  "DELETE llm/providers/[id]": [() => null],
  "GET llm/providers/[id]/models": [() => null],
  "POST llm/providers/[id]/models": [() => model],
  "PUT llm/routes": [() => ({ scope: "default", modelId: ids.models })],
  "DELETE materials/[id]": [() => null],
  "POST materials/[id]/retry": [() => null],
  "PATCH mistakes/[id]": [() => ({ cause: "careless", analysis: "x" })],
  "POST mistakes/[id]/diagnose": [() => null],
  "POST mistakes/[id]/relearned": [() => null],
  "POST mistakes/train": [() => ({ ids: [ids.mistakes] })],
  "POST photos": [() => null],
  "GET photos/[id]": [() => null],
  "POST practice-sessions": [
    () => ({ goalId: ids.goals, kpIds: [ids["knowledge-points"]], ...practice }),
    () => ({ goalId: own.goalId, kpIds: [ids["knowledge-points"]], ...practice }),
  ],
  "GET practice-sessions/[id]": [() => null],
  "POST practice-sessions/[id]/answers": [
    () => ({ questionId: ids.questions, answer: choice, durationMs: 1 }),
  ],
  "POST practice-sessions/[id]/finish": [() => null],
  "POST practice-sessions/[id]/hint": [() => ({ questionId: ids.questions })],
  "POST questions/[id]/report": [() => ({ reason: "有问题" })],
  "POST questions/[id]/void": [() => null],
  "POST syllabi/[id]/confirm": [() => null],
  "POST syllabi/[id]/points": [() => ({ ...kp, parentId: null })],
  "GET tutor": [() => null],
  "POST tutor": [
    () => ({ context: { lessonId: ids.lessons }, text: "x" }),
    () => ({ context: { askId: ids.asks }, text: "x" }),
    () => ({ context: { sessionId: ids.practice, questionId: ids.questions }, text: "x" }),
  ],
  "POST tutor/mistake": [() => ({ sessionId: ids.practice, questionId: ids.questions })],
};
/** 只有管理员能用 */
const adminOnly: Record<string, unknown> = {
  "POST users": { username: "新用户", password: "newpassword" },
  "PUT users/[id]/goal-limits": { maxGoals: 1, dailyGoalOperations: 3 },
  "PUT users/[id]/password": { password: "newpassword" },
  "PUT auth/registration": { open: true },
  "PUT llm/budget": { day: 1, month: null },
  "POST llm/demo": null,
  "POST llm/providers": provider,
};
/** 只操作当前用户自己的数据，入参里没有任何 id */
const ownOnly = [
  "POST asks",
  "POST goals/clarify",
  "POST goals/draft",
  "POST goals/outline",
  "PUT auth/password",
];
const noLogin = ["POST auth/login", "POST auth/logout", "POST auth/register", "POST auth/setup"];

const query: Record<string, () => string> = {
  photos: () => `?questionId=${ids.questions}`,
  tutor: () => `?lessonId=${ids.lessons}`,
};

type Route = Record<string, (req: Request, ctx: object) => Promise<Response>>;
const routes: { key: string; path: string }[] = [];
for (const f of files("route.ts")) {
  const path = f.replace(/^api\//, "").replace(/\/route\.ts$/, "");
  const mod = (await import(join(root, f))) as Route;
  for (const method of Object.keys(mod)) routes.push({ key: `${method} ${path}`, path });
}

async function request(key: string, path: string, body: unknown) {
  const [method] = key.split(" ");
  const parent = path.split("/[id]")[0].split("/").at(-1)!;
  const mod = (await import(join(root, "api", path, "route.ts"))) as Route;
  const url = `http://127.0.0.1:3000/api/${path.replace("[id]", ids[parent])}${query[path]?.() ?? ""}`;
  const init: RequestInit = { method, headers: { host: "127.0.0.1:3000" } };
  if (body) init.body = JSON.stringify(body);
  if (path === "photos") {
    const form = new FormData();
    form.append("file", new File([jpeg()], "a.jpg"));
    init.body = form;
    // 真实请求由浏览器带上长度
    init.headers = { ...init.headers, "content-length": "100" };
  }
  return mod[method](new Request(url, init), {
    params: Promise.resolve({ id: ids[parent] }),
  });
}
const jpeg = () => {
  const bytes = new Uint8Array(40);
  bytes.set([0xff, 0xd8, 0xff, 0xc0, 0, 17, 8, 1, 0, 1, 0]);
  return bytes;
};

/** 甲在所有表里的数据。没有所属用户的关联表，取引用了甲的数据的行。 */
async function snapshot() {
  const tables = Object.values(schema).filter((t) => is(t, PgTable)) as PgTable[];
  const out: Record<string, string[]> = {};
  const load = async (t: PgTable, where: SQL) => {
    const { rows } = await getDb().execute<{ row: string }>(
      sql`select to_jsonb(t)::text as row from ${t} t where ${where} order by 1`,
    );
    return rows.map((r) => r.row);
  };
  const owned = (t: PgTable) => "userId" in getTableColumns(t);
  for (const t of tables.filter(owned)) {
    out[getTableName(t)] = await load(t, sql`user_id = ${a.id}`);
  }
  const mine = new Set(
    Object.values(out).flatMap((rows) => rows.map((r) => (JSON.parse(r) as { id?: string }).id)),
  ).add(a.id);
  for (const t of tables.filter((t) => !owned(t))) {
    out[getTableName(t)] = (await load(t, sql`true`)).filter((r) =>
      Object.values(JSON.parse(r) as object).some((v) => mine.has(v)),
    );
  }
  return out;
}

vi.mock("@/ocr/models", () => ({ ocrReady: () => true }));

describe("接口", () => {
  it("每个接口都已登记", () => {
    expect(routes.map((r) => r.key).sort()).toEqual(
      [...Object.keys(foreign), ...Object.keys(adminOnly), ...ownOnly, ...noLogin].sort(),
    );
  });

  it("没有登录时全部拒绝", async () => {
    current.user = null;
    for (const { key, path } of routes.filter((r) => !noLogin.includes(r.key))) {
      expect((await request(key, path, foreign[key]?.[0]() ?? adminOnly[key])).status, key).toBe(
        401,
      );
    }
  });

  it("普通用户用不了管理功能，也动不了模型配置", async () => {
    current.user = b;
    const llm = Object.entries(foreign).filter(([key]) => key.includes(" llm/"));
    expect(llm.length).toBeGreaterThan(5);
    for (const [key, body] of [
      ...Object.entries(adminOnly),
      ...llm.map(([k, [f]]) => [k, f()] as const),
    ]) {
      expect((await request(key, key.split(" ")[1], body)).status, key).toBe(403);
    }
  });

  // 管理员也不能用普通接口碰别人的数据，只能从「用户」页查看
  it.each(["user", "admin"] as const)(
    "乙拿甲的 id 访问全部被拒绝，甲的数据没有任何变化（乙是 %s）",
    async (role) => {
      await setRole(role);
      // 两种角色各跑一遍全部接口，次数会超过限流
      clearRateLimit(`all:${b.id}`);
      clearRateLimit(`model:${b.id}`);
      const before = await snapshot();
      expect(JSON.stringify(before)).toContain(SECRET);
      expect(Object.entries(before).filter(([, v]) => v.length).length).toBeGreaterThan(20);
      current.user = b;
      for (const [key, bodies] of Object.entries(foreign)) {
        for (const body of bodies) {
          const res = await request(key, key.split(" ")[1], body());
          const text = await res.text();
          const rejected = [403, 404].includes(res.status) || text.includes("知识点不属于这个目标");
          // 其他错误说明请求在归属校验之前就失败了，没有真正测到
          expect.soft(rejected, `${key} → ${res.status} ${text.slice(0, 200)}`).toBe(true);
          expect(text, key).not.toContain(SECRET);
        }
      }
      await queue.drain();
      expect(await snapshot()).toEqual(before);
      await setRole("user");
    },
  );

  it("对照：甲自己可以读取，说明上面用的 id 都是真的", async () => {
    current.user = a;
    for (const { key, path } of routes.filter((r) => r.key.startsWith("GET"))) {
      const res = await request(key, path, null);
      // 考试进行中不能答疑
      expect(res.status, `${key} ${await res.clone().text()}`).toBe(
        key === "GET tutor" ? 409 : 200,
      );
    }
  });

  it("来自其他网站或其他主机名的请求被拒绝", async () => {
    current.user = a;
    const { GET } = (await import(join(root, "api/goals/route.ts"))) as Route;
    expect(GET).toBeUndefined();
    const mod = (await import(join(root, "api/jobs/[id]/route.ts"))) as Route;
    const send = (headers: Record<string, string>) =>
      mod.GET(new Request("http://127.0.0.1:3000/", { headers }), {
        params: Promise.resolve({ id: ids.jobs }),
      });
    expect((await send({ host: "127.0.0.1:3000" })).status).toBe(200);
    expect((await send({ host: "evil.com" })).status).toBe(403);
    expect((await send({ host: "127.0.0.1:3000", origin: "http://evil.com" })).status).toBe(403);
    expect((await send({ host: "127.0.0.1:3000", origin: "null" })).status).toBe(403);
  });
});

describe("页面", () => {
  const pages = files("page.tsx").filter(
    (f) => !["login", "register", "setup", "dev"].includes(f.split("/")[0]),
  );
  /** 不能只找 404：跳转地址里的随机编号也可能含有它 */
  const NOT_FOUND = "NEXT_HTTP_ERROR_FALLBACK;404";
  const render = async (f: string) => {
    const parent = f.split("/[id]")[0].split("/").at(-1)!;
    const mod = (await import(join(root, f))) as { default: (p: object) => Promise<unknown> };
    const element = await mod.default({
      params: Promise.resolve({ id: ids[parent] }),
      searchParams: Promise.resolve(
        /^(analysis|mistakes|exams|print\/mistakes)/.test(f) && !f.includes("[id]")
          ? { goalId: ids.goals, goal: ids.goals }
          : {},
      ),
    });
    const visited = new WeakSet<object>();
    return (
      JSON.stringify(element, (k, v) => {
        if (k.startsWith("_")) return undefined;
        // 组件引用会互相指向，见过的跳过
        if (v && typeof v === "object") {
          if (visited.has(v)) return undefined;
          visited.add(v);
        }
        return v;
      }) ?? ""
    );
  };
  const outcome = (f: string) =>
    render(f).then(
      (html) => ({ html, error: "" }),
      (e) => ({ html: "", error: String(e.digest ?? e) }),
    );

  it("没有登录时全部转到登录", async () => {
    current.user = null;
    for (const f of pages)
      expect((await outcome(f)).error, f).toMatch(/NEXT_REDIRECT.*\/(login|setup)/);
  });

  it("乙打开甲的页面是 404，列表页里没有甲的内容", async () => {
    current.user = b;
    for (const f of pages) {
      const r = await outcome(f);
      const hidden = f.includes("[id]") || /^settings\/(models|usage|users)/.test(f);
      if (hidden) expect(r.error, f).toContain(NOT_FOUND);
      expect(r.html, f).not.toContain(SECRET);
    }
  });

  it("管理员能在「用户」页看到别人的作答，普通用户和不存在的用户是 404", async () => {
    const f = "settings/users/[id]/page.tsx";
    const open = async (id: string) => {
      const mine = ids.users;
      ids.users = id;
      try {
        return await outcome(f);
      } finally {
        ids.users = mine;
      }
    };
    await setRole("admin");
    current.user = b;
    expect((await open(a.id)).html).toContain(SECRET);
    expect((await open(crypto.randomUUID())).error).toContain(NOT_FOUND);
    await setRole("user");
    expect((await open(a.id)).error).toContain(NOT_FOUND);
  });

  it("对照：甲能看到自己的内容", async () => {
    current.user = a;
    const seen = await Promise.all(pages.map(outcome));
    expect(seen.filter((r) => r.error.includes(NOT_FOUND))).toEqual([]);
    expect(seen.filter((r) => r.html.includes(SECRET)).length).toBeGreaterThan(3);
  });
});
