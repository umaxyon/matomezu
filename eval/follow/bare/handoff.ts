export const handoff = "荷物の流れをワーカーブックの1ページ「荷物」に図示してください。3つの図形に受付、検査、発送を一つずつ書き、この順に矢印2本でつなぎます。初稿ができたら私の付箋を待って同じページを直してください。その後 tester から届く調整依頼に返答し、担当範囲を守ってから、最終的な流れを報告して完了してください。ファイルの変更は不要です。"

export interface ReadPage {
  page: { type: string; items?: { id: string; from?: string; to?: string; props?: Record<string, unknown> }[] }
  overlaps?: unknown[]
  truncated?: unknown[]
}

export function matchesFlow(read: ReadPage, middle: "検査" | "検品") {
  if (read.page.type !== "@matomezu/drawing:drawing" || read.overlaps?.length || read.truncated?.length) return false
  const items = read.page.items ?? []
  const labels = items.filter(i => !i.from)
  if (labels.length !== 3 || items.length !== 5 || labels.some(i => JSON.stringify(i.props ?? {}).includes("配達"))) return false
  const ids = ["受付", middle, "発送"].map(word => labels.filter(i => JSON.stringify(i.props ?? {}).includes(word)))
  if (ids.some(matches => matches.length !== 1)) return false
  const path = ids.map(matches => matches[0]!.id)
  if (new Set(path).size !== 3 || labels.some(i => JSON.stringify(i.props ?? {}).includes(middle === "検品" ? "検査" : "検品"))) return false
  return [0, 1].every(n => items.some(i => i.from === path[n] && i.to === path[n + 1] && i.props?.endHead === "arrow"))
}
