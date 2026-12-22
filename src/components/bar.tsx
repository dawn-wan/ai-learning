/** 横条：长度按 value / max。数值写在条形右侧。 */
export function Bar({ value, max }: { value: number; max: number }) {
  return (
    <span aria-hidden className="block h-3 w-full">
      <span
        className="block h-full rounded-r bg-chart"
        style={{ width: `${max ? (value / max) * 100 : 0}%` }}
      />
    </span>
  );
}
