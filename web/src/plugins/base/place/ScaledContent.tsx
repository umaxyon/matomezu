// 中身ごと拡大して描く箱: 中身 children を描く大きさ size に描き、左上を止めて拡大率 scale で拡大する（箱の外の大きさは size に scale をかけた大きさ）
import type { ReactNode } from "react"
import type { Size } from "../../../core/geom"

export function ScaledContent({ scale, size, children }: { scale: number; size: Size; children: ReactNode }) {
  if (scale === 1) return children
  return (
    <div
      style={{
        position: "absolute",
        left: 0,
        top: 0,
        width: size.w,
        height: size.h,
        transform: `scale(${scale})`,
        transformOrigin: "0 0",
      }}
    >
      {children}
    </div>
  )
}
