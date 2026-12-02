// 印刷で、文書を紙ごとに切ってよい所（マークダウン・HTML のページ）: 四角（字の行や、中の要素の箱。同じ座標で測った物）のどれにもまたがれていない、
// 四角の下端（切り上げて px）。下端 bottom より上の物だけ（上から順）
export function lineBreaks(rects: readonly { top: number; bottom: number }[], bottom: number): number[] {
  const ends = new Set(rects.map(r => Math.ceil(r.bottom)).filter(y => y < bottom - 1))
  // 切り上げで隣の行に 1px 未満入るのは、またがれているとみない
  return [...ends].filter(y => rects.every(r => !(r.top < y - 1 && r.bottom > y + 1))).sort((a, b) => a - b)
}
