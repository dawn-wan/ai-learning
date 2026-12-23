import { StartButton } from "@/features/practice/start-button";

/** 引导先摸底。不强制，直接开始学就不再提醒。 */
export function PlacementPrompt({ goalId, started }: { goalId: string; started?: boolean }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-accent-soft px-4 py-3">
      <div className="min-w-0 flex-1 basis-72">
        <h2 className="font-semibold">先测一下，会的就不用从头学</h2>
        <p className="mt-1 text-sm text-muted">
          15～25
          题，按作答调整难度。已经会的课会跳过，没做对的优先安排。完全没学过可以不测，直接开始学。
        </p>
      </div>
      <StartButton url={`/api/goals/${goalId}/placement`}>
        {started ? "继续摸底" : "开始摸底"}
      </StartButton>
    </div>
  );
}
