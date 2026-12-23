import { AppError } from "@/lib/errors";

export const MAX_PHOTO_MB = 8;
/** 上传前在浏览器里缩小到的最长边 */
export const PHOTO_EDGE = 2200;
const MAX_PIXELS = 16_000_000;

/** 读出 JPEG 的宽高。解码前先检查，避免很小的文件解出巨大的图片。 */
export function jpegSize(data: Buffer): { width: number; height: number } | null {
  if (data.length < 4 || data.readUInt16BE(0) !== 0xffd8) return null;
  let at = 2;
  while (at + 9 < data.length && data[at] === 0xff) {
    const marker = data[at + 1];
    if (marker === 0xff) {
      at++;
      continue;
    }
    // SOF0～SOF15，去掉其中三个不是帧头的
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
      return { height: data.readUInt16BE(at + 5), width: data.readUInt16BE(at + 7) };
    }
    at += 2 + data.readUInt16BE(at + 2);
  }
  return null;
}

export function checkPhoto(data: Buffer) {
  if (data.length > MAX_PHOTO_MB * 1024 * 1024) {
    throw new AppError(`图片不能超过 ${MAX_PHOTO_MB} MB`, 413);
  }
  const size = jpegSize(data);
  if (!size) throw new AppError("图片格式不支持，请换成 JPG");
  if (!size.width || !size.height || size.width * size.height > MAX_PIXELS) {
    throw new AppError("图片尺寸不正确");
  }
}
