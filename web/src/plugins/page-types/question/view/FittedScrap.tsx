// 問いの図: スクラップを、置いた所の幅に収まるよう縮めて描く（大きくはしない）。高さは図の縦横の比のまま。
// AI は問いの画面で図が何 px で出るかを知らないので、切り抜いた所がまるごと見えるよう、ここで合わせる（広い窓での幅は ask.ts の FIGURE_WIDTH）
import { useLayoutEffect, useRef, useState } from "react"
import { type Scrap, scrapSize } from "../../../base"
import { ScrapView } from "../../../base/ui"

export function FittedScrap({ scrap, className }: { scrap: Scrap; className?: string }) {
  const box = useRef<HTMLDivElement>(null)
  const size = scrapSize(scrap)
  const [width, setWidth] = useState<number | null>(null)
  useLayoutEffect(() => {
    const el = box.current
    if (!el) return
    setWidth(el.clientWidth)
    const observer = new ResizeObserver(() => setWidth(el.clientWidth))
    observer.observe(el)
    return () => observer.disconnect()
  }, [])
  const fit = width === null ? 1 : Math.min(1, width / size.w)
  return (
    <div
      ref={box}
      className={className}
      style={{ width: "100%", maxWidth: size.w, aspectRatio: `${size.w} / ${size.h}` }}
    >
      {width !== null && <ScrapView scrap={{ ...scrap, scale: scrap.scale * fit }} />}
    </div>
  )
}
