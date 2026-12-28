// スクロールするペイン pane の中で、range が見えるように縦にスクロールする（見えていれば動かさない。上下に少し余白を残す）
export function scrollToRange(pane: HTMLElement | null, range: Range | undefined): void {
  if (!pane || !range) return
  const box = pane.getBoundingClientRect()
  const r = range.getBoundingClientRect()
  const margin = 32
  if (r.top < box.top + margin) pane.scrollTop -= box.top + margin - r.top
  else if (r.bottom > box.bottom - margin) pane.scrollTop += r.bottom - (box.bottom - margin)
}
