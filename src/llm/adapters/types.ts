import type { ModelCapabilities, Protocol } from "@/db/schema";
import type { TaskDef } from "../task";
import type { z } from "zod";

export type ResolvedModel = {
  id: string;
  modelId: string;
  providerName: string;
  protocol: Protocol;
  baseUrl: string;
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
  origin?: { def: TaskDef<any, any>; input: unknown };
};

export type GenerateResult = { text: string; tokensIn: number; tokensOut: number };
