// 色を選ぶ入力Form: 今の色の丸いボタン（「なし」のときは、テーマに任せている印に縁を点線にする）。icon を渡せば、丸の代わりに、その絵と下に今の色の帯を並べたボタン（「なし」の帯は点線の枠）。
// 押すと下に色を選ぶポップアップを出す（Figma の形）:
//   上: 見本（代表色など、使う側が渡す）と「なし」（none を渡したときだけ）。押すとその色になる
//   中: 四角（横が濃さ、縦が明るさ）と、色合いのスライダー、灰色のスライダー（どの色合いでも灰色を選べる）
//   下: 値のテキストForm（#rrggbb。Enter かテキストFormを離れたら決める。読めない値なら元に戻す）
// 四角とスライダーは、動かすそばから onChange に渡す。外を押すか Esc で閉じる（Esc はダイアログには渡さない）。
// swatchesOnly なら、見本（と「なし」）だけを出し、四角・スライダー・テキストFormは出さない（値を見本の名前に限るとき。見本の色は CSS の色でよい。例 var(--skin-palette-primary)）。
// ダイアログの中でスクロールしても切れないように、画面の座標で置く
import {
  type CSSProperties,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react"
import { useMessages } from "../../../ui/i18n"
import { kit } from "../kit"
import { TextField } from "../text/TextField"
import { clamp } from "../utils/clamp"
import { FLOATING_WINDOW } from "../utils/floating"
import { onPressAnywhere } from "../utils/iframes"
import styles from "./ColorPicker.module.css"
import { type Hsv, hexToHsv, hsvToHex, parseHex } from "./hsv"

export interface Swatch {
  name: string // 選んだときの値（代表色の名前か #rrggbb）
  hex: string // 見本の色（#rrggbb。色選びが swatchesOnly なら CSS の色でもよい）
  label: string // 見本の名前
}

// 色が「なし」のときの値（色の名前と #rrggbb のほかの値なので、文字列でない値）
export const NO_COLOR: unique symbol = Symbol("no color")

// 「なし」を選べず、見本も無いときに、値が無い（NO_COLOR）ボタンに使う色
const NO_SWATCH_HEX = "#000000"

export function ColorPicker({
  id,
  label,
  value,
  palette,
  none,
  swatchesOnly = false,
  icon,
  disabled,
  onChange,
}: {
  id?: string
  label: string // ボタンの名前
  value: string | typeof NO_COLOR // 代表色の名前か #rrggbb。NO_COLOR は「なし」
  palette: readonly Swatch[]
  none?: string // 「なし」のときの見た目の色（#rrggbb）。渡さなければ「なし」を選べない
  swatchesOnly?: boolean // 見本（と「なし」）だけから選ぶ
  icon?: ReactNode // ボタンの絵（無ければ今の色の丸）
  disabled?: boolean
  onChange: (value: string | typeof NO_COLOR) => void
}) {
  const [open, setOpen] = useState(false)
  const button = useRef<HTMLButtonElement>(null)
  const hexOf = (v: string | undefined) =>
    v === undefined ? (none ?? palette[0]?.hex ?? NO_SWATCH_HEX) : (palette.find(p => p.name === v)?.hex ?? v)
  const picked = value === NO_COLOR ? undefined : value
  const shown = hexOf(picked)
  return (
    <>
      <button
        ref={button}
        id={id}
        type="button"
        className={icon === undefined ? styles.button : styles.iconButton}
        aria-label={label}
        title={icon === undefined ? undefined : label}
        aria-haspopup="dialog"
        aria-expanded={open}
        data-none={value === NO_COLOR && none !== undefined}
        disabled={disabled}
        style={{ "--color": shown } as CSSProperties}
        onClick={() => setOpen(o => !o)}
      >
        {icon !== undefined && (
          <>
            {icon}
            <span className={styles.strip} />
          </>
        )}
      </button>
      {open && button.current && (
        <Popup
          opener={button.current}
          value={picked}
          start={shown}
          palette={palette}
          offersNone={none !== undefined}
          swatchesOnly={swatchesOnly}
          onChange={v => onChange(v ?? NO_COLOR)}
          onClose={() => {
            setOpen(false)
            button.current?.focus()
          }}
        />
      )}
    </>
  )
}

function Popup({
  opener,
  value,
  start,
  palette,
  offersNone,
  swatchesOnly,
  onChange,
  onClose,
}: {
  opener: HTMLElement // 開いたボタン
  value: string | undefined
  start: string // 今の色（swatchesOnly なら CSS の色のこともある）
  palette: readonly Swatch[]
  offersNone: boolean
  swatchesOnly: boolean
  onChange: (value: string | undefined) => void
  onClose: () => void
}) {
  const t = useMessages(kit)
  const ref = useRef<HTMLDivElement>(null)
  const [hsv, setHsv] = useState<Hsv>(() => hexToHsv(parseHex(start) ?? NO_SWATCH_HEX))
  const [text, setText] = useState(
    value && !palette.some(p => p.name === value) ? value : hsvToHex(hexToHsv(parseHex(start) ?? NO_SWATCH_HEX)),
  )
  const [at, setAt] = useState({ left: 0, top: 0 })

  // ボタンの下に出す（下に入らなければ上に）
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const a = opener.getBoundingClientRect()
    const h = el.offsetHeight
    const top = a.bottom + 4 + h > window.innerHeight ? Math.max(4, a.top - 4 - h) : a.bottom + 4
    setAt({ left: Math.min(a.left, window.innerWidth - el.offsetWidth - 4), top })
    el.focus()
  }, [opener])

  // 外を押したら閉じる（開いたボタンを押したときは、ボタンの側で閉じる）
  useEffect(() => {
    const down = (e: globalThis.PointerEvent) => {
      if (e.target instanceof Node && (ref.current?.contains(e.target) || opener.contains(e.target))) return
      onClose()
    }
    return onPressAnywhere(down)
  }, [opener, onClose])

  const pick = (next: Hsv) => {
    setHsv(next)
    const hex = hsvToHex(next)
    setText(hex)
    onChange(hex)
  }
  const chooseSwatch = (s: Swatch) => {
    const hex = parseHex(s.hex)
    if (hex) {
      setHsv(hexToHsv(hex))
      setText(hex)
    }
    onChange(s.name)
  }
  const commitText = () => {
    const hex = parseHex(text)
    if (!hex) return setText(hsvToHex(hsv))
    setHsv(hexToHsv(hex))
    setText(hex)
    onChange(hex)
  }

  const onSquare = (e: PointerEvent<HTMLDivElement>) => {
    if (e.type === "pointerdown") e.currentTarget.setPointerCapture(e.pointerId)
    else if (!e.currentTarget.hasPointerCapture(e.pointerId)) return
    const r = e.currentTarget.getBoundingClientRect()
    pick({
      h: hsv.h,
      s: clamp((e.clientX - r.left) / r.width, 0, 1),
      v: 1 - clamp((e.clientY - r.top) / r.height, 0, 1),
    })
  }

  // Esc は閉じ、値のテキストFormの Enter は値を決める。どちらもダイアログのキー（閉じる・決める）には渡さない（ボタンの Enter は押す動きのまま）
  const onKey = (e: KeyboardEvent) => {
    if (e.key !== "Escape" && e.key !== "Enter") return
    e.stopPropagation()
    if (e.key === "Escape") {
      e.preventDefault()
      onClose()
    } else if (e.target instanceof HTMLInputElement && e.target.type === "text") {
      e.preventDefault()
      commitText()
    }
  }

  return (
    <div
      ref={ref}
      {...FLOATING_WINDOW}
      role="dialog"
      aria-label={t("Choose a color")}
      tabIndex={-1}
      className={styles.popup}
      style={at}
      onKeyDown={onKey}
    >
      <div className={styles.swatches}>
        {palette.map(s => (
          <button
            key={s.name}
            type="button"
            className={styles.swatch}
            style={{ background: s.hex }}
            aria-label={s.label}
            aria-pressed={value === s.name}
            onClick={() => chooseSwatch(s)}
          />
        ))}
        {offersNone && (
          <button
            type="button"
            className={styles.none}
            aria-pressed={value === undefined}
            onClick={() => onChange(undefined)}
          >
            {t("None")}
          </button>
        )}
      </div>
      {!swatchesOnly && (
        <Mixer hsv={hsv} text={text} onSquare={onSquare} onPick={pick} onText={setText} onCommit={commitText} />
      )}
    </div>
  )
}

// 四角・スライダー・値のテキストForm（見本に無い色を作る所）
function Mixer({
  hsv,
  text,
  onSquare,
  onPick,
  onText,
  onCommit,
}: {
  hsv: Hsv
  text: string
  onSquare: (e: PointerEvent<HTMLDivElement>) => void
  onPick: (next: Hsv) => void
  onText: (text: string) => void
  onCommit: () => void
}) {
  const t = useMessages(kit)
  const gray = hsv.s === 0
  return (
    <>
      <div
        className={styles.square}
        role="presentation"
        aria-label={t("Saturation and brightness")}
        style={{ background: hsvToHex({ h: hsv.h, s: 1, v: 1 }) }}
        onPointerDown={onSquare}
        onPointerMove={onSquare}
      >
        <div className={styles.knob} style={{ left: `${hsv.s * 100}%`, top: `${(1 - hsv.v) * 100}%` }} />
      </div>
      <div className={styles.row}>
        <span className={styles.current} style={{ background: hsvToHex(hsv) }} />
        <div className={styles.sliders}>
          <input
            type="range"
            className={`${styles.range} ${styles.hue}`}
            min={0}
            max={360}
            aria-label={t("Hue")}
            value={Math.round(hsv.h)}
            onChange={e => onPick({ h: Number(e.target.value), s: gray ? 1 : hsv.s, v: hsv.v })}
          />
          <input
            type="range"
            className={`${styles.range} ${styles.gray}`}
            data-off={!gray}
            min={0}
            max={100}
            aria-label={t("Gray")}
            value={gray ? Math.round(hsv.v * 100) : 50}
            onChange={e => onPick({ h: hsv.h, s: 0, v: Number(e.target.value) / 100 })}
          />
        </div>
      </div>
      <TextField
        assists={false}
        className={styles.value}
        aria-label={t("Color value (#rrggbb)")}
        spellCheck={false}
        value={text}
        onChange={e => onText(e.target.value)}
        onBlur={onCommit}
      />
    </>
  )
}
