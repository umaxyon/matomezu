// HTML のページの印刷: 文書を紙の幅で描いて測り、紙の中身の高さ（紙の高さ − 上下の余白）ごとに切る（view/HtmlPrint.tsx。切る位置の計算はここの cutAtBreaks）

// 紙の辺と文書の間（印刷区画ごとの上と下。マークダウンのページと同じ）
export const SHEET_PADDING = 24

// 印刷区画 1 つに入れる所: 文書の上端からの start から end まで（px）
export interface HtmlCut {
  start: number
  end: number
}

// 高さ total の文書を、高さ height の紙ごとに切る。紙に入る改ページの所 forced（CSS の break-before・break-after: page。上から順）があれば、
// その一番上で切る。無ければ、紙に入る一番下の、切ってよい所 breaks（上から順）で切り、それも無ければ紙の高さで切る
export function cutAtBreaks(
  breaks: readonly number[],
  total: number,
  height: number,
  forced: readonly number[] = [],
): HtmlCut[] {
  if (height <= 0) return [{ start: 0, end: total }]
  const cuts: HtmlCut[] = []
  for (let start = 0; start < total; ) {
    const limit = start + height
    const page = forced.find(b => b > start && b <= limit && b < total)
    const fit = limit < total ? breaks.filter(b => b > start && b <= limit) : []
    const end = page ?? (limit >= total ? total : ((fit[fit.length - 1] as number | undefined) ?? limit))
    cuts.push({ start, end })
    start = end
  }
  return cuts
}
