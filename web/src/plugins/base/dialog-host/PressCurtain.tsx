// 抜いた所だけを押せる幕: 窓の全体を暗くし、押してよい要素（targets）の所だけを抜いて枠で囲む。抜いた所の物は本物で、そのまま押せて、書ける。
// ほかの所は、押しても・キーでも動かさない（Tab は抜いた所・吹き出し・パネルの中だけを回る。抜いた所の中のキーは、その要素の外の範囲へ渡さない）。
// 抜いた所の右クリックのメニューも出さない。Escape は onEscape を呼ぶ（日本語の変換中は除く）。
// 押した物が出したモーダル（確かめるモーダルなど）は幕の上に出て、出ている間は、キーをそのモーダルに任せる。
// 幕とパネルを押しても、後ろに出ている物（伝言のスタンドなど）は閉じない（CUTOUT_MARK）。
// 抜いた所のそばに吹き出し children、窓の右下にパネル panel を出す（抜いた所か吹き出しに重なるなら、重ならない隅に出す）。base だけが使い、ほかのプラグインには出さない
import { type ReactNode, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react"
import { CUTOUT_MARK, topModal } from "../utils/layer"
import { boxAround, Holes, useHoles } from "./cutout-holes"
import { boxesAround, clearCorner, type WindowBox, type WindowCorner } from "./cutout-place"
import styles from "./Dialog.module.css"

// 焦点を当てられる物
const FOCUSABLE = "button, a[href], input, textarea, select, summary, [contenteditable=true], [tabindex]"

export function PressCurtain({
  label,
  targets,
  showOnly = false,
  onEscape,
  panel,
  children,
}: {
  label: string
  targets: () => readonly HTMLElement[] // 押してよい要素（今の画面に無ければ空。先頭のそばに吹き出しを出す）
  showOnly?: boolean // 抜いた所を見せるだけで、押させず、焦点も当てない（押したあとの結果を見せるとき）
  onEscape: () => void
  panel: ReactNode
  children: ReactNode
}) {
  const root = useRef<HTMLElement>(null)
  const bubble = useRef<HTMLDivElement>(null)
  const first = useCallback((): WindowBox | null => boxAround(targets().slice(0, 1)), [targets])
  const rest = useCallback((): readonly WindowBox[] => {
    const boxes = targets()
      .slice(1)
      .map(el => boxAround([el]))
    return boxes.filter(b => b !== null)
  }, [targets])
  const { hole, extra, size, low, at } = useHoles(first, rest, bubble)
  const holes = hole ? [hole, ...extra] : []

  // パネルの高さは中身で変わるので、描くたびに置く隅を決め直す
  const panelBox = useRef<HTMLDivElement>(null)
  const [corner, setCorner] = useState<WindowCorner>("bottom-right")
  useLayoutEffect(() => {
    const el = panelBox.current
    if (!el) return
    const own = { width: el.offsetWidth, height: el.offsetHeight }
    setCorner(clearCorner(own, [...holes, { ...at, ...size }], { width: innerWidth, height: innerHeight }))
  })

  const escaped = useRef(onEscape)
  escaped.current = onEscape
  useEffect(() => {
    const allowed = () => [...(showOnly ? [] : targets()), ...(root.current ? [root.current] : [])]
    const inside = (at: EventTarget | null) => at instanceof Node && allowed().some(el => el.contains(at))
    const stop = (e: Event) => {
      e.preventDefault()
      e.stopImmediatePropagation()
    }
    const onKey = (e: KeyboardEvent) => {
      if (topModal()) return
      const within = inside(e.target)
      if (within && (e.isComposing || e.keyCode === 229)) return
      if (e.key === "Escape") {
        stop(e)
        escaped.current()
      } else if (e.key === "Tab") {
        stop(e)
        focusNext(allowed(), e.shiftKey ? -1 : 1)
      } else if (!within) stop(e)
      else if (e.key === "Enter" && e.target instanceof HTMLElement && targets().includes(e.target)) {
        // 抜いた物そのものの Enter は、押したのと同じにする（Enter に押すのと違う働きのある物があるため）
        stop(e)
        if (!e.repeat) e.target.click()
      }
    }
    const onMenu = (e: Event) => {
      if (!topModal()) stop(e)
    }
    window.addEventListener("keydown", onKey, true)
    window.addEventListener("contextmenu", onMenu, true)
    return () => {
      window.removeEventListener("keydown", onKey, true)
      window.removeEventListener("contextmenu", onMenu, true)
    }
  }, [targets, showOnly])

  // 押してよい要素が替わるたびに、キーを外の範囲へ渡さない印を付け替え、焦点が外にあれば中へ移す
  useEffect(() => {
    let frame = 0
    let marked: readonly HTMLElement[] = []
    const unmark = () => {
      for (const el of marked) el.removeAttribute("data-key-stop")
    }
    const follow = () => {
      const now = targets()
      if (now.length !== marked.length || now.some((el, i) => el !== marked[i])) {
        unmark()
        for (const el of now) el.setAttribute("data-key-stop", "")
        marked = now
        if (now[0]) now[0].scrollIntoView({ block: "nearest", inline: "nearest" })
        const at = document.activeElement
        if (!showOnly && !topModal() && ![...now, root.current].some(el => el?.contains(at)))
          (focusablesIn(now)[0] ?? root.current)?.focus()
      }
      frame = requestAnimationFrame(follow)
    }
    follow()
    return () => {
      cancelAnimationFrame(frame)
      unmark()
    }
  }, [targets, showOnly])

  return (
    <section
      ref={root}
      className={styles.press}
      aria-label={label}
      tabIndex={-1}
      data-key-stop=""
      {...{ [CUTOUT_MARK]: "" }}
    >
      <div className={styles.pressBlock} style={{ clipPath: outsideOf(showOnly ? [] : holes) }} data-press-block />
      <Holes holes={holes} />
      <div
        ref={bubble}
        className={styles.cutoutBubble}
        data-centered={hole ? undefined : ""}
        data-low={low ? "" : undefined}
        style={{ left: at.left, top: at.top }}
      >
        {children}
      </div>
      <div ref={panelBox} className={styles.pressPanel} data-corner={corner}>
        {panel}
      </div>
    </section>
  )
}

// 要素 els の中の、今焦点を当てられる物（els 自身も。els の順、その中は文書の順）
function focusablesIn(els: readonly HTMLElement[]): HTMLElement[] {
  const found = els.flatMap(el => [
    ...(el.matches(FOCUSABLE) ? [el] : []),
    ...el.querySelectorAll<HTMLElement>(FOCUSABLE),
  ])
  return found.filter(el => el.tabIndex >= 0 && !el.matches(":disabled") && el.getClientRects().length > 0)
}

// els の中で、焦点を by だけ進める（端では反対の端へ回る。中に焦点が無ければ端から）
function focusNext(els: readonly HTMLElement[], by: 1 | -1) {
  const all = focusablesIn(els)
  const at = document.activeElement
  const now = at instanceof HTMLElement ? all.indexOf(at) : -1
  const next = now < 0 ? (by === 1 ? 0 : all.length - 1) : (now + by + all.length) % all.length
  all[next]?.focus()
}

// 窓の全体から四角 holes を抜いた形（clip-path）。抜いた所は、幕でなく後ろの物が押される
function outsideOf(holes: readonly WindowBox[]): string {
  const around = boxesAround(holes, { width: innerWidth, height: innerHeight })
  return `path("${around.map(b => `M${b.left} ${b.top}h${b.width}v${b.height}h${-b.width}z`).join("") || "M0 0"}")`
}
