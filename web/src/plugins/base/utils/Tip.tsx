// 乗せたらすぐ出す、押す物の題の吹き出し（標準の title は少し待たされるので使わない）。見た目は伝言の吹き出しと同じ（スキンの bubble・枠・角丸・影）
// 押す物の下（side が above なら上）に、右端（align が start なら左端）をそろえて出し、押す物の方へ向く尾を付ける。押す物の見た目は変えず、題は読み上げに使わない（押す物の aria-label が答える）
// 吹き出しは窓に固定した位置に描く（スクロールする箱の端で切られず、動かした箱や拡大した紙の中でも窓の大きさで出る）。乗せた・キーボードで焦点が来たときと、出ている間にスクロールしたときに
// 押す物の位置から置き、side の側に入らなければ逆の側へ返す（尾も返す）
import {
  type CSSProperties,
  createContext,
  type FocusEvent,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react"
import { createPortal } from "react-dom"
import type { CommandId } from "../../../core/catalog"
import type { Point } from "../../../core/geom"
import { useKeyLabel } from "../../../ui/keys"
import { placeBubbleBy } from "./fit"
import styles from "./Tip.module.css"

// 外の吹き出しに、中の吹き出しが出ているかを知らせる（中の物に乗せたら外の物は隠す）
const Inner = createContext<((shown: boolean) => void) | null>(null)

// side は吹き出しを出す側（既定は下。画面の下の端に近い物は上に出す）。align はそろえる端（既定は右端。画面の左の端に近い物は左端）。command を渡すと、そのコマンドに効いているキー（右クリックのメニューと同じ名前）を題の右に添える。
// fill なら、包む箱を置いたフレックスボックスいっぱいに広げる（中の押す物も広がる物のとき）。
// whole なら、長い行を省かずに出す（既定は決まった幅で省く）。
// lineView は行 1 つの描き方（既定は字のまま。データの文字（ワークルームの名前など）の行は、呼ぶ側が EmojiText で描かせる）
export function Tip({
  text,
  side = "below",
  align = "end",
  command,
  fill = false,
  whole = false,
  lineView = line => line,
  children,
}: {
  text: string // 改行で行を分ける
  side?: "below" | "above"
  align?: "end" | "start"
  command?: CommandId
  fill?: boolean
  whole?: boolean
  lineView?: (line: string) => ReactNode
  children: ReactNode
}) {
  const box = useRef<HTMLSpanElement>(null)
  const bubble = useRef<HTMLSpanElement>(null)
  const outer = useContext(Inner)
  const [shown, setShown] = useState(false)
  const [innerShown, setInnerShown] = useState(false)
  const [placed, setPlaced] = useState<(Point & { side: "below" | "above" }) | null>(null)
  const visible = shown && !innerShown
  const place = useCallback(() => {
    const r = box.current?.getBoundingClientRect()
    const b = bubble.current?.getBoundingClientRect()
    if (!r || !b) return
    const view = { w: window.innerWidth, h: window.innerHeight }
    setPlaced(placeBubbleBy(r, { w: b.width, h: b.height }, view, side, align, BUBBLE_GAP))
  }, [side, align])
  // 描いてから測って置く（置くまでは隠す）
  useLayoutEffect(() => {
    if (visible) place()
    else setPlaced(null)
  }, [visible, place])
  useEffect(() => {
    if (!visible) return
    window.addEventListener("scroll", place, true)
    return () => window.removeEventListener("scroll", place, true)
  }, [visible, place])
  useEffect(() => {
    if (!outer) return
    outer(shown)
    return () => outer(false)
  }, [outer, shown])
  const onFocus = (e: FocusEvent) => {
    if ((e.target as Element).matches(":focus-visible")) setShown(true)
  }
  const style: CSSProperties = placed ? { top: placed.y, left: placed.x } : { visibility: "hidden" }
  const host = box.current?.closest("dialog") ?? document.body
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: 乗せた・焦点が来たときに吹き出しを出すだけで、操作は受けない
    <span
      ref={box}
      className={styles.tip}
      data-side={placed?.side ?? side}
      data-align={align}
      data-fill={fill}
      onPointerEnter={() => setShown(true)}
      onFocus={onFocus}
      onPointerLeave={() => setShown(false)}
      onBlur={() => setShown(false)}
    >
      <Inner.Provider value={setInnerShown}>{children}</Inner.Provider>
      {visible &&
        createPortal(
          // モーダルのダイアログはいちばん手前に描くので、その中の物はダイアログの中に出す（外に出すとダイアログの下に隠れる）
          <span
            ref={bubble}
            className={styles.bubble}
            aria-hidden="true"
            data-side={placed?.side ?? side}
            data-align={align}
            data-whole={whole}
            style={style}
          >
            <span className={styles.text}>
              {text.split("\n").map((line, i) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: 行は題から作り直すだけで、並べ替えない
                <span key={i} className={styles.line}>
                  {lineView(line)}
                </span>
              ))}
            </span>
            {command ? <TipKey command={command} /> : null}
          </span>,
          host,
        )}
    </span>
  )
}

// 押す物と吹き出しのあいだ
const BUBBLE_GAP = 10

// 題に添えるキー（コマンドに効いているキーが無ければ何も出さない）
function TipKey({ command }: { command: CommandId }) {
  const key = useKeyLabel(command)
  return key ? <kbd className={styles.key}>{key}</kbd> : null
}
