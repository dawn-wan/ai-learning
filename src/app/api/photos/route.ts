import { z } from "zod";
import { MAX_PHOTO_MB } from "@/features/photos/image";
import { addPhoto } from "@/features/photos/service";
import { api } from "@/lib/api";
import { AppError } from "@/lib/errors";

/** 上传照片。带 questionId 是这道题的作答，不带是要问的题目 */
export const POST = api(
  null,
  async ({ userId, req }) => {
    const id = z.uuid().nullable().safeParse(new URL(req.url).searchParams.get("questionId"));
    if (!id.success) throw new AppError("题目编号不对");
    if (Number(req.headers.get("content-length") ?? Infinity) > (MAX_PHOTO_MB + 1) * 1024 * 1024) {
      throw new AppError(`图片不能超过 ${MAX_PHOTO_MB} MB`, 413);
    }
    const file = (await req.formData().catch(() => null))?.get("file");
    if (!(file instanceof File)) throw new AppError("请选择照片");
    return addPhoto(userId, id.data, file);
  },
  { model: true },
);
