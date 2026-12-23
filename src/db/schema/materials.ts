import { customType, index, integer, pgTable, real, text, uuid } from "drizzle-orm/pg-core";
import type { MaterialKind } from "@/features/materials/types";
import { baseColumns } from "../columns";
import { goals } from "./learning";

export const bytea = customType<{ data: Buffer }>({ dataType: () => "bytea" });

/** 用户导入的学习资料，只有自己能看到。 */
export const materials = pgTable(
  "materials",
  {
    ...baseColumns(),
    goalId: uuid("goal_id")
      .notNull()
      .references(() => goals.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    kind: text("kind").$type<MaterialKind>().notNull(),
    /** 网址导入时的地址 */
    url: text("url"),
    status: text("status")
      .$type<"processing" | "ready" | "failed">()
      .notNull()
      .default("processing"),
    error: text("error"),
    /** 需要告诉用户的情况，例如哪几页没有文字 */
    note: text("note").notNull().default(""),
    /** 没有分页的资料为空 */
    pages: integer("pages"),
    /** 原文件只在解析前保存 */
    file: bytea("file"),
  },
  (t) => [index("materials_goal").on(t.goalId, t.createdAt)],
);

export const materialChunks = pgTable(
  "material_chunks",
  {
    ...baseColumns(),
    materialId: uuid("material_id")
      .notNull()
      .references(() => materials.id, { onDelete: "cascade" }),
    sort: integer("sort").notNull(),
    page: integer("page"),
    content: text("content").notNull(),
    embedding: real("embedding").array(),
    embeddingModelId: uuid("embedding_model_id"),
  },
  (t) => [index("material_chunks_material").on(t.materialId, t.sort)],
);
