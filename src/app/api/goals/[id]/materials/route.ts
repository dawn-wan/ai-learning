import { addFile, addMaterial, materialInput } from "@/features/materials/service";
import { MAX_FILE_MB } from "@/features/materials/types";
import { api } from "@/lib/api";
import { AppError } from "@/lib/errors";

type Params = { id: string };

/** 网址和粘贴的文字用 JSON，文件用表单。 */
const addJson = api<Params, typeof materialInput>(
  materialInput,
  ({ userId, params, body }) => addMaterial(userId, params.id, body),
  { model: true },
);

const addForm = api<Params>(
  null,
  async ({ userId, params, req }) => {
    // 先看长度，避免把超大的请求读进内存
    if (Number(req.headers.get("content-length") ?? Infinity) > (MAX_FILE_MB + 1) * 1024 * 1024) {
      throw new AppError(`文件不能超过 ${MAX_FILE_MB} MB`, 413);
    }
    const file = (await req.formData().catch(() => null))?.get("file");
    if (!(file instanceof File)) throw new AppError("请选择文件");
    return addFile(userId, params.id, file);
  },
  { model: true },
);

export const POST: typeof addForm = (req, ctx) =>
  (req.headers.get("content-type")?.startsWith("multipart/form-data") ? addForm : addJson)(
    req,
    ctx,
  );
