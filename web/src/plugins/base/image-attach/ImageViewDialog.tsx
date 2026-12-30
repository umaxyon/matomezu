// 画像を大きく見る: 並びの at 枚目を窓いっぱいに出し、前後の画像へ送る（1 枚なら送るボタンは無い）。
// ダイアログ（ImageViewDialog）と、開いているダイアログやスタンドの上に重ねるモーダル（ImageViewModal）がある
import { type ReactNode, useEffect, useLayoutEffect, useRef, useState } from "react"
import type { Point, Size } from "../../../core/geom"
import { useMessages } from "../../../ui/i18n"
import type { DialogProps } from "../../../ui/plugin"
import { useAssetUrl } from "../assets/hooks"
import { LargeModal } from "../dialog-host/Confirm"
import { Dialog } from "../dialog-host/Dialog"
import { ActionButton } from "../dialog-host/FormParts"
import { kit } from "../kit"
import { useResize } from "../utils/useResize"
import styles from "./ImageViewDialog.module.css"

interface ViewedImages {
  images: readonly string[]
  at: number
}

export function ImageViewDialog({ args, onClose }: DialogProps<ViewedImages>) {
  const { title, actions, image } = useImageView(args)
  return (
    <Dialog title={title} large onClose={onClose} actions={actions}>
      {image}
    </Dialog>
  )
}

export function ImageViewModal({ onClose, ...viewed }: ViewedImages & { onClose: () => void }) {
  const { title, actions, image } = useImageView(viewed)
  const none = viewed.images.length === 0 // 見ている間に、ほかの窓や AI がすべて外した
  useEffect(() => {
    if (none) onClose()
  }, [none, onClose])
  return (
    <LargeModal title={title} onClose={onClose} actions={actions}>
      {image}
    </LargeModal>
  )
}

// 題名と、元の大きさと全体を切り替えるボタン・前後へ送るボタンと、今の画像。
// 枠に入る画像は元の大きさ（画像の 1px を CSS の 1px）で出し、入らない画像は初めは全体を収めて、押すと元の大きさでスクロールできる
function useImageView({ images, at: first }: ViewedImages): { title: string; actions: ReactNode; image: ReactNode } {
  const t = useMessages(kit)
  const url = useAssetUrl()
  const [chosen, setChosen] = useState(first)
  const at = Math.max(0, Math.min(chosen, images.length - 1)) // 見ている間に画像が減っても、並びの中を見せる
  const id = images[at]
  const [natural, setNatural] = useState<{ id: string; size: Size } | null>(null) // 読み終えた画像の元の大きさ
  const [original, setOriginal] = useState<{ id: string; look: Point } | null>(null) // 元の大きさで見ている画像と、枠の真ん中に寄せる点（画像の幅と高さを 1 とする）
  const frame = useRef<HTMLDivElement>(null)
  const [room, setRoom] = useState<Size | null>(null)
  useResize(frame, setRoom)
  const size = natural?.id === id ? natural?.size : undefined
  const over = size !== undefined && room !== null && (size.w > room.w || size.h > room.h)
  const look = over && original?.id === id ? original?.look : undefined
  useLayoutEffect(() => {
    const el = frame.current
    if (!el || !look) return
    el.scrollLeft = look.x * el.scrollWidth - el.clientWidth / 2
    el.scrollTop = look.y * el.scrollHeight - el.clientHeight / 2
  }, [look])
  const toggle = (to: Point) => id && setOriginal(look ? null : { id, look: to })
  const go = (to: number) => {
    setChosen(to)
    setOriginal(null)
  }
  return {
    title: t("Image {n} of {count}", { n: at + 1, count: images.length }),
    actions: (over || images.length > 1) && (
      <>
        {over && (
          <ActionButton onClick={() => toggle({ x: 0.5, y: 0.5 })}>
            {t(look ? "Whole image" : "Original size")}
          </ActionButton>
        )}
        {images.length > 1 && (
          <>
            <ActionButton disabled={at === 0} onClick={() => go(at - 1)}>
              {t("Previous image")}
            </ActionButton>
            <ActionButton disabled={at === images.length - 1} onClick={() => go(at + 1)}>
              {t("Next image")}
            </ActionButton>
          </>
        )}
      </>
    ),
    // 全体に戻しても枠は焦点を持てるままにする（焦点が外れると、Escape が下の物に渡る）
    image: (
      <div ref={frame} className={styles.frame} data-original={look !== undefined} tabIndex={look ? 0 : -1}>
        {id && (
          // biome-ignore lint/a11y/noStaticElementInteractions lint/a11y/useKeyWithClickEvents: キーでは題名の行のボタンで切り替える
          <img
            key={id}
            className={styles.image}
            data-over={over}
            src={url(id)}
            alt=""
            draggable={false}
            onLoad={e => {
              const { naturalWidth: w, naturalHeight: h } = e.currentTarget
              setNatural({ id, size: { w, h } })
            }}
            onClick={e => {
              if (!over) return
              const r = e.currentTarget.getBoundingClientRect()
              toggle({ x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height })
            }}
          />
        )}
      </div>
    ),
  }
}
