/** Bars with their numbers written next to them, so nothing is hidden behind the pointer. */
export function BarList({
  label,
  rows,
}: {
  label: string;
  rows: { label: string; count: number }[];
}) {
  const most = Math.max(1, ...rows.map((r) => r.count));
  return (
    <ul aria-label={label} className="space-y-3 text-sm">
      {rows.map((row) => (
        <li key={row.label} className="space-y-1">
          <div className="flex justify-between gap-4">
            <span>{row.label}</span>
            <span className="tabular-nums">{row.count.toLocaleString()}</span>
          </div>
          <Bar share={row.count / most} />
        </li>
      ))}
    </ul>
  );
}

export const Bar = ({ share }: { share: number }) => (
  <div aria-hidden className="h-2">
    <div className="h-full rounded-r-sm bg-chart-1" style={{ width: `${share * 100}%` }} />
  </div>
);
