// 乗せたらすぐ出す、押す物の題の吹き出し（標準の title は少し待たされるので使わない）。見た目は伝言の吹き出しと同じ（スキンの bubble・枠・角丸・影）
// 押す物の下（side が above なら上）に、右端（align が start なら左端）をそろえて出し、押す物の方へ向く尾を付ける。押す物の見た目は変えず、題は読み上げに使わない（押す物の aria-label が答える）
import { type CSSProperties, type ReactNode, useCallback, useEffect, useRef, useState } from "react"
import type { CommandId } from "../../../core/catalog"
import type { Point } from "../../../core/geom"
import { useKeyLabel } from "../../../ui/keys"
import { placeBubbleBy } from "./fit"
import styles from "./Tip.module.css"

// side は吹き出しを出す側（既定は下。画面の下の端に近い物は上に出す）。align はそろえる端（既定は右端。画面の左の端に近い物は左端）。command を渡すと、そのコマンドに効いているキー（右クリックのメニューと同じ名前）を題の右に添える。
// fill なら、包む箱を置いたフレックスボックスいっぱいに広げる（中の押す物も広がる物のとき）。
// unclipped なら、吹き出しを窓に固定した位置に出す（スクロールする箱の端で切られない）。乗せた・焦点が来たときと、出ている間にスクロールしたときに押す物の位置から置き、
// side の側に入らなければ逆の側へ返す（尾も返す）。
// lineView は行 1 つの描き方（既定は字のまま。データの文字（ワークルームの名前など）の行は、呼ぶ側が EmojiText で描かせる）
export function Tip({
  text,
  side = "below",
  align = "end",
  command,
  fill = false,
  unclipped = false,
  lineView = line => line,
  children,
}: {
  text: string // 改行で行を分ける
  side?: "below" | "above"
  align?: "end" | "start"
  command?: CommandId
  fill?: boolean
  unclipped?: boolean
  lineView?: (line: string) => ReactNode
  children: ReactNode
}) {
  const box = useRef<HTMLSpanElement>(null)
  const bubble = useRef<HTMLSpanElement>(null)
  const [placed, setPlaced] = useState<(Point & { side: "below" | "above" }) | null>(null)
  const place = useCallback(() => {
    const r = box.current?.getBoundingClientRect()
    const b = bubble.current?.getBoundingClientRect()
    if (!r || !b) return
    const view = { w: window.innerWidth, h: window.innerHeight }
    setPlaced(placeBubbleBy(r, { w: b.width, h: b.height }, view, side, align, BUBBLE_GAP))
  }, [side, align])
  const shown = placed !== null
  useEffect(() => {
    if (!shown) return
    window.addEventListener("scroll", place, true)
    return () => window.removeEventListener("scroll", place, true)
  }, [shown, place])
  const show = () => {
    if (unclipped) place()
  }
  const style: CSSProperties | undefined =
    unclipped && placed ? { top: placed.y, left: placed.x, right: "auto", bottom: "auto" } : undefined
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: 乗せた・焦点が来たときに吹き出しの置き場を測るだけで、操作は受けない
    <span
      ref={box}
      className={styles.tip}
      data-side={unclipped && placed ? placed.side : side}
      data-align={align}
      data-fill={fill}
      onPointerEnter={show}
      onFocus={show}
      onPointerLeave={() => setPlaced(null)}
      onBlur={() => setPlaced(null)}
    >
      {children}
      <span ref={bubble} className={styles.bubble} aria-hidden="true" data-unclipped={unclipped} style={style}>
        <span className={styles.text}>
          {text.split("\n").map((line, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: 行は題から作り直すだけで、並べ替えない
            <span key={i} className={styles.line}>
              {lineView(line)}
            </span>
          ))}
        </span>
        {command ? <TipKey command={command} /> : null}
      </span>
    </span>
  )
}

// 押す物と吹き出しのあいだ（unclipped のとき。Tip.module.css の .bubble の top・bottom の 10px と同じ）
const BUBBLE_GAP = 10

// 題に添えるキー（コマンドに効いているキーが無ければ何も出さない）
function TipKey({ command }: { command: CommandId }) {
  const key = useKeyLabel(command)
  return key ? <kbd className={styles.key}>{key}</kbd> : null
}
