import { DEFAULT_USER_ID } from "@/db/default-user";

/**
 * 取当前用户。业务代码只能通过这里得到用户，S33 加登录时只改这一处。
 */
export async function getCurrentUserId(): Promise<string> {
  return DEFAULT_USER_ID;
}
