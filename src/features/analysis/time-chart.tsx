"use client";

import { useEffect, useRef, useState } from "react";

type Point = { label: string; value: number | null; note?: string };

const HEIGHT = 180;
const PAD = { top: 12, right: 12, bottom: 24, left: 40 };

/** 刻度上限取整，最多四格，都是整数。 */
function ticks(max: number): number[] {
  const step = [1, 2, 5, 10, 20, 25, 50, 100, 200, 500, 1000].find((s) => max / s <= 4) ?? max;
  const n = Math.max(1, Math.ceil(max / step));
  return Array.from({ length: n + 1 }, (_, i) => i * step);
}

/** 按时间排列的柱状图或折线图。单一系列，标题说明画的是什么，所以没有图例。 */
export function TimeChart({
  title,
  kind,
  unit,
  points,
  max,
}: {
  title: string;
  kind: "bar" | "line";
  unit: string;
  points: Point[];
  /** 固定的纵轴上限，例如百分比的 100 */
  max?: number;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(560);
  const [active, setActive] = useState<number | null>(null);
  useEffect(() => {
    const ro = new ResizeObserver(([e]) => setWidth(Math.max(240, e.contentRect.width)));
    ro.observe(box.current!);
    return () => ro.disconnect();
  }, []);

  const yTicks = max ? [0, max / 2, max] : ticks(Math.max(1, ...points.map((p) => p.value ?? 0)));
  const top = yTicks.at(-1)!;
  const inner = { w: width - PAD.left - PAD.right, h: HEIGHT - PAD.top - PAD.bottom };
  const band = inner.w / points.length;
  const x = (i: number) => PAD.left + band * (i + 0.5);
  const y = (v: number) => PAD.top + inner.h * (1 - v / top);
  const every = Math.ceil(points.length / Math.max(2, Math.floor(inner.w / 80)));
  const barWidth = Math.min(24, Math.max(2, band - 2));
  const drawn = points.flatMap((p, i) => (p.value === null ? [] : [{ i, v: p.value }]));
  const text = (p: Point) => (p.value === null ? "没有作答" : `${p.value}${unit}`);
  const at = active === null ? null : points[active];

  return (
    <figure>
      <figcaption className="mb-2 text-sm font-medium">{title}</figcaption>
      <div ref={box} className="relative">
        <svg
          width={width}
          height={HEIGHT}
          role="img"
          aria-label={`${title}。用左右方向键查看每一项。`}
          tabIndex={0}
          className="block max-w-full touch-pan-y"
          onPointerMove={(e) => {
            const left = e.clientX - e.currentTarget.getBoundingClientRect().left - PAD.left;
            setActive(Math.min(points.length - 1, Math.max(0, Math.floor(left / band))));
          }}
          onPointerLeave={() => setActive(null)}
          onFocus={() => setActive((a) => a ?? points.length - 1)}
          onBlur={() => setActive(null)}
          onKeyDown={(e) => {
            const move = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
            if (!move) return;
            e.preventDefault();
            setActive((a) => Math.min(points.length - 1, Math.max(0, (a ?? 0) + move)));
          }}
        >
          {yTicks.map((t) => (
            <g key={t}>
              <line
                x1={PAD.left}
                x2={width - PAD.right}
                y1={y(t)}
                y2={y(t)}
                className="stroke-line"
                strokeWidth={1}
              />
              <text
                x={PAD.left - 8}
                y={y(t)}
                dy="0.32em"
                textAnchor="end"
                className="fill-muted text-xs tabular-nums"
              >
                {t}
                {unit === "%" ? unit : ""}
              </text>
            </g>
          ))}
          {points.map((p, i) =>
            (points.length - 1 - i) % every === 0 ? (
              <text
                key={i}
                x={x(i)}
                y={HEIGHT - 6}
                textAnchor={i === points.length - 1 && band < 40 ? "end" : "middle"}
                className="fill-muted text-xs tabular-nums"
              >
                {p.label.split("–")[0]}
              </text>
            ) : null,
          )}
          {active !== null && kind === "line" && (
            <line
              x1={x(active)}
              x2={x(active)}
              y1={PAD.top}
              y2={PAD.top + inner.h}
              className="stroke-muted"
              strokeWidth={1}
            />
          )}
          {kind === "bar" ? (
            drawn
              .filter((d) => d.v > 0)
              .map(({ i, v }) => {
                const h = PAD.top + inner.h - y(v);
                const r = Math.min(4, h, barWidth / 2);
                const left = x(i) - barWidth / 2;
                const base = PAD.top + inner.h;
                return (
                  <path
                    key={i}
                    d={`M${left},${base}v${r - h}q0,${-r} ${r},${-r}h${barWidth - 2 * r}q${r},0 ${r},${r}v${h - r}z`}
                    className="fill-chart"
                    opacity={active === null || active === i ? 1 : 0.55}
                  />
                );
              })
          ) : (
            <>
              <polyline
                points={drawn.map((d) => `${x(d.i)},${y(d.v)}`).join(" ")}
                fill="none"
                className="stroke-chart"
                strokeWidth={2}
                strokeLinejoin="round"
                strokeLinecap="round"
              />
              {drawn.map((d) => (
                <circle
                  key={d.i}
                  cx={x(d.i)}
                  cy={y(d.v)}
                  r={active === d.i ? 6 : 4}
                  className="fill-chart stroke-surface"
                  strokeWidth={2}
                />
              ))}
            </>
          )}
        </svg>
        {at && (
          <div
            className="pointer-events-none absolute top-0 z-10 rounded-lg border border-line bg-surface px-3 py-2 text-xs whitespace-nowrap shadow-sm"
            style={
              x(active!) > width / 2
                ? { right: width - x(active!) + 12 }
                : { left: x(active!) + 12 }
            }
          >
            <p className="text-sm font-semibold">{text(at)}</p>
            <p className="text-muted">
              {at.label}
              {at.note && ` · ${at.note}`}
            </p>
          </div>
        )}
        <p className="sr-only" aria-live="polite">
          {at && `${at.label}：${text(at)}`}
        </p>
      </div>
    </figure>
  );
}
