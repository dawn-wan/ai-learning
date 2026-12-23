import { describe, expect, it } from "vitest";
import { localPath } from "./local-path";
import { clearRateLimit, rateLimit } from "./rate-limit";

describe("限流", () => {
  it("窗口内超过次数就报错，过了窗口或清除后恢复，互不影响", () => {
    const hit = (now: number, key = "a") => rateLimit(key, 2, 1000, now);
    hit(0);
    hit(10);
    expect(() => hit(20)).toThrow("1 秒后再试");
    expect(() => hit(20, "b")).not.toThrow();
    expect(() => hit(1000)).not.toThrow();
    hit(1001);
    expect(() => hit(1002)).toThrow();
    clearRateLimit("a");
    expect(() => hit(1003)).not.toThrow();
  });
});

describe("登录后的跳转地址", () => {
  it.each([
    ["/goals/1?a=1#x", "/goals/1?a=1#x"],
    ["//evil.com", "/"],
    ["/\\evil.com", "/"],
    ["/\t/evil.com", "/"],
    ["https://evil.com", "/"],
    ["javascript:alert(1)", "/"],
    [undefined, "/"],
    [["/a", "/b"], "/"],
    ["/.//evil.com", "/"],
    ["/a/..//evil.com", "/"],
  ])("%s → %s", (value, expected) => expect(localPath(value)).toBe(expected));
});
