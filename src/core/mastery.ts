/** 掌握度参数，见设计文档 6.1。改动后所有掌握度要重新计算。 */
export const MASTERY = {
  decay: 0.9,
  hintFactor: [1, 0.7, 0.4],
  secondaryKp: 0.5,
  otherKpWhenLocated: 0.3,
  weak: { mastery: 0.6, evidence: 1.5 },
  mastered: { mastery: 0.8, confidence: 0.5 },
} as const;

export type Evidence = {
  /** 得分率 0～1 */
  rate: number;
  difficulty: number;
  hintLevel: number;
  /** 知识点系数 */
  factor: number;
};

export type MasteryState = {
  a: number;
  b: number;
  e: number;
  mastery: number;
  confidence: number;
  /** 是否曾经达到掌握 */
  everMastered: boolean;
};

export const KP_STATUS = {
  unknown: "未知",
  weak: "薄弱",
  due: "需复习",
  mastered: "已掌握",
  learning: "学习中",
} as const;
export type KpStatus = keyof typeof KP_STATUS;

const derive = (a: number, b: number, e: number) => ({
  mastery: a / (a + b),
  confidence: e / (e + 3),
});

export const INITIAL_MASTERY: MasteryState = {
  a: 1,
  b: 1,
  e: 0,
  ...derive(1, 1, 0),
  everMastered: false,
};

const reached = (s: Pick<MasteryState, "mastery" | "confidence">) =>
  s.mastery >= MASTERY.mastered.mastery && s.confidence >= MASTERY.mastered.confidence;

export function addEvidence(s: MasteryState, x: Evidence): MasteryState {
  // 看过答案的题按没做对计
  const rate = x.hintLevel >= 3 ? 0 : x.rate;
  const hint = MASTERY.hintFactor[x.hintLevel] ?? 0;
  // 难题做对、简单题做错，证据更强
  const p = rate * (0.4 + 0.2 * x.difficulty) * hint * x.factor;
  const q = (1 - rate) * (1.6 - 0.2 * x.difficulty) * x.factor;
  const a = s.a * MASTERY.decay + p;
  const b = s.b * MASTERY.decay + q;
  const e = s.e * MASTERY.decay + p + q;
  const next = { a, b, e, ...derive(a, b, e) };
  return { ...next, everMastered: s.everMastered || reached(next) };
}

/** 从头重放全部证据。掌握度始终由此得出，不做增量修改。 */
export const replayMastery = (list: Evidence[]) => list.reduce(addEvidence, INITIAL_MASTERY);

export function kpStatus(
  s: Pick<MasteryState, "mastery" | "confidence" | "e" | "everMastered"> | null | undefined,
  reviewDue: boolean,
): KpStatus {
  if (!s || s.e === 0) return "unknown";
  if (s.mastery < MASTERY.weak.mastery && s.e >= MASTERY.weak.evidence) return "weak";
  if (s.everMastered && reviewDue) return "due";
  return reached(s) ? "mastered" : "learning";
}
