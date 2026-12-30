// アンカーの表（id → 要素、フィールド → 字のアンカー）。アンカーを付けた要素は、その id を属性に持つ。
// ブックのデータにも画面の状態にも入れず、描いている間だけ持つ

import { NO_CONTENT } from "../../../core/annotation"
import type { BookOn } from "../../../core/book-annotation"
import type { AnnotatedRecord } from "../../../core/record-annotation"
import { aboutKey, type ScreenAbout } from "../screen-record"
import type { HeldText } from "./anchor-text"
import { type BirdContent, type ScreenNamed, sameContent } from "./bird-range"

// 字のアンカーを知らせた要素は、そのフィールドを属性に持つ（選んだ字から、字のアンカーを探すため）
export const TEXT_ANCHOR_ATTR = "data-anchor-text"

// ステージのアンカーの表: id → 要素、フィールド → 字のアンカーの並び、紙の要素（PAPER）と、変わったときに知らせる先
export interface Anchors {
  addText(field: string, held: HeldText): () => void // 外す関数を返す
  texts(field: string): readonly HeldText[]
  ref(id: string, owner?: AnchorOwner, how?: AnchorHow): AnchorRef // id のアンカーを付ける ref（id・持ち主・付け方ごとに同じ関数なので、付け直しで描き直さない）
  shapeRef(id: string): (el: Element | null) => void // id のアンカーの形の要素を付ける ref
  element(id: string): Element | undefined // 伝言などをそばに出す要素: 付けるときに押した要素、代わりでない要素、代わりの要素の順（描かれていない物は飛ばす）
  onFallback(id: string): boolean // 代わりでない要素も在るのに、伝言などをそばに出す要素が代わりの要素か
  choose(pressed: readonly Anchored[]): void // 付けるときに押した（囲んだ）要素を覚える（同じ物を 2 つ以上囲んだら、どれとも決めない）。前の決まる前の覚えは戻す
  trial(): Trial | undefined // 決まる前の覚え（choose してから settle するまで）
  settle(trial: Trial, told: boolean): void // 決まる前の覚え trial を、付けたなら（told）そのままにし、付けずに閉じたなら choose の前に戻す（ほかの choose に替わっていれば何もしない）
  record(id: string): AnnotatedRecord | undefined // id のアンカーを付けたときに名指したレコード（無いか、ブックを名指したなら undefined）
  book(id: string): string | undefined // id のアンカーを付けたときに名指したブックかブックの外のバインダ（無いか、レコードを名指したなら undefined）
  records(): readonly AnnotatedRecord[] // アンカーが名指しているレコード（同じ物は 1 つ）
  books(): readonly string[] // アンカーが名指しているブック・ブックの外のバインダ（同じ物は 1 つ）
  shape(id: string): Element | undefined
  paperRef(el: Element | null): void // 紙の面の要素を付ける ref
  paper(): Element | undefined
  regionRef(name: string, about?: ScreenAbout): RegionRef // 画面区画を名乗る ref（about は画面を名乗る一番外の区画だけ。名前と about ごとに同じ関数）
  regions(): readonly HeldRegion[] // 描いている画面区画
  setContent(name: string, about: ScreenAbout, content: BirdContent): void // 画面を名乗る区画が見せている鳥レンジ表示対象を差し替える（ref は替えない）
  subscribe(listener: () => void): () => void
  snapshot(): number // 変わるたびに増える数
}

// アンカーの付いた物の、id と要素（同じ物を 2 か所に描いていれば、要素で見分ける）
export interface Anchored {
  id: string
  el: Element
}

// 決まる前の覚え: 物の id → choose の前に覚えていた要素
export type Trial = ReadonlyMap<string, Element | undefined>

// アンカーを付ける ref: 付けた要素ごとに、外す関数を返す（同じ鍵の要素がいくつ在っても、外した物だけを外す）
export type AnchorRef = (el: Element | null) => (() => void) | undefined

// アンカーを付けた物の持ち主: レコード（伝言などはレコードに付く）か、ブックかブックの外のバインダ（伝言などはそれに付く）。無ければページの物
export type AnchorOwner = AnnotatedRecord | BookOn
const isBookOwner = (owner: AnchorOwner): owner is BookOn => "book" in owner
const ownerKey = (owner: AnchorOwner | undefined): string =>
  owner === undefined ? "" : isBookOwner(owner) ? `book\n${owner.book}` : `${owner.subject}\n${owner.id}`

// 画面区画を名乗る ref: 付けた要素ごとに、外す関数を返す（null で呼べば、この ref を付けた要素を全部外す）
export type RegionRef = (el: Element | null) => (() => void) | undefined

// 描いている画面区画: 名前と要素と、画面を名乗る区画なら、その画面と今見せている鳥レンジ表示対象
export interface HeldRegion {
  name: string
  el: Element
  screen?: ScreenNamed
}

// drawn は、要素が描かれているかを答える関数（画面の要素を読むので、呼ぶ側が渡す）
export function newAnchors(drawn: (el: Element) => boolean = () => true): Anchors {
  const regions = new Map<Element, { name: string; el: Element; about?: ScreenAbout; key: string }>()
  const contents = new Map<string, BirdContent>()
  const regionRefs = new Map<string, RegionRef>()
  const elements = new Map<string, Element[]>()
  const owners = new Map<string, AnchorOwner>()
  const fallbacks = new Map<string, Element[]>() // 代わりのアンカー（AnchorHow の rank が FALLBACK）の要素
  const chosen = new Map<string, Element>() // 付けるときに押した要素
  let trial: Trial | undefined // 決まる前の覚え
  const shapes = new Map<string, Element>()
  const refs = new Map<string, AnchorRef>()
  const shapeRefs = new Map<string, (el: Element | null) => void>()
  const texts = new Map<string, readonly HeldText[]>()
  let paper: Element | undefined
  const listeners = new Set<() => void>()
  let version = 0
  const changed = () => {
    version++
    for (const l of listeners) l()
  }
  // id の物の要素を、伝言などをそばに出す順に並べた物
  const inOrder = (id: string): readonly Element[] => {
    const picked = chosen.get(id)
    return [...(picked ? [picked] : []), ...(elements.get(id) ?? []), ...(fallbacks.get(id) ?? [])]
  }
  const elementOf = (id: string): Element | undefined => {
    const all = inOrder(id)
    return all.length > 1 ? (all.find(drawn) ?? all[0]) : all[0]
  }
  const takeBack = () => {
    if (!trial) return
    for (const [id, el] of trial)
      if (el && inOrder(id).includes(el)) chosen.set(id, el)
      else chosen.delete(id)
    trial = undefined
    changed()
  }
  return {
    addText: (field, held) => {
      texts.set(field, [...(texts.get(field) ?? []), held])
      held.el.setAttribute(TEXT_ANCHOR_ATTR, field)
      changed()
      return () => {
        texts.set(
          field,
          (texts.get(field) ?? []).filter(h => h !== held),
        )
        if (!(texts.get(field) ?? []).some(h => h.el === held.el)) held.el.removeAttribute(TEXT_ANCHOR_ATTR)
        changed()
      }
    },
    texts: field => texts.get(field) ?? [],
    ref: (id, owner, how) => {
      const key = `${id}\n${ownerKey(owner)}\n${how?.inBox ?? ""}\n${how?.rank ?? ""}`
      let r = refs.get(key)
      if (!r) {
        // 同じ鍵で描いている要素（同じ物の行が 2 つ在るときなど）。外すのは要素ごと
        const held = new Set<Element>()
        const table = how?.rank === FALLBACK ? fallbacks : elements
        const leave = (el: Element) => {
          held.delete(el)
          // 外した要素（描いたまま隠した中身の物など）は、押した物や四角で囲んだ物としても拾わない
          el.removeAttribute(ANCHOR_ATTR)
          el.removeAttribute(NOT_IN_BOX_ATTR)
          const rest = (table.get(id) ?? []).filter(e => e !== el)
          if (rest.length > 0) table.set(id, rest)
          else table.delete(id)
          if (chosen.get(id) === el) chosen.delete(id)
          if (!elements.has(id) && !fallbacks.has(id)) owners.delete(id)
          changed()
        }
        r = el => {
          if (!el) {
            for (const e of [...held]) leave(e)
            return
          }
          held.add(el)
          table.set(id, [...(table.get(id) ?? []).filter(e => e !== el), el])
          el.setAttribute(ANCHOR_ATTR, id)
          if (how?.inBox === NOT_IN_BOX) el.setAttribute(NOT_IN_BOX_ATTR, "")
          if (owner) owners.set(id, owner)
          changed()
          return () => leave(el)
        }
        refs.set(key, r)
      }
      return r
    },
    shapeRef: id => {
      let r = shapeRefs.get(id)
      if (!r) {
        r = el => {
          if (el) shapes.set(id, el)
          else shapes.delete(id)
          changed()
        }
        shapeRefs.set(id, r)
      }
      return r
    },
    element: elementOf,
    onFallback: id => {
      const el = elementOf(id)
      return el !== undefined && elements.has(id) && (fallbacks.get(id) ?? []).includes(el)
    },
    choose: pressed => {
      takeBack()
      const before = new Map(pressed.map(p => [p.id, chosen.get(p.id)]))
      for (const id of before.keys()) {
        const els = pressed.filter(p => p.id === id)
        if (els.length === 1 && els[0]) chosen.set(id, els[0].el)
        else chosen.delete(id)
      }
      trial = before
      changed()
    },
    trial: () => trial,
    settle: (of, told) => {
      if (of !== trial) return
      if (told) trial = undefined
      else takeBack()
    },
    record: id => {
      const owner = owners.get(id)
      return owner && !isBookOwner(owner) ? owner : undefined
    },
    book: id => {
      const owner = owners.get(id)
      return owner && isBookOwner(owner) ? owner.book : undefined
    },
    records: () => {
      const seen = new Map<string, AnnotatedRecord>()
      for (const r of owners.values()) if (!isBookOwner(r)) seen.set(`${r.subject}\n${r.id}`, r)
      return [...seen.values()]
    },
    books: () => [...new Set([...owners.values()].flatMap(o => (isBookOwner(o) ? [o.book] : [])))],
    shape: id => shapes.get(id),
    paperRef: el => {
      paper = el ?? undefined
      changed()
    },
    paper: () => paper,
    regionRef: (name, about) => {
      const key = `${name}\n${about ? aboutKey(about) : ""}`
      let r = regionRefs.get(key)
      if (!r) {
        // 同じ ref を 2 つの要素に付けても（スクリーンとダイアログの中に同じビューを描くなど）、要素ごとに名乗り、要素ごとに外す。
        // null で呼ばれれば（返した外す関数を使わずに束ねた ref）、この ref を付けた要素を全部外す
        const held = new Set<Element>()
        const leave = (el: Element) => {
          held.delete(el)
          el.removeAttribute(REGION_ATTR)
          regions.delete(el)
          changed()
        }
        r = el => {
          if (!el) {
            for (const e of [...held]) leave(e)
            return undefined
          }
          held.add(el)
          el.setAttribute(REGION_ATTR, name)
          regions.set(el, { name, el, key, ...(about ? { about } : {}) })
          changed()
          return () => leave(el)
        }
        regionRefs.set(key, r)
      }
      return r
    },
    regions: () =>
      [...regions.values()].map(({ name, el, about, key }) =>
        about ? { name, el, screen: { about, content: contents.get(key) ?? NO_CONTENT } } : { name, el },
      ),
    setContent: (name, about, content) => {
      const key = `${name}\n${aboutKey(about)}`
      const now = contents.get(key)
      if (now !== undefined && sameContent(now, content)) return
      contents.set(key, content)
      changed()
    },
    subscribe: listener => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    snapshot: () => version,
  }
}

// アンカーを付けた要素は、その id を属性に持つ（押された要素から、アンカーの付いた物を探すため）
export const ANCHOR_ATTR = "data-anchor"
// 画面区画を名乗った要素は、その名前を属性に持つ（囲んだ四角を含む区画を探すため）
export const REGION_ATTR = "data-screen-region"
// 四角で囲んでも拾わないアンカーの要素の印
export const NOT_IN_BOX_ATTR = "data-anchor-not-in-box"

// アンカーの付け方: inBox が NOT_IN_BOX なら、鳥ツールで四角で囲んでも拾わない（押して 1 つずつ付ける）。
// rank が FALLBACK なら代わりのアンカー: 伝言などは、それを押して付けたときと、同じ id のほかのアンカーが無いときに、そばに出す（書庫のツリーの行など）
export const NOT_IN_BOX = "not-in-box"
export const FALLBACK = "fallback"
export interface AnchorHow {
  inBox?: typeof NOT_IN_BOX
  rank?: typeof FALLBACK
}
// 代わりのアンカーの付け方
export const AS_FALLBACK: AnchorHow = { rank: FALLBACK }

export const noSubscribe = () => () => {}
export const zero = () => 0
