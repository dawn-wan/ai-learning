import { integer, jsonb, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";

export type UserSettings = {
  currency?: string;
  /** 是否开放注册，只有默认用户（管理员）的设置有效 */
  allowRegister?: boolean;
};

export const users = pgTable("users", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  /** 登录用，小写。为空表示还没设置账号 */
  username: text("username").unique(),
  passwordHash: text("password_hash"),
  role: text("role").$type<"admin" | "user">().notNull().default("user"),
  timezone: text("timezone").notNull().default("Asia/Shanghai"),
  maxGoals: integer("max_goals").notNull().default(2),
  dailyGoalOperations: integer("daily_goal_operations").notNull().default(2),
  settings: jsonb("settings").$type<UserSettings>().notNull().default({}),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
});
