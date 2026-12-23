import type { ModelCapabilities, Protocol } from "@/db/schema";
import type { z } from "zod";

export type ResolvedModel = {
  id: string;
  modelId: string;
  providerName: string;
  protocol: Protocol;
  baseUrl: string;
  /** 只能访问公网地址。普通用户填写的接口地址必须限制，否则可以借服务器访问内网 */
  publicOnly: boolean;
  apiKey: string | null;
  capabilities: ModelCapabilities;
  priceIn: number;
  priceOut: number;
};

export type Message = { role: "user" | "assistant"; content: string };

export type GenerateRequest = {
  model: ResolvedModel;
  instructions: string;
  messages: Message[];
  schema?: z.ZodType;
  temperature?: number;
  maxOutputTokens?: number;
  timeoutMs: number;
  /** 演示模型据此给出对应任务的固定回答，真实厂商不使用 */
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  origin?: { def: { name: string; mock: (input: any) => unknown }; input: unknown };
};

export type Usage = { tokensIn: number; tokensOut: number };
/** 逐段产出文字，结束时返回用量。 */
export type TextStream = AsyncGenerator<string, Usage>;

export type GenerateResult = { text: string; tokensIn: number; tokensOut: number };
