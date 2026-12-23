import { randomBytes, scrypt, timingSafeEqual, type ScryptOptions } from "node:crypto";

const OPTIONS = { N: 2 ** 15, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };
const LENGTH = 32;

const derive = (password: string, salt: Buffer, options: ScryptOptions) =>
  new Promise<Buffer>((resolve, reject) =>
    scrypt(password.normalize("NFKC"), salt, LENGTH, options, (e, key) =>
      e ? reject(e) : resolve(key),
    ),
  );

/** 结果为 scrypt$N$r$p$盐$哈希，参数一起保存，以后调整参数不影响旧密码。 */
export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const key = await derive(password, salt, OPTIONS);
  const { N, r, p } = OPTIONS;
  return ["scrypt", N, r, p, salt.toString("base64"), key.toString("base64")].join("$");
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [name, N, r, p, salt, hash] = stored.split("$");
  if (name !== "scrypt" || !hash) return false;
  const expected = Buffer.from(hash, "base64");
  const actual = await derive(password, Buffer.from(salt, "base64"), {
    N: Number(N),
    r: Number(r),
    p: Number(p),
    maxmem: OPTIONS.maxmem,
  });
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}
