// 入力の補助: 入力Form（TextField・TextArea・RichInput）に、プラグインが補助（絵文字のパネルなど）と候補（: の候補など）を足す口と、入力Form の側でそれを描くフック。
// 補助は、焦点がある間のボタン（TextField・TextArea の右の端と、装飾の帯）か、base のコマンド text-assist-open（キーバインドの引数で補助を選ぶ）で開き、入力Form の下にポップオーバーで出す。
// 開いている補助は base のプラグイン状態 text-assist（窓に 1 つ）。候補は、打つたびに、書いている所の前の字を、置いた順に聞き、最初に返した物を書いている所のすぐ下に出す。
// 候補を出している間の ↑・↓・Enter・Tab・Escape は、入力Form が直に受ける（キーバインドに渡さない）。日本語の変換中のキーは見ない
import {
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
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
import { type PlaceInSlot, placeIn } from "../utils/place-in"
import { usePlacedBubble } from "../utils/use-placed-bubble"
import styles from "./assist.module.css"
import { TEXT_ASSISTS, TEXT_SUGGESTERS } from "./assist-slots"
import { TEXT_ASSIST_STATE } from "./assist-state"
import { bindAssistArea, staysWithTarget, type TextTarget } from "./text-target"

// 補助のパネルが受け取る物: 字を挿す先と、閉じる関数
export interface TextAssistPanelProps {
  target: TextTarget
  close: () => void
}
// 補助 1 つ: ボタンの名前（文言の鍵）・絵・パネル
export interface TextAssist {
  title: MessageKey
  Icon: () => ReactNode
  Panel: (props: TextAssistPanelProps) => ReactNode
}

// 候補が無いときの値
export const NO_SUGGESTIONS: unique symbol = Symbol("no suggestions")
// 候補 1 行: 挿す字 text と、並びに出す物 label
export interface Suggestion {
  id: string
  text: string
  label: ReactNode
}
// 候補の並び: 選んだら、書いている所の前の replaces（: と名前の頭など）を、選んだ行の字に置き換える
export interface Suggestions {
  replaces: string
  items: readonly Suggestion[]
}
// 書いている所の前の字 before から、候補を返す関数
type Suggest = (before: string) => Suggestions | typeof NO_SUGGESTIONS
// 候補を出す物: 候補を返す関数を返すフック
export interface TextSuggester {
  useSuggest: () => Suggest
}

// 入力の補助（スロット text-assists に置く）
export const defineTextAssist = <const Id extends string>(def: { id: Id; place?: PlaceInSlot } & TextAssist) =>
  defineWidget({
    id: def.id,
    slots: [TEXT_ASSISTS],
    ...(def.place ? { place: placeIn(TEXT_ASSISTS, def.place) } : {}),
    textAssist: { title: def.title, Icon: def.Icon, Panel: def.Panel },
    view: () => null,
  })

// 候補を出す物（スロット text-suggesters に置く）
export const defineTextSuggester = <const Id extends string>(def: { id: Id; place?: PlaceInSlot } & TextSuggester) =>
  defineWidget({
    id: def.id,
    slots: [TEXT_SUGGESTERS],
    ...(def.place ? { place: placeIn(TEXT_SUGGESTERS, def.place) } : {}),
    textSuggester: { useSuggest: def.useSuggest },
    view: () => null,
  })

// 候補の並びに出す行の数の上限
const SUGGESTIONS_MAX = 6

interface Shown extends Suggestions {
  at: DOMRect
  index: number
}

// 入力Form の側で補助を描くフック。target は字を挿す先（まだ描いていなければ null）。
// buttons は補助を開くボタンの並び（焦点がある間だけ、呼ぶ側が置く）、overlay は開いた補助と候補の並び（窓の上に重ねる。呼ぶ側は描く物のどこかに置く）。
// 呼ぶ側は、打つたびに refresh を、キーを押したら onKeyDown（受けたら true）を、焦点が外れるときは staysOn（補助へ移るなら true。そのときは離れたと扱わない）を呼ぶ。
// 補助の外を押して閉じたら（焦点は入力Form に戻さない）onAway を呼ぶ（補助へ移ったときに離れたと扱わなかった入力Form が、ここで離れたと扱う）
export function useTextAssist(
  target: TextTarget | null,
  onAway: () => void,
): {
  buttons: ReactNode
  count: number // 補助を開くボタンの数
  overlay: ReactNode
  refresh: () => void
  onKeyDown: (e: ReactKeyboardEvent) => boolean
  staysOn: (next: EventTarget | null) => boolean
} {
  const t = useMessages(kit)
  const assists = useAssists()
  const opened = usePluginState(kit, TEXT_ASSIST_STATE)
  const reset = useResetPluginState(kit, TEXT_ASSIST_STATE)
  const suggests = useRef(new Map<string, Suggest>())
  const [shown, setShown] = useState<Shown | null>(null)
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

  const close = () => {
    reset()
    target?.element.focus()
  }
  const away = useRef(onAway)
  away.current = onAway
  const closeAway = () => {
    reset()
    if (target && !target.element.contains(document.activeElement)) away.current()
  }
  const choose = (s: Shown, item: Suggestion) => {
    setShown(null)
    target?.insert(item.text, s.replaces)
  }
  const refresh = () => {
    if (!target) return
    const before = target.before()
    for (const suggest of suggests.current.values()) {
      const found = suggest(before)
      if (found !== NO_SUGGESTIONS && found.items.length > 0) {
        setShown({ ...found, items: found.items.slice(0, SUGGESTIONS_MAX), at: target.caretRect(), index: 0 })
        return
      }
    }
    setShown(null)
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
  const staysOn = (next: EventTarget | null) => key !== undefined && staysWithTarget(key, next)

  const buttons = key === undefined ? null : <TextAssistButtons fieldKey={key} />

  const overlay = (
    <>
      <SuggesterHooks into={suggests.current} />
      {openHere && target ? (
        <AssistPopover
          key={openHere.id}
          label={t(openHere.title)}
          target={target}
          assistKey={openHere.id}
          onClose={close}
          onAway={closeAway}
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
  return { buttons, count: assists.length, overlay, refresh, onKeyDown, staysOn }
}

// 補助を開くボタンの並び（キー fieldKey の入力Form の補助を開け閉めする。押しても入力Form から焦点を外さない）。装飾の帯も、これを並べる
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

// スロット text-suggesters に置かれた物の、候補を返す関数を表 into に集める（フックは置いた物ごとの部品の中で呼ぶ）
function SuggesterHooks({ into }: { into: Map<string, Suggest> }) {
  const ids = useSlotWidgetIds(TEXT_SUGGESTERS)
  const { widgets } = useUiCatalog()
  useLayoutEffect(() => {
    for (const id of into.keys()) if (!ids.includes(id)) into.delete(id)
  })
  return ids.map(id => {
    const s = widgets.get(id)?.textSuggester
    return s ? (
      <PluginViewBoundary key={id} origin={{ kind: TEXT_SUGGESTERS, id }} fallback={null}>
        <SuggesterHook id={id} use={s.useSuggest} into={into} />
      </PluginViewBoundary>
    ) : null
  })
}

function SuggesterHook({ id, use, into }: { id: string; use: () => Suggest; into: Map<string, Suggest> }) {
  into.set(id, use())
  return null
}

// 窓の上に重ねる所（入力Form がモーダルのダイアログの中なら、その中。外に出すとダイアログの下に隠れる）
const layerOf = (el: Element): Element => el.closest("dialog") ?? document.body

// 開いた補助: 入力Form の下（入らなければ上）に出す。Escape で閉じて入力Form に焦点を戻す（中の物が Escape を受けたら閉じない）。外を押したら onAway で閉じる
function AssistPopover({
  label,
  target,
  assistKey,
  onClose,
  onAway,
  children,
}: {
  label: string
  target: TextTarget
  assistKey: string
  onClose: () => void
  onAway: () => void
  children: ReactNode
}) {
  const box = useRef<HTMLDivElement>(null)
  const r = target.element.getBoundingClientRect()
  const placed = usePlacedBubble(box, { x: r.left, y: r.bottom, above: r.top })
  const close = useRef(onClose)
  close.current = onClose
  const away = useRef(onAway)
  away.current = onAway
  useEffect(() => {
    const el = box.current
    if (!el) return
    const unbind = bindAssistArea(el, target.key)
    const outside = (e: PointerEvent) => {
      const at = e.target as Node
      if (!el.contains(at) && !target.element.contains(at) && !staysWithTarget(target.key, e.target)) away.current()
    }
    document.addEventListener("pointerdown", outside, true)
    return () => {
      unbind()
      document.removeEventListener("pointerdown", outside, true)
    }
  }, [target])
  return createPortal(
    <div
      ref={box}
      role="dialog"
      aria-label={label}
      className={styles.popover}
      data-assist={assistKey}
      style={{ left: placed.x, top: placed.y }}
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

// 候補の並び: 書いている所のすぐ下（入らなければ上）。押しても入力Form から焦点を外さない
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
  const close = useRef(onClose)
  close.current = onClose
  useEffect(() => {
    const el = box.current
    if (!el) return
    const unbind = bindAssistArea(el, target.key)
    const outside = (e: PointerEvent) => {
      if (!el.contains(e.target as Node)) close.current()
    }
    document.addEventListener("pointerdown", outside, true)
    return () => {
      unbind()
      document.removeEventListener("pointerdown", outside, true)
    }
  }, [target])
  return createPortal(
    <div
      ref={box}
      role="listbox"
      className={styles.suggestions}
      style={{ left: placed.x, top: placed.y }}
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
          {item.label}
        </div>
      ))}
    </div>,
    layerOf(target.element),
  )
}
