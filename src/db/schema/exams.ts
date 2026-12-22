import { boolean, index, integer, jsonb, pgTable, text, uuid } from "drizzle-orm/pg-core";
import type { BlueprintSection } from "@/core/exam";
import { baseColumns } from "../columns";
import { goals } from "./learning";

/** 考试蓝图：一张卷子的结构。AI 起草的要用户核对后才能用。 */
export const examBlueprints = pgTable(
  "exam_blueprints",
  {
    ...baseColumns(),
    goalId: uuid("goal_id")
      .notNull()
      .references(() => goals.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    durationMin: integer("duration_min").notNull(),
    sections: jsonb("sections").$type<BlueprintSection[]>().notNull(),
    /** AI 起草时写的依据和需要核对的地方 */
    note: text("note").notNull().default(""),
    confirmed: boolean("confirmed").notNull().default(false),
  },
  (t) => [index("exam_blueprints_goal").on(t.goalId)],
);
