import { randomUUID } from "node:crypto";

/** 内容块等 JSON 内部元素的短 id。 */
export const newId = () => randomUUID().slice(0, 8);
