/** Small trend line without axes. */
export const Sparkline = ({ data, width = 72, height = 24 }: { data: number[]; width?: number; height?: number }) => {
  if (data.length < 2) {
    return null
  }

  const max = Math.max(...data)
  const points = data
    .map((v, i) => `${(i / (data.length - 1)) * (width - 2) + 1},${max ? height - 2 - (v / max) * (height - 4) : height - 2}`)
    .join(" ")

  return (
    <svg width={width} height={height} aria-hidden className="shrink-0">
      <polyline points={points} fill="none" stroke="var(--chart-1)" strokeWidth={1.75} strokeLinejoin="round" strokeLinecap="round" />
    </svg>
  )
}
