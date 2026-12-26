// 入力補助パネル: 入力Form（TextField・TextArea・RichInput）に、プラグインが補助（絵文字のパネルなど）と入力サジェスト（: の入力サジェストなど）を足す定義と、入力Form の側でそれを描くフック。
// 補助は、焦点がある間のボタン（TextField・TextArea の右の端と、装飾のボックス）か、補助を足すプラグインのコマンド（textAssistCommand で作り、キーを結ぶ）で開き、入力Form の下にポップオーバーで出す。
// 開いている補助は base のプラグイン状態 text-assist（窓に 1 つ）。入力サジェストは、打つたびに、書いている所の前の字を、置いた順に聞き、最初に返した物を書いている所のすぐ下に出す。
// 焦点が入力Form から補助（ボタンの並び・パネル・入力サジェスト。どれもその入力Form の物と名乗る）へ移っても、入力Form を離れたと扱わない。
// 入力サジェストを出している間の ↑・↓・Enter・Tab・Escape は、入力Form が直に受ける（キーバインドに渡さない）。日本語の変換中のキーは見ない
import {
  type FocusEvent,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
  type SyntheticEvent,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react"
import { createPortal } from "react-dom"
import type { MessageKey } from "../../../core/catalog"
import { NO_STATE } from "../../../core/def/plugin-state"
import { useMessages } from "../../../ui/i18n"
import { defineWidget } from "../../../ui/layout"
import { usePluginState, useResetPluginState, useSetPluginState } from "../../../ui/plugin-state-hooks"
import { PluginViewBoundary } from "../../../ui/plugin-view-boundary"
import { useSlotWidgetIds } from "../../../ui/Slot"
import { useUiCatalog } from "../../../ui/store-context"
import { kit } from "../kit"
import { FLOATING_WINDOW } from "../utils/floating"
import { layerOf, useLayerOrigin } from "../utils/layer"
import { type PlaceInSlot, placeIn } from "../utils/place-in"
import { useCloseWhenScrolledOut } from "../utils/scroll-clip"
import { bindAssistArea, staysWithTarget } from "../utils/text-assist-area"
import { usePlacedBubble } from "../utils/use-placed-bubble"
import styles from "./assist.module.css"
import { TEXT_ASSISTS, TEXT_SUGGESTERS } from "./assist-slots"
import { TEXT_ASSIST_STATE } from "./assist-state"
import type { TextTarget } from "./focus"

// 補助のパネルが受け取る物: 字を挿す入力Form と、閉じる関数
export interface TextAssistPanelProps {
  target: TextTarget
  close: () => void
}
// 補助 1 つ: ボタンの名前（文言の鍵）・絵・パネル。絵を currentColor で描くと、ボタンの文字の色に合う
export interface TextAssist {
  title: MessageKey
  Icon: () => ReactNode
  Panel: (props: TextAssistPanelProps) => ReactNode
}

// 入力サジェストが無いときの値
export const NO_SUGGESTIONS: unique symbol = Symbol("no suggestions")
// 入力サジェストの 1 行: 挿す字 text と、並びに出す物 label
export interface Suggestion {
  id: string
  text: string
  label: ReactNode
}
// 入力サジェスト: 選んだら、書いている所の前の replaces（: と名前の頭など）を、選んだ行の字に置き換え、chosen にその行を知らせる（最近使った物に足す、など。要らなければ何もしない関数）
export interface Suggestions {
  replaces: string
  items: readonly Suggestion[]
  chosen: (item: Suggestion) => void
}
// 書いている所の前の字 before から、入力サジェストを返す関数
type Suggest = (before: string) => Suggestions | typeof NO_SUGGESTIONS
// 入力サジェストを出す物: 入力サジェストを返す関数を返すフック。返す関数は、答えが変わり得るときだけ替える
// （替わったら、焦点を得てから最後に聞いた所で何も出せなかったときだけ、そこで聞き直す。表を読み終えた、など）
export interface TextSuggester {
  useSuggest: () => Suggest
}

// 入力補助パネル（スロット text-assists に置く）
export const defineTextAssist = <const Id extends string>(def: { id: Id; place?: PlaceInSlot } & TextAssist) =>
  defineWidget({
    id: def.id,
    slots: [TEXT_ASSISTS],
    ...(def.place ? { place: placeIn(TEXT_ASSISTS, def.place) } : {}),
    textAssist: { title: def.title, Icon: def.Icon, Panel: def.Panel },
    view: () => null,
  })

// 入力サジェストを出す物（スロット text-suggesters に置く）
export const defineTextSuggester = <const Id extends string>(def: { id: Id; place?: PlaceInSlot } & TextSuggester) =>
  defineWidget({
    id: def.id,
    slots: [TEXT_SUGGESTERS],
    ...(def.place ? { place: placeIn(TEXT_SUGGESTERS, def.place) } : {}),
    textSuggester: { useSuggest: def.useSuggest },
    view: () => null,
  })

// 入力サジェストに出す行の数の上限
const SUGGESTIONS_MAX = 6

interface Shown extends Suggestions {
  at: DOMRect
  index: number
  before: string // 聞いたときの前の字
  from: string // 返した入力サジェスト（スロット text-suggesters に置いた物の id）
}

// 入力Form の側で補助を描くフック。target は補助から見た入力Form（まだ描いていなければ null）。焦点の受け渡しもここで持つ:
// 入力Form は焦点の知らせを onFocus・onBlur に渡し、呼ぶ側のハンドラ given は、焦点が入力Form と補助（名乗った所。text-target.tsx）の外へ移ったときにだけ呼ぶ
// （補助へ移って戻っても呼ばない。補助から外へ移ったら、そこで onBlur を呼んで補助を閉じる）。
// buttons は補助を開くボタンの並び（呼ぶ側が焦点のある間に置く）、overlay は開いた補助と入力サジェスト（窓の上に重ねる。呼ぶ側は描く物のどこかに置く）。
// 呼ぶ側は、打つたびに refresh を、書く所を動かしうるとき（keyup・pointerup）に onCaret を、キーを押したら onKeyDown（受けたら true）を呼ぶ。
// disabled（入力Form が書けない）になったら、開いていた補助と入力サジェストを閉じる
export function useTextAssist<E extends Element>(
  target: TextTarget | null,
  given: { onFocus?: (e: FocusEvent<E>) => void; onBlur?: (e: FocusEvent<E>) => void },
  disabled = false,
): {
  focused: boolean
  buttons: ReactNode
  count: number // 補助を開くボタンの数
  overlay: ReactNode
  refresh: () => void
  onCaret: () => void
  onKeyDown: (e: ReactKeyboardEvent) => boolean
  onFocus: (e: FocusEvent<E>) => void
  onBlur: (e: FocusEvent<E>) => void
} {
  const t = useMessages(kit)
  const assists = useAssists()
  const opened = usePluginState(kit, TEXT_ASSIST_STATE)
  const reset = useResetPluginState(kit, TEXT_ASSIST_STATE)
  const suggests = useRef(new Map<string, Suggest>())
  const [shown, setShown] = useState<Shown | null>(null)
  const [focused, setFocused] = useState(false)
  const asked = useRef<{ before: string; found: boolean } | null>(null) // 焦点を得てから最後に聞いた前の字と、出せたか
  const deferred = useRef<FocusEvent<E> | null>(null) // 補助へ移ったので呼ばなかった onBlur の知らせ
  const handlers = useRef(given)
  handlers.current = given
  const key = target?.key
  const openHere = opened !== NO_STATE && opened.field === key ? assists.find(a => a.id === opened.assist) : undefined

  // 入力Form が消えたら、開いていた補助を閉じる
  const openNow = useRef(openHere !== undefined)
  openNow.current = openHere !== undefined
  useEffect(
    () => () => {
      if (openNow.current) reset()
    },
    [reset],
  )

  // 入力Form と補助の外へ焦点が移った（補助を閉じ、呼ばなかった onBlur があれば呼ぶ）
  const leave = (e: FocusEvent<E> | null) => {
    setFocused(false)
    setShown(null)
    asked.current = null
    if (openNow.current) reset()
    const blurred = e ?? deferred.current
    deferred.current = null
    if (blurred) handlers.current.onBlur?.(blurred)
  }
  const onFocus = (e: FocusEvent<E>) => {
    setFocused(true)
    // 補助から戻ったときは、離れていないので知らせない
    if (deferred.current) {
      deferred.current = null
      return
    }
    handlers.current.onFocus?.(e)
  }
  const onBlur = (e: FocusEvent<E>) => {
    if (key !== undefined && staysWithTarget(key, e.relatedTarget)) {
      deferred.current = e
      return
    }
    leave(e)
  }
  // 補助（名乗った所）の中から、入力Form と補助の外へ焦点が移ったら離れる。何も焦点を受けない所を押したときは、移る先が無い（null）
  const away = useRef((_next: EventTarget | null) => {})
  away.current = next => {
    const inside = target?.element.contains(next as Node | null) || (key !== undefined && staysWithTarget(key, next))
    if (target && !inside) leave(null)
  }
  useEffect(() => {
    if (!focused || key === undefined) return
    const out = (e: globalThis.FocusEvent) => {
      if (staysWithTarget(key, e.target)) away.current(e.relatedTarget)
    }
    document.addEventListener("focusout", out, true)
    return () => document.removeEventListener("focusout", out, true)
  }, [focused, key])

  const close = () => {
    reset()
    target?.element.focus()
  }
  const closeNow = useRef(close)
  closeNow.current = close
  useLayoutEffect(() => {
    if (!disabled) return
    setShown(null)
    if (openNow.current) closeNow.current()
  }, [disabled])
  const choose = (s: Shown, item: Suggestion) => {
    setShown(null)
    target?.insert(item.text, s.replaces)
    s.chosen(item)
  }
  const refresh = () => {
    if (!target || disabled) return
    const before = target.before()
    for (const [from, suggest] of suggests.current) {
      const found = suggest(before)
      if (found !== NO_SUGGESTIONS && found.items.length > 0) {
        asked.current = { before, found: true }
        setShown({
          ...found,
          items: found.items.slice(0, SUGGESTIONS_MAX),
          at: target.caretRect(),
          index: 0,
          before,
          from,
        })
        return
      }
    }
    asked.current = { before, found: false }
    setShown(null)
  }
  // 入力サジェストを出す物の返す関数が替わった: 最後に聞いた所から動かず、何も出せなかったなら聞き直す
  const onSuggesterChanged = useRef(() => {})
  onSuggesterChanged.current = () => {
    const last = asked.current
    if (last && !last.found && target && target.before() === last.before) refresh()
  }
  // 書く所が動いたら聞き直す（並びの中で動かしただけなら、前の字は変わらない）
  const onCaret = () => {
    if (shown && target && target.before() !== shown.before) refresh()
  }
  const onKeyDown = (e: ReactKeyboardEvent): boolean => {
    if (!shown || e.nativeEvent.isComposing || e.keyCode === 229) return false
    const move = e.key === "ArrowDown" ? 1 : e.key === "ArrowUp" ? -1 : 0
    const item = shown.items[shown.index]
    if (move !== 0) setShown({ ...shown, index: (shown.index + move + shown.items.length) % shown.items.length })
    else if ((e.key === "Enter" || e.key === "Tab") && item) choose(shown, item)
    else if (e.key === "Escape") setShown(null)
    else return false
    e.preventDefault()
    e.stopPropagation()
    return true
  }

  const buttons = key === undefined ? null : <TextAssistButtons fieldKey={key} />

  const overlay = (
    <>
      {focused ? <SuggesterHooks into={suggests.current} changed={onSuggesterChanged} /> : null}
      {openHere && target ? (
        <AssistPopover
          key={openHere.id}
          label={t(openHere.title)}
          target={target}
          assistKey={openHere.id}
          onClose={close}
        >
          <PluginViewBoundary origin={{ kind: TEXT_ASSISTS, id: openHere.id }} fallback={null}>
            <openHere.Panel target={target} close={close} />
          </PluginViewBoundary>
        </AssistPopover>
      ) : null}
      {shown && target ? (
        <SuggestionList
          target={target}
          shown={shown}
          onPick={item => choose(shown, item)}
          onPoint={index => setShown({ ...shown, index })}
          onClose={() => setShown(null)}
        />
      ) : null}
    </>
  )
  return { focused, buttons, count: assists.length, overlay, refresh, onCaret, onKeyDown, onFocus, onBlur }
}

// 補助を開くボタンの並び（キー fieldKey の入力Form の補助を開け閉めする。押しても入力Form から焦点を外さない）。装飾のボックスも、これを並べる
// lead は、補助が 1 つでもあるときだけ前に置く物（区切りなど）
export function TextAssistButtons({ fieldKey, lead }: { fieldKey: string; lead?: ReactNode }) {
  const t = useMessages(kit)
  const assists = useAssists()
  const opened = usePluginState(kit, TEXT_ASSIST_STATE)
  const open = useSetPluginState(kit, TEXT_ASSIST_STATE)
  const reset = useResetPluginState(kit, TEXT_ASSIST_STATE)
  const openId = opened !== NO_STATE && opened.field === fieldKey ? opened.assist : undefined
  if (assists.length === 0) return null
  return (
    <>
      {lead}
      {assists.map(a => (
        <button
          key={a.id}
          type="button"
          className={styles.button}
          title={t(a.title)}
          aria-label={t(a.title)}
          aria-pressed={openId === a.id}
          onPointerDown={e => e.preventDefault()}
          onMouseDown={e => e.preventDefault()}
          onClick={() => (openId === a.id ? reset() : open({ field: fieldKey, assist: a.id }))}
        >
          <PluginViewBoundary origin={{ kind: TEXT_ASSISTS, id: a.id }} fallback={null}>
            <a.Icon />
          </PluginViewBoundary>
        </button>
      ))}
    </>
  )
}

// スロット text-assists に置かれた補助（置いた順）
function useAssists(): readonly (TextAssist & { id: string })[] {
  const ids = useSlotWidgetIds(TEXT_ASSISTS)
  const { widgets } = useUiCatalog()
  return ids.flatMap(id => {
    const a = widgets.get(id)?.textAssist
    return a ? [{ id, ...a }] : []
  })
}

// スロット text-suggesters に置かれた物の、入力サジェストを返す関数を表 into に集める（フックは置いた物ごとの部品の中で呼ぶ）
// changed は、置いた物の返す関数が替わったときに呼ぶ
function SuggesterHooks({ into, changed }: { into: Map<string, Suggest>; changed: { current: () => void } }) {
  const ids = useSlotWidgetIds(TEXT_SUGGESTERS)
  const { widgets } = useUiCatalog()
  useLayoutEffect(() => {
    for (const id of into.keys()) if (!ids.includes(id)) into.delete(id)
  })
  useLayoutEffect(() => () => into.clear(), [into])
  return ids.map(id => {
    const s = widgets.get(id)?.textSuggester
    return s ? (
      <PluginViewBoundary key={id} origin={{ kind: TEXT_SUGGESTERS, id }} fallback={null}>
        <SuggesterHook id={id} use={s.useSuggest} into={into} changed={changed} />
      </PluginViewBoundary>
    ) : null
  })
}

function SuggesterHook({
  id,
  use,
  into,
  changed,
}: {
  id: string
  use: () => Suggest
  into: Map<string, Suggest>
  changed: { current: () => void }
}) {
  const suggest = use()
  into.set(id, suggest)
  const first = useRef(suggest)
  useLayoutEffect(() => {
    if (suggest !== first.current) changed.current()
  }, [suggest, changed])
  return null
}

// ポップオーバーは portal で描くので、中を押したイベントが React の木で入力Form の側（箱・ステージなど）へ伝わらないように止める
const stopInPortal = (e: SyntheticEvent) => e.stopPropagation()

// 開いた補助: 入力Form の下（入らなければ上）に出す。入力Form がスクロールで隠れたら閉じる。Escape で閉じて入力Form に焦点を戻す（中の物が Escape を受けたら閉じない）。
// 中に焦点があるまま消えるときは、入力Form に焦点を戻す
function AssistPopover({
  label,
  target,
  assistKey,
  onClose,
  children,
}: {
  label: string
  target: TextTarget
  assistKey: string
  onClose: () => void
  children: ReactNode
}) {
  const box = useRef<HTMLDivElement>(null)
  const r = target.element.getBoundingClientRect()
  const placed = usePlacedBubble(box, { x: r.left, y: r.bottom, above: r.top })
  const origin = useLayerOrigin(layerOf(target.element))
  const close = useRef(onClose)
  close.current = onClose
  useCloseWhenScrolledOut(target.element, onClose)
  useLayoutEffect(() => {
    const el = box.current
    if (!el) return
    const unbind = bindAssistArea(el, target.key)
    return () => {
      unbind()
      if (el.contains(document.activeElement)) target.element.focus()
    }
  }, [target])
  return createPortal(
    <div
      ref={box}
      {...FLOATING_WINDOW}
      role="dialog"
      aria-label={label}
      className={styles.popover}
      data-assist={assistKey}
      style={{ left: placed.x - origin.x, top: placed.y - origin.y }}
      onPointerDown={stopInPortal}
      onMouseDown={e => {
        e.stopPropagation()
        // Safari ではボタンを押すと焦点が補助の外へ抜け、クリックの前に補助が閉じる
        const button = e.target instanceof Element && e.target.closest("button")
        if (button && e.button === 0) {
          e.preventDefault()
          button.focus({ preventScroll: true })
        }
      }}
      onClick={stopInPortal}
      onDoubleClick={stopInPortal}
      onKeyDown={e => {
        if (e.key !== "Escape" || e.defaultPrevented) return
        e.preventDefault()
        e.stopPropagation()
        close.current()
      }}
    >
      {children}
    </div>,
    layerOf(target.element),
  )
}

// 入力サジェスト: 書いている所のすぐ下（入らなければ上）。押しても入力Form から焦点を外さない（焦点が外れたら閉じる。入力Form がスクロールで隠れても閉じる）
function SuggestionList({
  target,
  shown,
  onPick,
  onPoint,
  onClose,
}: {
  target: TextTarget
  shown: Shown
  onPick: (item: Suggestion) => void
  onPoint: (index: number) => void
  onClose: () => void
}) {
  const box = useRef<HTMLDivElement>(null)
  const placed = usePlacedBubble(box, { x: shown.at.left, y: shown.at.bottom, above: shown.at.top })
  const origin = useLayerOrigin(layerOf(target.element))
  useCloseWhenScrolledOut(target.element, onClose)
  useLayoutEffect(() => {
    const el = box.current
    return el ? bindAssistArea(el, target.key) : undefined
  }, [target])
  return createPortal(
    <div
      ref={box}
      role="listbox"
      className={styles.suggestions}
      style={{ left: placed.x - origin.x, top: placed.y - origin.y }}
      onPointerDown={e => e.preventDefault()}
      onMouseDown={e => e.preventDefault()}
    >
      {shown.items.map((item, i) => (
        <div
          key={item.id}
          role="option"
          tabIndex={-1}
          aria-selected={i === shown.index}
          className={styles.suggestion}
          onPointerEnter={() => onPoint(i)}
          onClick={() => onPick(item)}
          onKeyDown={() => {}}
        >
          <PluginViewBoundary origin={{ kind: TEXT_SUGGESTERS, id: shown.from }} fallback={null}>
            {item.label}
          </PluginViewBoundary>
        </div>
      ))}
    </div>,
    layerOf(target.element),
  )
}
