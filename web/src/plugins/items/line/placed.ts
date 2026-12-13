// 線のデータと、ページの上での線の決まり: 線でつながった形の組の間隔、引ける相手、形が変わったあとの整え、関係の決まり
import { type ConnectorData, connectorsOf, type ItemPage, type PlacedOf, type Point } from "../../../plugin-api"
import type { PortArea } from "../../base"
import { kit } from "./kit"
import type { LINE } from "./line"
import { endAtOf } from "./part-ends"
import { route } from "./route"

export type PlacedLine = PlacedOf<typeof LINE.id>

// 線の端がつながる所（ピクトを持つ形だけ。base の figureOf）: figure はピクト、whole は形の全体（ピクトと字を合わせた四角）
export const END_ONS = ["figure", "whole"] as const
export type EndOn = (typeof END_ONS)[number]

// 形 id の、線の端がつながる範囲: on が whole なら形のつながる範囲、ほか（figure・無し）はピクトのつながる範囲（ピクトを持たない形は形のつながる範囲）
export function areaOn(areas: ReadonlyMap<string, PortArea>, id: string, on: EndOn | undefined): PortArea | undefined {
  const a = areas.get(id)
  if (!a) return undefined
  if (!a.figure || on === "whole") {
    const { figure: _, ...whole } = a
    return whole
  }
  return { ...a.figure, ...(a.ancestors ? { ancestors: a.ancestors } : {}) }
}

// 線 l の端 end（始点 from・終点 to）が書いたつながる所の範囲（書いていなければピクト。自動で全体にするのは drawn.ts の resolvedEnds）
export function lineEndAreaOf(
  areas: ReadonlyMap<string, PortArea>,
  l: LineLike,
  end: "from" | "to",
): PortArea | undefined {
  return end === "from" ? areaOn(areas, l.from, l.props.exitOn) : areaOn(areas, l.to, l.props.enterOn)
}

// 形 id に、紙の点 drop で落とした線の端がつながる所: ピクトを持つ形で、ピクトの下の辺より形の全体の下の辺に近い所なら whole、ほかは figure。
// ピクトを持たない形は無し（書かない）
// 形 id がピクトを持つか（線の端をピクトか全体につなげる形）
export const holdsFigure = (areas: ReadonlyMap<string, PortArea>, id: string): boolean =>
  areas.get(id)?.figure !== undefined

// 線 l の端のうち、つながる所（exitOn・enterOn）を書いたのに、ピクトを持たない形の端
export function endsOnWithoutFigure(
  l: LineLike,
  areas: ReadonlyMap<string, PortArea>,
): { exit: boolean; enter: boolean } {
  return {
    exit: l.props.exitOn !== undefined && !holdsFigure(areas, l.from),
    enter: l.props.enterOn !== undefined && !holdsFigure(areas, l.to),
  }
}

export function dropOn(areas: ReadonlyMap<string, PortArea>, id: string, drop: Point): EndOn | undefined {
  const a = areas.get(id)
  if (!a?.figure) return undefined
  const figureBottom = a.figure.y + a.figure.h
  const wholeBottom = a.y + a.h
  return drop.y > figureBottom && wholeBottom - drop.y < drop.y - figureBottom ? "whole" : "figure"
}

// つながる所を書いた端の項目（無ければ書かない）
export const endOnProps = (exitOn: EndOn | undefined, enterOn: EndOn | undefined) => ({
  ...(exitOn ? { exitOn } : {}),
  ...(enterOn ? { enterOn } : {}),
})

// ページの線
export const linesOf = (page: ItemPage): PlacedLine[] =>
  connectorsOf(page).filter((i): i is PlacedLine => i.item === kit.name("connector-line"))
// 線の決まりが見るフィールド（置いたデータの型が決まる前の、線の定義からも呼ぶ）
export type LineLike = ConnectorData<{
  caption?: string
  via?: number[]
  route?: "straight" | "elbow"
  exitAt?: number
  enterAt?: number
  exitOn?: EndOn
  enterOn?: EndOn
  exitPart?: string
  enterPart?: string
}>
export const BEND_MARGIN = 12 // 折れ線の途中の区間を、両端の形の辺から最低これだけ離す
export const LINK_GAP = 32 // 線でつながった 2 つの形の間隔の下限（線と端の形が見えるように）
export const CAPTION_GAP = 40 // その線にキャプションがあるときの間隔の下限（キャプション 1 行と上下の余白が入る）

const hasCaption = (line: LineLike): boolean => !!line.props.caption?.trim()
const pairKey = (a: string, b: string): string => (a < b ? `${a}\n${b}` : `${b}\n${a}`)

// 2 つの形の組の間隔の下限: 線でつながっていれば LINK_GAP、その線にキャプションがあれば CAPTION_GAP、つながっていなければ base。
// 自分に戻る線は組を作らない
export function lineGaps(lines: readonly LineLike[], base: number): (a: string, b: string) => number {
  const gaps = new Map<string, number>()
  for (const l of lines) {
    if (l.from === l.to) continue
    const k = pairKey(l.from, l.to)
    gaps.set(k, Math.max(gaps.get(k) ?? base, hasCaption(l) ? CAPTION_GAP : LINK_GAP))
  }
  return (a, b) => gaps.get(pairKey(a, b)) ?? base
}

// 線の端の組の鍵: 形と接点パート（行を指さない端は形の全体）の、始点と終点
const endsKey = (from: string, to: string, exitPart?: string, enterPart?: string) =>
  `${from}\n${exitPart ?? ""}\n${to}\n${enterPart ?? ""}`

// 形 from から to へ、もう 1 本引けるか: 同じ端の組（形と接点パート）には 1 本だけ（逆向きの線は別に引ける。行が違えば同じ向きにも引ける）。
// parts は引く線の接点パート。自分に戻る線は何本でも
export function canConnect(
  lines: readonly LineLike[],
  from: string,
  to: string,
  parts: { exitPart?: string; enterPart?: string } = {},
): boolean {
  if (from === to) return true
  const k = endsKey(from, to, parts.exitPart, parts.enterPart)
  return !lines.some(l => endsKey(l.from, l.to, l.props.exitPart, l.props.enterPart) === k)
}

// 形が動いた・大きさが変わったあとの線: 手で直した途中の区間（via）が引けなくなったら消す（端の形が無くなった線は、土台が先に消す）。
// rects は形のつながる範囲、elbow はページの既定が折れ線か。変わらない線はそのまま返す
export function tidyLines<L extends LineLike>(
  lines: readonly L[],
  rects: ReadonlyMap<string, PortArea>,
  elbow: boolean,
): L[] {
  return lines.flatMap(l => {
    const a = lineEndAreaOf(rects, l, "from")
    const b = lineEndAreaOf(rects, l, "to")
    if (!a || !b) return []
    const kept = withoutLostPart(withoutLostOn(l, rects), rects)
    if (kept !== l) return [kept]
    if (!l.props.via) return [l]
    const { exitAt, enterAt, via } = l.props
    const drawn =
      l.from !== l.to &&
      !route({
        a,
        b,
        elbow: (l.props.route ?? (elbow ? "elbow" : "straight")) === "elbow",
        via,
        obstacles: [],
        margin: BEND_MARGIN,
        exitAt: endAtOf(a, kept.props.exitPart, exitAt ?? null, b),
        enterAt: endAtOf(b, kept.props.enterPart, enterAt ?? null, a),
        aVertex: a.midpoints ?? false,
        bVertex: b.midpoints ?? false,
      }).fix.clearVia
    if (drawn) return [l]
    const { via: _, ...props } = l.props
    return [{ ...l, props }]
  })
}

// ピクトを持たなくなった形（字を中に戻した形）の端の、つながる所を外す。全体につないでいた端は、ふちの割合が別の所を指すので固定も外す
function withoutLostOn<L extends LineLike>(l: L, rects: ReadonlyMap<string, PortArea>): L {
  const { exit: exitLost, enter: enterLost } = endsOnWithoutFigure(l, rects)
  if (!exitLost && !enterLost) return l
  const props = { ...l.props }
  if (exitLost) {
    if (props.exitOn === "whole") delete props.exitAt
    delete props.exitOn
  }
  if (enterLost) {
    if (props.enterOn === "whole") delete props.enterAt
    delete props.enterOn
  }
  delete props.via
  return { ...l, props }
}

// 形 id に無い接点パートを指す端（中身を消した・中身を持たない形につなぎ替えた）
export function lostParts(l: LineLike, areas: ReadonlyMap<string, PortArea>): { exit: boolean; enter: boolean } {
  const has = (id: string, part: string) => areas.get(id)?.parts?.some(p => p.id === part) ?? false
  return {
    exit: l.props.exitPart !== undefined && !has(l.from, l.props.exitPart),
    enter: l.props.enterPart !== undefined && !has(l.to, l.props.enterPart),
  }
}

// 指す中身が無くなった端の、接点パートを外す（その端は形そのものにつながる）。手で直した途中の区間も外す
function withoutLostPart<L extends LineLike>(l: L, rects: ReadonlyMap<string, PortArea>): L {
  const lost = lostParts(l, rects)
  if (!lost.exit && !lost.enter) return l
  const props = { ...l.props }
  if (lost.exit) delete props.exitPart
  if (lost.enter) delete props.enterPart
  delete props.via
  return { ...l, props }
}

// 形を並べ直したあとの線: 端の固定（exitAt・enterAt・exitOn・enterOn）と手で直した途中の区間（via）を外し、並べ直した位置での一番よい形で描かせる。
// ends が偽なら、端の固定（形の縁の上の位置なので形についていく）は残し、途中の区間（紙の上の位置）だけを外す。外すものの無い線はそのまま返す
export function unpinLines<L extends LineLike>(lines: readonly L[], ends = true): L[] {
  return lines.map(l => {
    if (!ends) {
      if (l.props.via === undefined) return l
      const { via, ...props } = l.props
      return { ...l, props }
    }
    const { exitAt, enterAt, exitOn, enterOn, via, ...props } = l.props
    return exitAt === undefined &&
      enterAt === undefined &&
      exitOn === undefined &&
      enterOn === undefined &&
      via === undefined
      ? l
      : { ...l, props }
  })
}

// 線の関係の決まり: 両端が同じページの、つなげる形（connectable）にあり、同じ端の組（形と接点パート）の線が 2 本無い
export function linesHold(lines: readonly LineLike[], connectable: (id: string) => boolean): boolean {
  const pairs = new Set<string>()
  for (const l of lines) {
    if (!connectable(l.from) || !connectable(l.to)) return false
    if (l.from === l.to) continue
    const k = endsKey(l.from, l.to, l.props.exitPart, l.props.enterPart)
    if (pairs.has(k)) return false
    pairs.add(k)
  }
  return true
}
