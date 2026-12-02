// 箱のバー（箱を選んでいる間、箱の上に立つ）: 縦の位置・歯車（テーマと色の編集のダイアログ）。
// ブロックのバー（ブロックを選んでいる間、ブロックの上に立つ）: 装飾（太字・文字の色。ブロックの字の全部に付け、全部に付いていれば外す）・横の寄せ・1 行（押すたびに折り返すと 1 行を替える）。
// 縦の位置と横の寄せは、今の値のアイコンを押すと選べる物が下に開く（選ぶか外を押すと閉じる。押しても焦点を移さず、ブロックを書いている間なら書き続ける）
import { type ReactNode, type RefObject, useEffect, useRef, useState } from "react"
import type { MessageKey } from "../../../plugin-api"
import { useCommand, useMessages } from "../../../plugin-api/ui"
import type { Block, Decoration } from "../../base"
import { RichBar, type RichInputHandle, Stand } from "../../base/ui"
import styles from "./BoxBars.module.css"
import { BOX_DECORATE_BLOCK, BOX_OPEN_SETTINGS, BOX_SET_BLOCK, BOX_SET_VALIGN } from "./commands"
import { type BlockBarLook, BOX_ADD_WRITE } from "./in-place"
import { kit } from "./kit"
import { VALIGNS, type VAlign } from "./size"
import { VALIGN_LOOK } from "./valign"

// バーの印（ブロックを書いている間にバーを押しても、書き終えない）
export const BOX_BAR_ATTR = "data-box-bar"

type Align = Block["align"]
const ALIGNS: readonly Align[] = ["left", "center", "right"]

// 横の寄せのアイコン（横線 3 本を左・中央・右に寄せる）
const alignIcon = (x: (w: number) => number) => (
  <svg viewBox="0 0 24 24" aria-hidden="true">
    <path d={`M${x(16)} 6h16M${x(10)} 11h10M${x(16)} 16h16`} />
  </svg>
)
const ALIGN_LOOK: Record<Align, { label: MessageKey; icon: ReactNode }> = {
  left: { label: kit.message("Left"), icon: alignIcon(() => 4) },
  center: { label: kit.message("Center"), icon: alignIcon(w => 12 - w / 2) },
  right: { label: kit.message("Right"), icon: alignIcon(w => 20 - w) },
}

// バーを押しても焦点を移さない（ブロックを書いている入力Formから焦点が外れて書き終えないように）。紙へも渡さない
const keep = (e: { preventDefault(): void; stopPropagation(): void }) => {
  e.preventDefault()
  e.stopPropagation()
}
const keepFocus = { onPointerDown: keep, onMouseDown: keep }

// 今の値 value のアイコンを出し、押すと選べる物 options を下に開く
function Choice<V extends string>({
  label,
  value,
  options,
  look,
  disabled,
  onChoose,
}: {
  label: string
  value: V
  options: readonly V[]
  look: Record<V, { label: MessageKey; icon: ReactNode }>
  disabled: boolean
  onChoose(v: V): void
}) {
  const t = useMessages(kit)
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const down = (e: PointerEvent) => {
      if (!(e.target instanceof Node && ref.current?.contains(e.target))) setOpen(false)
    }
    document.addEventListener("pointerdown", down, true)
    return () => document.removeEventListener("pointerdown", down, true)
  }, [open])
  return (
    <div ref={ref} className={styles.choice}>
      <button
        type="button"
        className={styles.button}
        title={label}
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        disabled={disabled}
        onClick={() => setOpen(!open)}
      >
        {look[value].icon}
        <span className={styles.caret}>▾</span>
      </button>
      {open && (
        <div className={styles.menu} role="menu" aria-label={label}>
          {options.map(v => (
            <button
              key={v}
              type="button"
              role="menuitemradio"
              aria-checked={v === value}
              className={styles.button}
              onClick={() => {
                setOpen(false)
                onChoose(v)
              }}
            >
              {look[v].icon}
              {t(look[v].label)}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

// 箱 box のバー（vAlign は今の縦の位置）
export function BoxBar({ box, vAlign }: { box: string; vAlign: VAlign }) {
  const t = useMessages(kit)
  const setVAlign = useCommand(BOX_SET_VALIGN.id)
  const settings = useCommand(BOX_OPEN_SETTINGS.id)
  const add = useCommand(BOX_ADD_WRITE.id)
  // 出さないコマンドのボタンは描かない（どれも出さなければ、バーごと出さない）
  if (!setVAlign.shown && !settings.shown && !add.shown) return null
  return (
    <Stand anchor={box} side="above" label={t("Change box")}>
      <div className={styles.barBox}>
        <div
          className={styles.bar}
          role="toolbar"
          aria-label={t("Change box")}
          {...{ [BOX_BAR_ATTR]: "" }}
          {...keepFocus}
        >
          {setVAlign.shown && (
            <Choice
              label={t("Vertical position")}
              value={vAlign}
              options={VALIGNS}
              look={VALIGN_LOOK}
              disabled={!setVAlign.enabled}
              onChoose={v => setVAlign.run({ box, vAlign: v })}
            />
          )}
          {settings.shown && (
            <button
              type="button"
              className={styles.button}
              title={t("Box settings")}
              aria-label={t("Box settings")}
              disabled={!settings.enabled}
              onClick={() => settings.run({ box })}
            >
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <circle cx="12" cy="12" r="3" />
                <path d="M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M5.6 18.4l2.1-2.1M16.3 7.7l2.1-2.1" />
              </svg>
            </button>
          )}
          {add.shown && (
            <button
              type="button"
              className={styles.button}
              title={t("Add text")}
              disabled={!add.enabled}
              onClick={() => add.run({ box })}
            >
              ＋{t("Add text")}
            </button>
          )}
        </div>
      </div>
    </Stand>
  )
}

// 箱 box のブロック block のバー
// editor はブロックを書いている入力Form（書いている間は、装飾をその選んだ範囲に付ける）。
// onLook があれば、見え方（横の寄せと、折り返すか 1 行か）はそれで替える（まだ無い、一番下に足すブロック）
export function BlockBar({
  box,
  block,
  editor,
  onLook,
}: {
  box: string
  block: Block
  editor?: RefObject<RichInputHandle | null>
  onLook?: (look: Partial<BlockBarLook>) => void
}) {
  const t = useMessages(kit)
  const set = useCommand(BOX_SET_BLOCK.id)
  const change = (look: Partial<BlockBarLook>) =>
    onLook ? onLook(look) : set.run({ box, block: block.id, props: look })
  const single = block.lines === "single"
  const decorate = useCommand(BOX_DECORATE_BLOCK.id)
  const whole = (decoration: Decoration) => decorate.run({ box, block: block.id, decoration })
  // 補助から見た入力Form は、書いている入力Form の物（書いていなければ無い）
  const target = useRef<RichInputHandle>({
    decorate: whole,
    get textTarget() {
      return editor?.current?.textTarget ?? null
    },
  })
  target.current.decorate = decoration => (editor?.current ? editor.current.decorate(decoration) : whole(decoration))
  if (!set.shown && !decorate.shown) return null
  return (
    <Stand anchor={block.id} side="above" label={t("Change block")}>
      <div className={styles.barBox}>
        <div
          className={styles.bar}
          role="toolbar"
          aria-label={t("Change block")}
          {...{ [BOX_BAR_ATTR]: "" }}
          {...keepFocus}
        >
          {decorate.enabled && <RichBar target={target} className={styles.rich} />}
          <Choice
            label={t("Horizontal align")}
            value={block.align}
            options={ALIGNS}
            look={ALIGN_LOOK}
            disabled={!onLook && !set.enabled}
            onChoose={v => change({ align: v })}
          />
          <button
            type="button"
            className={styles.button}
            title={t("One line")}
            aria-label={t("One line")}
            aria-pressed={single}
            disabled={!onLook && !set.enabled}
            onClick={() => change({ lines: single ? "wrap" : "single" })}
          >
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M4 12h12M13 8l4 4-4 4M20 6v12" />
            </svg>
          </button>
        </div>
      </div>
    </Stand>
  )
}
