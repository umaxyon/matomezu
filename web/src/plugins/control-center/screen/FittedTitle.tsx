// 利用者パネルの題の字: 置いた所の幅に 1 行で収まるまで、字を 1px ずつ小さくする（題の長い言語でも、右のボタンを押し出さないように）。
// いちばん小さくしても収まらなければ、その大きさのまま折り返す
import { useLayoutEffect, useRef } from "react"
import styles from "./UserPanel.module.css"

// 試す字の大きさ（前から順）。"" は題の CSS の大きさのまま
const SIZES = ["", "13px", "12px", "11px"]

const fit = (el: HTMLElement) => {
  delete el.dataset.wrap
  for (const size of SIZES) {
    el.style.fontSize = size
    if (el.scrollWidth <= el.clientWidth) return
  }
  el.dataset.wrap = ""
}

export function FittedTitle({ text }: { text: string }) {
  const ref = useRef<HTMLSpanElement>(null)
  const natural = useRef<HTMLSpanElement>(null)
  useLayoutEffect(() => {
    const el = ref.current
    const full = natural.current
    if (!el || !full) return
    fit(el)
    if (typeof ResizeObserver === "undefined") return
    // 測り直すのは、置いた所の幅か、縮めない字の幅（言語や字体が替わると変わる）が変わったときだけ。どちらも fit では変わらない
    const widths = () => `${el.clientWidth} ${full.getBoundingClientRect().width}`
    let last = widths()
    const observer = new ResizeObserver(() => {
      const now = widths()
      if (now === last) return
      last = now
      fit(el)
    })
    observer.observe(el)
    observer.observe(full)
    return () => observer.disconnect()
  }, [])
  return (
    <>
      <span ref={natural} className={styles.titleNatural} data-text={text} aria-hidden />
      <span ref={ref} className={styles.titleText}>
        {text}
      </span>
    </>
  )
}
