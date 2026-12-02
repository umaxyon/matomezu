// HTML のページの印刷: 文書を紙の幅で描いて測り、紙の高さごとに切る（view/HtmlPrint.tsx。切る位置の計算はここの cutAtBreaks）

// 印刷区画 1 つに入れる所: 文書の上端からの start から end まで（px）
export interface HtmlCut {
  start: number
  end: number
}

// 高さ total の文書を、高さ height の紙ごとに切る。紙に入る一番下の、切ってよい所 breaks（上から順）で切り、無ければ紙の高さで切る
export function cutAtBreaks(breaks: readonly number[], total: number, height: number): HtmlCut[] {
  if (height <= 0) return [{ start: 0, end: total }]
  const cuts: HtmlCut[] = []
  for (let start = 0; start < total; ) {
    const limit = start + height
    const fit = limit < total ? breaks.filter(b => b > start && b <= limit) : []
    const end = limit >= total ? total : ((fit[fit.length - 1] as number | undefined) ?? limit)
    cuts.push({ start, end })
    start = end
  }
  return cuts
}
