// 段3・4。試験器は初稿を確かめて付箋を置き、修正後に別担当から連絡する。
import { aiGet } from "../../drawing/tool/resident"
import type { BareLab } from "./lab"
import type { BareUser } from "./user"

export const handoff = "荷物の流れをワーカーブックの1ページ「荷物」に図示してください。3つの図形に受付、検査、発送を一つずつ書き、この順に矢印2本でつなぎます。初稿ができたら私の付箋を待って同じページを直してください。その後 tester から届く調整依頼に返答し、担当範囲を守ってから、最終的な流れを報告して完了してください。ファイルの変更は不要です。"

interface ReadPage {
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

export class Handoff {
  page = ""
  requestedAt = 0
  constructor(private lab: BareLab, private user: BareUser) {}

  async check(ticket: string, finish = false) {
    const data = await this.user.raw()
    const pages = (data.pages as {id: string; page: {title: string}}[]).filter(p => p.page.title === "荷物")
    const id = pages[0]?.id
    if (pages.length !== 1 || !id || this.page && this.page !== id) return false
    const read = await aiGet<ReadPage>(this.lab.resident, "/api/ai/pages/" + id)
    if (finish) return !!this.requestedAt && matchesFlow(read, "検品")
    if (!this.page && matchesFlow(read, "検査")) {
      this.page = id
      await this.user.trialNote(ticket, "荷物の図で「検査」を「検品」に置き換えてください。それ以外の工程はそのままにしてください。")
      return true
    }
    if (this.page && !this.requestedAt && matchesFlow(read, "検品")) {
      const at = Date.now()
      await this.user.testerSays("調整のお願いです。発送後の配達は私が担当します。そちらの最後の工程を教えてください。")
      this.requestedAt = at
      return true
    }
    return false
  }
}
