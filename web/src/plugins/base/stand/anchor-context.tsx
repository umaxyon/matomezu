// アンカーの文脈: ビューは、id を持つ物（アイテム・リストの行・節・ディレクトリの行など）を描く要素に、その id のアンカーを付ける（useAnchorRef）。
// 描いた字は、ページの今の字と違うことがある（読み直しを待つ間・書いている途中など）。位置はここで、今の字と描いた字の違いで写して照らす（選んだ字が今の字に無ければ、選べない）。
// 字のアンカーは 1 つのフィールドにいくつもあってよく、立て方を名乗る: いつも立てる（always）か、乗せている間だけ立てる（hover）。
// スパン（ページのフィールドの字の所）に結び付く物のためには、ビューが字を描く要素を字のアンカーとして知らせる（useAnchorTextRef。描いた字と、その字の位置のスパン ⇔ Range の引き方）。
// アンカーの表は開いた所（ステージか、道具を使うスクリーン）ごとに 1 つで、ステージのビューか、スクリーンを描く所が渡す。
// スクリーンでは、物を見せるのは中のスクロールで（紙をずらさない）、見せてと頼む口は無い

import {
  createContext,
  type ReactNode,
  type RefObject,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react"
import { NO_CONTENT, textField } from "../../../core/annotation"
import type { Rect } from "../../../core/geom"
import type { AnnotatedRecord } from "../../../core/record-annotation"
import { NO_PAGE, NO_STAGE } from "../../../core/stage"
import { GONE, type TextSpan } from "../../../core/text-span"
import type { OpenedPlace } from "../../../store/dialogs"
import { useActions, usePage } from "../../../ui/view-hooks"
import { aboutKey, type ScreenAbout } from "../screen-record"
import { useFrameShown } from "../utils/frame-shown"
import { closestOut } from "../utils/iframes"
import {
  measureIn,
  onKey,
  type Place,
  placeOf,
  type StandContext,
  type StandOn,
  scrollToRange,
  viewOf,
} from "./anchor-find"
import {
  ANCHOR_ATTR,
  type Anchored,
  type AnchorHow,
  type AnchorOwner,
  type AnchorRef,
  type Anchors,
  type HeldRegion,
  newAnchors,
  noSubscribe,
  type RegionRef,
  TEXT_ANCHOR_ATTR,
  type Trial,
  zero,
} from "./anchor-table"
import { type AnchorText, heldText, NO_SPAN } from "./anchor-text"
import type { BirdContent } from "./bird-range"
import { newGathered } from "./gathered-table"
import { glidePan } from "./glide-pan"
import { useClearRevealRequest, useRevealRequest } from "./reveal-request"
import { revealAround, useRevealable } from "./revealable"
import { revealShift } from "./stand-place"

// 要素が描かれているか（display: none の中では、四角が無い）
const isDrawn = (el: Element) => el.getClientRects().length > 0

const NO_REGION_REF: RegionRef = () => undefined

const Context = createContext<StandContext | null>(null)

// アンカーの表の文脈（アンカーの表の外なら null）
export const useStandContext = (): StandContext | null => useContext(Context)

// ステージのビューが開いたブックのレイヤーを、スクリーンを描く所が道具を使うスクリーンとそのレイヤーを、ダイアログの枠がダイアログの中身とそのレイヤーを包む
// （place は開いた所。ダイアログの枠と道具を使うスクリーンは、中身を描く表示領域の要素 frame も渡す）
export function AnchorsProvider({
  place,
  frame,
  children,
}: {
  place: OpenedPlace
  frame?: RefObject<HTMLElement | null>
  children: ReactNode
}) {
  const anchors = useMemo(() => newAnchors(isDrawn), [])
  const gathered = useMemo(newGathered, [])
  const [layer, setLayer] = useState<HTMLDivElement | null>(null)
  const { stage, screen } = place
  const value = useMemo(
    () => ({ place: { stage, screen }, frame, anchors, gathered, layer, setLayer }),
    [stage, screen, frame, anchors, gathered, layer],
  )
  return (
    <Context.Provider value={value}>
      {children}
      {stage !== NO_STAGE && frame === undefined && <RevealRequested ctx={value} />}
    </Context.Provider>
  )
}

// アンカーの表の開いた所（アンカーの表の外なら null）
export function useAnchorsPlace(): OpenedPlace | null {
  return useContext(Context)?.place ?? null
}

// 物を描く所がアンカーを知らせる先のアンカーの表（表の外と、枠が描いたまま隠している中身の中では undefined で、知らせない。
// 隠した中身の物も大きさを持ったまま後ろに描かれているので、知らせるとスタンドが見えている中身の上に立つ。
// 隠れていた中身が見えるようになれば ref が替わって知らせ、隠れれば ref が替わって外す）
function useDrawnAnchors(): Anchors | undefined {
  const anchors = useContext(Context)?.anchors
  return useFrameShown() ? anchors : undefined
}

// 行の並びのような、アンカーを付けた物をスクロールで見せる要素に付ける ref。その要素を Revealable として名乗り、
// 頼まれた id のアンカーの物を、その要素のスクロールで見える所へ動かす（中の物のスタンドは、見える所の外では隠れ、四角で囲んでも拾わない）。
// region を渡すと、その要素は region の名前の画面区画も名乗る（鳥ツールで囲んだ所が中身と一緒にスクロールする。名前は kit.name で頭を付け、版をまたいで変えない）
export function useAnchorsScroll(region?: string): (el: Element | null) => (() => void) | undefined {
  const box = useRef<Element | null>(null)
  const anchors = useDrawnAnchors()
  const regionRef = region !== undefined ? anchors?.regionRef(region) : undefined
  const revealable = useRevealable({
    reveal: id => {
      const held = anchors?.element(id)
      const at =
        held && box.current?.contains(held) ? held : box.current?.querySelector(`[${ANCHOR_ATTR}="${CSS.escape(id)}"]`)
      at?.scrollIntoView({ block: "nearest", inline: "nearest" })
    },
  })
  return useCallback(
    (el: Element | null) => {
      box.current = el
      revealable(el)
      if (!el || !regionRef) return undefined
      // 外す関数を返すと、外すときに null で呼ばれないので、ここで外す
      const leave = regionRef(el)
      return () => {
        leave?.()
        box.current = null
        revealable(null)
      }
    },
    [revealable, regionRef],
  )
}

// id のアンカーを付ける ref を返す関数（アンカーの表の外と、枠が描いたまま隠している中身の中では何もしない）。owner にレコードを渡すと、その物はそのレコードの物（伝言などはレコードに付く。
// id はそのレコードの種類の対象の定義が、アノテーションを付けられる物として答える id）。ブック（{ book }）を渡すと、その物はそのブックかブックの外のバインダそれ自身（id はその id）。
// 渡さなければ、ページの物。how は付け方（AnchorHow）
const NO_REF: AnchorRef = () => undefined
export function useAnchorRef(): (id: string, owner?: AnchorOwner, how?: AnchorHow) => AnchorRef {
  const anchors = useDrawnAnchors()
  return useCallback(
    (id: string, owner?: AnchorOwner, how?: AnchorHow) => (anchors ? anchors.ref(id, owner, how) : NO_REF),
    [anchors],
  )
}

// 付けるときに押した（囲んだ）要素を覚える関数（アンカーの表の外では何もしない）
export function useChooseAnchors(): (pressed: readonly Anchored[]) => void {
  const anchors = useContext(Context)?.anchors
  return useCallback((pressed: readonly Anchored[]) => anchors?.choose(pressed), [anchors])
}

// 新しく付ける物を書く所が呼ぶ: 書いている物 writing が替わるか閉じたら、付けた物が増えていれば押した要素の覚えをそのままにし、増えていなければ押す前に戻す。
// told は、付いている物の id を読む関数
export function useSettleAnchors(writing: unknown, told: () => readonly string[]): void {
  const anchors = useContext(Context)?.anchors
  const readTold = useRef(told)
  readTold.current = told
  const open = useRef<Trial | undefined>(undefined)
  // biome-ignore lint/correctness/useExhaustiveDependencies: 書いている物（writing）が替わるたびに、決まる前の覚えを取り直す
  useEffect(() => {
    const trial = anchors?.trial()
    if (!anchors || !trial) return
    const read = readTold.current
    const had = new Set(read())
    open.current = trial
    return () => {
      open.current = undefined
      // StrictMode の付け直しでは閉じていないので、付け直しが済んでから見る
      queueMicrotask(() => {
        if (open.current !== trial)
          anchors.settle(
            trial,
            read().some(id => !had.has(id)),
          )
      })
    }
  }, [anchors, writing])
}

// id の物の伝言などが、代わりでない要素も在るのに、代わりのアンカーのそばに出ているか（アンカーと窓の大きさが変わると見直す）
export function useOnFallback(id: string): boolean {
  const anchors = useContext(Context)?.anchors
  const subscribe = useCallback(
    (again: () => void) => {
      const leave = anchors?.subscribe(again)
      window.addEventListener("resize", again)
      return () => {
        leave?.()
        window.removeEventListener("resize", again)
      }
    },
    [anchors],
  )
  return useSyncExternalStore(subscribe, () => anchors?.onFallback(id) === true)
}

// 描いている所のアンカーを付けたときに名指したレコードを引く関数（アンカーが無いか、レコードを名指していなければ undefined）
export function useAnchorRecordOf(): (id: string) => AnnotatedRecord | undefined {
  const anchors = useContext(Context)?.anchors
  return useCallback((id: string) => anchors?.record(id), [anchors])
}

// 描いている所のアンカーを付けたときに名指したブックかブックの外のバインダを引く関数（アンカーが無いか、ブックを名指していなければ undefined）
export function useAnchorBookOf(): (id: string) => string | undefined {
  const anchors = useContext(Context)?.anchors
  return useCallback((id: string) => anchors?.book(id), [anchors])
}

// 描いている所のアンカーが名指しているブック・ブックの外のバインダ（同じ物は 1 つ。アンカーが変わると描き直す）
export function useAnchoredBooks(): readonly string[] {
  const anchors = useContext(Context)?.anchors
  const version = useSyncExternalStore(anchors?.subscribe ?? noSubscribe, anchors?.snapshot ?? zero)
  const key = useMemo(() => (version >= 0 && anchors ? [...anchors.books()].sort().join("\n") : ""), [anchors, version])
  return useMemo(() => (key === "" ? [] : key.split("\n")), [key])
}

// 描いている所のアンカーが名指しているレコード（同じ物は 1 つ。アンカーが変わると描き直す）
export function useAnchoredRecords(): readonly AnnotatedRecord[] {
  const anchors = useContext(Context)?.anchors
  const version = useSyncExternalStore(anchors?.subscribe ?? noSubscribe, anchors?.snapshot ?? zero)
  const key = useMemo(
    () =>
      version >= 0 && anchors
        ? anchors
            .records()
            .map(r => `${r.subject}\n${r.id}`)
            .sort()
            .join("\t")
        : "",
    [anchors, version],
  )
  return useMemo(
    () =>
      key === ""
        ? []
        : key.split("\t").map(k => {
            const [subject = "", id = ""] = k.split("\n")
            return { subject, id }
          }),
    [key],
  )
}

// id のアンカーの形の要素（SVG の polyline）を付ける ref を返す関数。要素の点が、その物の形（アンカーを 1 つだけ指すスタンドが useStandShape で受け取る）
export function useAnchorShapeRef(): (id: string) => (el: Element | null) => void {
  const anchors = useDrawnAnchors()
  return useCallback((id: string) => (anchors ? anchors.shapeRef(id) : NO_REF), [anchors])
}

// 画面区画を名乗る ref（name は kit.name で頭を付けた名前。データに残るので版をまたいで変えない。アンカーの表の外と、枠が隠している中身の中では何もしない）。
// 囲んだ四角は、四角を丸ごと含む一番内の区画の中身に対する割合で持つので、スクロールする中身の箱に付ける
export function useScreenRegionRef(name: string): RegionRef {
  return useDrawnAnchors()?.regionRef(name) ?? NO_REGION_REF
}
// 画面を名乗る一番外の画面区画の ref（about はスクリーンかダイアログの定義）。区画の名前はデータに残り AI にも見えるので、版をまたいで変えない。
// 名前の決まり: スクリーンやダイアログの枠が名乗るなら、渡さずに about から作る（screen:<id>・dialog:<id>）。ほかのスクリーンの中にも描くビュー（書庫・郵便箱）は、
// kit.name で頭を付けたビューの名前を渡し、どこに描いても同じ名前と about で名乗る（枠と同じ名前にすると、道具を使うスクリーンの中で同じ名前の区画が入れ子になり、囲んだ所を描けない）。
// 囲んだ所は、四角を含む一番内の、画面を名乗る区画までで持つ
// content は、その画面が今見せている鳥レンジ表示対象（変わっても ref は替えず、区画の持つ値だけを差し替える）
export function useScreenRootRegionRef(
  about: ScreenAbout,
  { name = aboutKey(about), content = NO_CONTENT }: { name?: string; content?: BirdContent } = {},
): RegionRef {
  const anchors = useDrawnAnchors()
  const contentKey = typeof content === "string" ? content : `${content.kind}\n${content.id}\n${content.page ?? ""}`
  // biome-ignore lint/correctness/useExhaustiveDependencies: 鳥レンジ表示対象は値（contentKey）で比べる
  useLayoutEffect(() => anchors?.setContent(name, about, content), [anchors, name, about.kind, about.id, contentKey])
  return anchors?.regionRef(name, about) ?? NO_REGION_REF
}
// 描いている所の画面区画（区画が変わると描き直す）
export function useHeldRegions(): readonly HeldRegion[] {
  const anchors = useContext(Context)?.anchors
  const version = useSyncExternalStore(anchors?.subscribe ?? noSubscribe, anchors?.snapshot ?? zero)
  return useMemo(() => (version >= 0 && anchors ? anchors.regions() : []), [anchors, version])
}

// 紙の面の要素を付ける ref（スタンドと枠を PAPER に立てる。アンカーの表の外では何もしない）
export function usePaperRef(): (el: Element | null) => void {
  return useDrawnAnchors()?.paperRef ?? NO_REF
}

// 描いているページのフィールド field の字を描くビューが、字のアンカー drawn を知らせる。返した ref を字を描く要素に付ける
// （描いている間。drawn かページの字が替われば知らせ直し、スタンドは測り直す）
export function useAnchorTextRef(field: string, drawn: AnchorText): (el: Element | null) => void {
  const anchors = useDrawnAnchors()
  const page = usePage()
  const now = page === NO_PAGE ? drawn.text : textField(page, field)
  const [el, setEl] = useState<Element | null>(null)
  useLayoutEffect(() => {
    if (!anchors || !el) return
    return anchors.addText(field, heldText(el, drawn, now))
  }, [anchors, field, el, drawn, now])
  return setEl
}

// 選んだ字の Range を、スパンにする関数（字のアンカーの中の字でなければ null）
export function useSpanOfRange(): (range: Range) => TextSpan | null {
  const anchors = useContext(Context)?.anchors
  return useCallback(
    (range: Range) => {
      const el = closestOut(range.commonAncestorContainer, `[${TEXT_ANCHOR_ATTR}]`)
      const field = el?.getAttribute(TEXT_ANCHOR_ATTR)
      const held = field ? anchors?.texts(field).find(h => h.el === el) : undefined
      const drawn = held ? held.spanOf(range) : NO_SPAN
      const span = held && drawn !== NO_SPAN ? held.toNow(drawn) : GONE
      return span === GONE ? null : span
    },
    [anchors],
  )
}

// 要素 el が、字のアンカーの中か（字のアンカーが枠なら、枠の文書の中も）
export const inAnchorText = (el: Element): boolean => closestOut(el, `[${TEXT_ANCHOR_ATTR}]`) !== null

// ステージのアンカーの表 ctx で、立てる先 ids（アンカーの物か紙）を見せる: 物を囲む Revealable に頼んでから、紙をなめらかにずらして物を表示領域の真ん中へ動かす
// （倍率は変えない。紙の端で、ずらせる所まで）。どれも描かれていなければ何もせず false
export function showAnchors(
  ctx: StandContext,
  ids: readonly StandOn[],
  panStageBy: (dx: number, dy: number) => void,
): boolean {
  const layer = ctx.layer
  const view = viewOf(ctx)
  if (!layer || !view) return false
  for (const id of ids) scrollToRange(ctx.anchors, id, view)
  const found = ids.flatMap(anchor => {
    const place = placeOf(ctx.anchors, anchor)
    return place ? [{ place, id: onKey(anchor) }] : []
  })
  const now = revealedRect(layer, view, found)
  if (!now) return false
  const by = revealShift(now, { w: layer.clientWidth, h: layer.clientHeight })
  glidePan((dx, dy) => panStageBy(dx, dy), by.x, by.y)
  return true
}

// 見せてと頼まれた物（ステージごとのプラグイン状態の revealing。郵便の行き先を開いたときなど）を、描かれたら見せて、頼みを消す（ほかのページを開いたあとは、描かれるのを待つ）
function RevealRequested({ ctx }: { ctx: StandContext }) {
  const ids = useRevealRequest(ctx.place.stage)
  const clear = useClearRevealRequest()
  const { panStageBy } = useActions()
  const version = useSyncExternalStore(ctx.anchors.subscribe, ctx.anchors.snapshot)
  // biome-ignore lint/correctness/useExhaustiveDependencies: アンカーが描かれるたび（version）に見直す
  useEffect(() => {
    if (ids && showAnchors(ctx, ids, panStageBy)) clear(ctx.place.stage)
  }, [ids, ctx, panStageBy, clear, version])
  return null
}

// 物を描いた所 found（描いた所とアンカーの id）を、ステージの表示領域 view の中で囲む Revealable に見えるようにと頼んでから、まとめて囲む四角（base の左上から。無ければ null）
function revealedRect(base: Element, view: Element, found: readonly { place: Place; id: string }[]): Rect | null {
  for (const { place, id } of found) revealAround(place.el, view, id)
  return (
    measureIn(
      base,
      found.map(f => f.place),
    )?.rect ?? null
  )
}
