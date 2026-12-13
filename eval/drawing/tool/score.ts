// 描き方の指針を比べる道具の、描いた図の数え方。重なり・文字の切れは read_page と同じ答えを、線の交わり・線が箱を横切る・縁を走る・端の箱の字の上を通るは
// 製品の判定（並べ方の点数 tangleScore と、AI に見せる重なりのかぶり clashesOf）を使う

import type { Point, Rect } from "../../../web/src/core/geom"
import type { ItemPage } from "../../../web/src/core/placed"
import { BUILTIN } from "../../../web/src/plugins"
import { tangleScore } from "../../../web/src/plugins/base"
import { clashesOf, drawnOf } from "../../../web/src/plugins/base/place/clashes"
import { paperSize } from "../../../web/src/plugins/base/place/grow"
import { assemble } from "../../../web/src/store/plugin"
import type { Subject } from "./strategy"

const CATALOG = assemble(BUILTIN).catalog.core

export interface Score {
  shapes: number
  lines: number
  truncated: number // read_page の truncated の件数
  overlaps: number // read_page の overlaps の件数
  crossings: number // 線どうしの交わり
  sameRuns: number // 線どうしが同じ所を走る組
  crossesBox: number // 線が（自分の端でない）箱を横切る組（read_page の overlaps の crosses-shape）
  edgeRuns: number // 線が（自分の端でない）箱の縁を走る組（edge-run）
  endText: number // 線が自分の端の箱（とそれを含む箱）の字の上を通る組（over-end-text）
  reenters: number // 線が自分の端の箱から出たあと、また中を通る（端の箱の中を 2 度通る）組
  words: number // 答えのキーの言葉のうち、図に出た割合（0〜1）
  linesOk: number // 答えのキーの線のうち、引かれた割合（0〜1。キーが無ければ 1）
  nestOk: number // 答えのキーの内包のうち、満たした割合（0〜1。キーが無ければ 1）
  missing: string[] // 満たさなかったキー
  paperUse: number // 形の外枠が紙に占める割合（0〜1）
  typeOk?: number // お題の合うタイプ（types）を選んだか（1 か 0。タイプを選ばせないお題には無い）
  chosen?: string // 選んだタイプ（タイプを選ばせるお題だけ。お題の types が求める物があれば「+ 物の種類」を添える）
}

// read_page の答え（使う所だけ）
export interface ReadPage {
  page: ItemPage & { items?: Item[] }
  overlaps?: unknown[]
  truncated?: unknown[]
}

interface Item {
  id: string
  item: string
  from?: string
  to?: string
  parent?: string
  shapes?: Item[]
  props?: Record<string, unknown>
  [field: string]: unknown
}

// 物の中の文字（props のどの深さの文字も）
function textsOf(v: unknown): string[] {
  if (typeof v === "string") return [v]
  if (Array.isArray(v)) return v.flatMap(textsOf)
  if (v && typeof v === "object") return Object.values(v).flatMap(textsOf)
  return []
}

// 形と線（どの深さも。中の形は shapes）と、形の親
function walk(items: readonly Item[], parent: string | undefined, out: { item: Item; parent?: string }[]) {
  for (const it of items) {
    out.push({ item: it, parent: it.parent ?? parent })
    if (it.shapes) walk(it.shapes, it.id, out)
  }
  return out
}

// 通り道の区間の並び
const segmentsOf = (pts: readonly Point[]): [Point, Point][] => pts.slice(1).map((q, i) => [pts[i] as Point, q])

// 道筋 pts が四角 r の中（縁から 1 内側）を通る、ひと続きの所の数
export function insideRuns(pts: readonly Point[], r: Rect): number {
  let runs = 0
  let inside = false
  for (const [p, q] of segmentsOf(pts)) {
    const n = Math.max(1, Math.ceil(Math.hypot(q.x - p.x, q.y - p.y) / 2))
    for (let k = 0; k <= n; k++) {
      const x = p.x + ((q.x - p.x) * k) / n
      const y = p.y + ((q.y - p.y) * k) / n
      const now = x > r.x + 1 && x < r.x + r.w - 1 && y > r.y + 1 && y < r.y + r.h - 1
      if (now && !inside) runs++
      inside = now
    }
  }
  return runs
}

// タイプを選ばせるお題で、選んだタイプが合うか。types の項目に item があれば、そのタイプのページにその種類の物が要る
function chose(subject: Subject, type: string, kinds: Set<string>): Pick<Score, "typeOk" | "chosen"> {
  if (subject.types === undefined) return {}
  const wanted = subject.types.flatMap(t => (typeof t !== "string" && t.type === type && kinds.has(t.item) ? [t.item] : []))
  const ok = subject.types.some(t => (typeof t === "string" ? t === type : t.type === type && kinds.has(t.item)))
  return { typeOk: ok ? 1 : 0, chosen: [type, ...wanted].join(" + ") }
}

export function score(read: ReadPage, subject: Subject): Score {
  const page = read.page
  const all = walk(page.items ?? [], undefined, [])
  const shapes = all.filter(a => a.item.from === undefined)
  const lines = all.filter(a => a.item.from !== undefined)
  // 物の文字: props と、ブロック（箱の見出しや本文）など、中の形と結ぶ先を除くどの所の文字も
  const textOf = (it: Item) => textsOf({ ...it, id: "", item: "", from: "", to: "", parent: "", shapes: [] }).join(" ")
  const own = new Map(all.map(a => [a.item.id, textOf(a.item)]))
  const parentOf = new Map(shapes.map(a => [a.item.id, a.parent]))
  const has = (id: string | undefined, word: string) => id !== undefined && (own.get(id) ?? "").includes(word)
  const ancestors = (id: string) => {
    const out: string[] = []
    for (let p = parentOf.get(id); p !== undefined; p = parentOf.get(p)) out.push(p)
    return out
  }
  // ページのどこかの文字: 物の文字と、ページのフィールド（文書の本文・木の節など）の文字
  const { items: _, ...fields } = page as unknown as Record<string, unknown>
  const allText = [...own.values(), ...textsOf(fields)].join(" ")
  const missing: string[] = []
  // 満たした数（満たさなかった物は missing に名前を足す）
  const count = <T>(keys: readonly T[], ok: (k: T) => boolean, name: (k: T) => string) =>
    keys.filter(k => {
      if (ok(k)) return true
      missing.push(name(k))
      return false
    }).length
  const holds = (id: string | undefined, word: string) =>
    id !== undefined && (has(id, word) || ancestors(id).some(x => has(x, word)))
  // 言葉は空白と桁のコンマを除いて比べる（お題の「1 月」「1500」が図では「1月」「1,500」になる）
  const bare = (s: string) => s.replace(/[\s,，、]/g, "")
  const allBare = bare(allText)
  const words = count(
    subject.keys.words,
    w => allBare.includes(bare(w)),
    w => `言葉 ${w}`,
  )
  const linesOk = count(
    subject.keys.lines,
    ([a, b]) => lines.some(l => holds(l.item.from, a) && holds(l.item.to, b)),
    ([a, b]) => `線 ${a}→${b}`,
  )
  const nestOk = count(
    subject.keys.nest,
    ([child, parent]) => shapes.some(s => has(s.item.id, child) && ancestors(s.item.id).some(p => has(p, parent))),
    ([child, parent]) => `内包 ${child}⊂${parent}`,
  )

  let tangle = { crossings: 0, sameRuns: 0 }
  let crossesBox = 0
  let edgeRuns = 0
  let endText = 0
  let reenters = 0
  let paperUse = 0
  // 線と外枠は、形を置くタイプのページだけ数える（文書や表のページには無い）
  if (page.items) try {
    tangle = tangleScore(CATALOG, page)
    const drawn = drawnOf(CATALOG, page)
    const lineOf = new Map(lines.map(l => [l.item.id, l.item]))
    for (const p of drawn.paths) {
      const line = lineOf.get(p.id)
      for (const end of [line?.from, line?.to]) {
        const b = drawn.bodies.find(x => x.id === end)
        if (b && insideRuns(p.points, b.rect) > 1) reenters++
      }
    }
    const clashes = clashesOf(CATALOG, page)
    const pairs = (kind: string) => new Set(clashes.filter(c => c.kind === kind).map(c => `${c.id} ${c.over}`)).size
    crossesBox = pairs("crosses-shape")
    edgeRuns = pairs("edge-run")
    endText = pairs("over-end-text")
    const top = drawn.bodies.filter(b => b.ancestors.length === 0).map(b => b.rect)
    if (top.length > 0) {
      const x0 = Math.min(...top.map(r => r.x))
      const y0 = Math.min(...top.map(r => r.y))
      const x1 = Math.max(...top.map(r => r.x + r.w))
      const y1 = Math.max(...top.map(r => r.y + r.h))
      const paper = paperSize(CATALOG, page)
      paperUse = Math.min(1, ((x1 - x0) * (y1 - y0)) / (paper.w * paper.h))
    }
  } catch (e) {
    missing.push(`数えられなかった: ${(e as Error).message}`)
  }
  const ratio = (n: number, of: number) => (of === 0 ? 1 : n / of)
  return {
    shapes: shapes.length,
    lines: lines.length,
    truncated: read.truncated?.length ?? 0,
    overlaps: read.overlaps?.length ?? 0,
    crossings: tangle.crossings,
    sameRuns: tangle.sameRuns,
    crossesBox,
    edgeRuns,
    endText,
    reenters,
    words: ratio(words, subject.keys.words.length),
    linesOk: ratio(linesOk, subject.keys.lines.length),
    nestOk: ratio(nestOk, subject.keys.nest.length),
    missing,
    paperUse: Math.round(paperUse * 100) / 100,
    ...chose(subject, String(page.type), new Set(shapes.map(s => s.item.item))),
  }
}
