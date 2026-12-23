import { z } from "zod";
import { dataBlock, defineTask } from "../task";

/** 整理图片识别出的文字。模型看不到图片，只处理文字，结果由用户核对。 */
export const photoTidy = defineTask({
  name: "photo_tidy",
  task: "vision_extract",
  version: 1,
  temperature: 0,
  schema: z.object({ text: z.string(), doubts: z.array(z.string()) }),
  instructions: `你负责整理学生手写作答的图片识别结果。识别软件会认错字、把公式拆散、打乱换行。你看不到图片，只能根据识别结果和题目还原学生写了什么。
规则：
- 只还原，不批改、不解题。学生算错、漏写、写错的地方原样保留，绝不能改成正确的，也不能补上缺少的步骤、单位或结论。
- 只修正明显的识别错误，例如把字母 O 认成 0、把 x 认成乘号、一个式子被拆成几行。分不清是识别错还是学生写错时，保留识别结果，并写进 doubts。
- 数学式子写成 LaTeX，放在 $ 之间；一步一行。英文作文按原来的段落，拼写和语法错误保留。
- 去掉和作答无关的内容，例如页码、印刷的题干。
- 识别结果里没有作答内容时，text 给 ""。
- doubts：需要学生对照照片重点核对的地方，每条一句话并引用相关内容，例如「第 2 行的 5 也可能是 S」。最多 5 条，没有就给 []。不要在这里提示对错。
`,
  prompt: (i: { stem: string; ocr: string }) =>
    [dataBlock("题目", i.stem), dataBlock("识别结果", i.ocr)].join("\n"),
  mock: ({ ocr }) => ({ text: ocr, doubts: ocr ? ["演示模型没有整理，请逐字核对"] : [] }),
});

/** 整理题目照片识别出的文字。同样看不到图片，结果由用户核对。 */
export const questionTidy = defineTask({
  name: "question_tidy",
  task: "vision_extract",
  version: 2,
  temperature: 0,
  schema: z.object({ text: z.string(), doubts: z.array(z.string()) }),
  check: ({ text }, { ocr }) =>
    ocr.trim() && !text.trim() ? "text 是空的，要写出还原后的题目" : null,
  instructions: `你负责整理学生拍的题目照片的识别结果。识别软件会认错字、把公式拆散、打乱换行。你看不到图片，只能根据识别结果还原题目。
规则：
- 只还原，不解题，不写答案和提示。数字、条件拿不准时保留识别结果，并写进 doubts，不能为了让题目通顺而改数字或补条件。
- 只修正明显的识别错误，例如把字母 O 认成 0、一个式子被拆成几行。
- 数学式子写成 LaTeX，放在 $ 之间。选项每个单独一行，写成「A. …」。保留题号和小问。
- 去掉页码、页眉、水印等和题目无关的内容。
- 照片里有学生手写的作答时，放在题目后面，以「我的作答：」开头，写错的地方原样保留。
- 题目提到图形或表格，而识别结果里没有内容时，在 doubts 里提醒学生用文字补充图里的条件。
- text 必填。识别结果里没有题目时，原样给出识别到的文字。
- doubts：可能识别错、需要学生对照照片核对的地方，每条一句话并引用相关内容。只说识别上的疑问，不评价作答对错，不提示解法。最多 5 条，没有就给 []。
`,
  prompt: (i: { ocr: string }) => dataBlock("识别结果", i.ocr),
  mock: ({ ocr }) => ({ text: ocr, doubts: ocr ? ["演示模型没有整理，请逐字核对"] : [] }),
});
