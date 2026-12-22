import { timestamp, uuid } from "drizzle-orm/pg-core";
import { users } from "./schema/users";

/** 业务表的公共列：主键、所属用户、时间。用函数是因为每张表需要各自的列实例。 */
export const baseColumns = () => ({
  id: uuid("id").primaryKey().defaultRandom(),
  userId: uuid("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
});
