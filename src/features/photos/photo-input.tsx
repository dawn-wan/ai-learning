"use client";

import { Camera } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { JobProgress } from "@/components/job-progress";
import { MathMarkdown } from "@/components/math-markdown";
import { Button, Field, Notice, Textarea } from "@/components/ui";
import { call, errorText, upload } from "@/lib/client";
import { PHOTO_EDGE } from "./image";
import type { getPhoto } from "./service";

/** 缩小并转成 JPEG：上传更快，也去掉照片里的拍摄地点等信息。 */
async function toJpeg(file: File): Promise<Blob> {
  const image = await createImageBitmap(file).catch(() => null);
  if (!image) throw new Error("打不开这张图片，请换成 JPG 或 PNG");
  const scale = Math.min(1, PHOTO_EDGE / Math.max(image.width, image.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(image.width * scale));
  canvas.height = Math.max(1, Math.round(image.height * scale));
  const g = canvas.getContext("2d")!;
  // 透明图片的底色按白纸处理
  g.fillStyle = "#fff";
  g.fillRect(0, 0, canvas.width, canvas.height);
  g.drawImage(image, 0, 0, canvas.width, canvas.height);
  image.close();
  return new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("图片处理失败"))), "image/jpeg", 0.9),
  );
}

type Step =
  | { name: "idle" }
  | { name: "reading"; url: string; id?: string; jobId?: string }
  | { name: "check"; url: string; text: string; doubts: string[] };

const TEXTS = {
  answer: {
    button: "拍照作答",
    note: "写在纸上再拍照，识别成文字后由你核对。照片识别后会从服务器删除。",
    input: "选择作答照片",
    alt: "你拍的作答照片",
    hint: "对照照片检查，有错就直接改。批改只看这里的文字。",
    confirm: "核对好了，填入作答",
  },
  question: {
    button: "拍照录入",
    note: "拍一道题，识别成文字后由你核对。图形识别不了，要用文字补上图里的条件。",
    input: "选择题目照片",
    alt: "你拍的题目照片",
    hint: "对照照片检查，数字和符号尤其要看。AI 只看这里的文字。",
    confirm: "核对好了，填入题目",
  },
};

/** 拍照录入：识别后由用户对照原图核对、修改，再填进输入框。不传 questionId 时拍的是题目。 */
export function PhotoInput({
  questionId,
  disabled,
  onConfirm,
}: {
  questionId?: string;
  disabled: boolean;
  onConfirm: (text: string) => void;
}) {
  const texts = TEXTS[questionId ? "answer" : "question"];
  const [step, setStep] = useState<Step>({ name: "idle" });
  const [error, setError] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const url = step.name === "idle" ? null : step.url;
  useEffect(() => () => void (url && URL.revokeObjectURL(url)), [url]);

  async function start(file: File) {
    setError("");
    try {
      const jpeg = await toJpeg(file);
      const next = { name: "reading" as const, url: URL.createObjectURL(jpeg) };
      setStep(next);
      setStep({
        ...next,
        ...(await upload<{ id: string; jobId: string }>(
          questionId ? `/api/photos?questionId=${questionId}` : "/api/photos",
          jpeg,
        )),
      });
    } catch (e) {
      setError(errorText(e));
      setStep({ name: "idle" });
    }
  }

  async function finish(id: string, image: string) {
    try {
      const r = await call<Awaited<ReturnType<typeof getPhoto>>>(`/api/photos/${id}`);
      setStep({ name: "check", url: image, text: r.text ?? "", doubts: r.doubts });
    } catch (e) {
      setError(errorText(e));
      setStep({ name: "idle" });
    }
  }

  return (
    <div className="mb-3 flex flex-col gap-3">
      <input
        ref={input}
        type="file"
        accept="image/*"
        aria-label={texts.input}
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (file) void start(file);
        }}
      />
      {step.name === "idle" && (
        <div className="flex flex-wrap items-center gap-3">
          <Button
            type="button"
            variant="secondary"
            disabled={disabled}
            onClick={() => input.current?.click()}
          >
            <Camera size={16} aria-hidden />
            {texts.button}
          </Button>
          <span className="text-xs text-muted">{texts.note}</span>
        </div>
      )}
      {error && <Notice tone="bad">{error}</Notice>}
      {url && (
        <div className="grid gap-4 rounded-lg border border-line p-4 md:grid-cols-2">
          {/* 本地图片，不需要 next/image 优化 */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={url}
            alt={texts.alt}
            className="max-h-120 w-full rounded-lg border border-line object-contain"
          />
          {step.name === "reading" && (
            <div className="flex flex-col gap-3">
              {step.id && step.jobId ? (
                <JobProgress
                  jobId={step.jobId}
                  label="识别照片"
                  note="请留在这个页面，识别后需要你核对。"
                  onDone={() => finish(step.id!, step.url)}
                />
              ) : (
                <p className="text-sm text-muted">正在上传</p>
              )}
              <Button
                type="button"
                variant="ghost"
                className="self-start"
                onClick={() => setStep({ name: "idle" })}
              >
                取消
              </Button>
            </div>
          )}
          {step.name === "check" && (
            <div className="flex flex-col gap-3">
              <Field label="识别结果" hint={texts.hint}>
                <Textarea
                  className="min-h-40"
                  value={step.text}
                  onChange={(e) => setStep({ ...step, text: e.target.value })}
                />
              </Field>
              {step.doubts.length > 0 && (
                <Notice tone="warn">
                  <p className="font-medium">请重点核对</p>
                  <ul className="list-disc pl-5">
                    {step.doubts.map((d, i) => (
                      <li key={i}>
                        <MathMarkdown>{d}</MathMarkdown>
                      </li>
                    ))}
                  </ul>
                </Notice>
              )}
              <div>
                <p className="mb-1 text-xs text-muted">公式预览</p>
                <MathMarkdown className="rounded-lg bg-sunken p-3 text-sm">
                  {step.text.replace(/\n/g, "  \n")}
                </MathMarkdown>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  disabled={disabled || !step.text.trim()}
                  onClick={() => {
                    onConfirm(step.text.trim());
                    setStep({ name: "idle" });
                  }}
                >
                  {texts.confirm}
                </Button>
                <Button type="button" variant="secondary" onClick={() => input.current?.click()}>
                  重新拍照
                </Button>
                <Button type="button" variant="ghost" onClick={() => setStep({ name: "idle" })}>
                  放弃
                </Button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
