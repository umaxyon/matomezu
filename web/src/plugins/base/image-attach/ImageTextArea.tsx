// 画像を添えられる複数行のテキストForm: テキストエリア（TextArea）そのものが画像の貼り付けと落とすを受け、その下に添えた画像の縮めた絵（× で外す・押すと大きく見る）と、
// ファイルを選んで足す［添付＋］を並べる。画像はアセットの置き場に置いた id で持ち、並びは呼ぶ側が持つ（足した分は onAdded、外した物は onRemove で知らせる）。
// onLibrary を渡すと、［添付＋］は「画像ファイル…」「書庫の物…」のメニューを出し、「書庫の物…」で onLibrary を呼ぶ。
// readOnly なら、画像を受けず、［添付＋］と × を出さない
import { type ComponentProps, useEffect, useRef, useState } from "react"
import { useMessages } from "../../../ui/i18n"
import { ASSET_MIME_TYPES } from "../assets/kinds"
import { Problem } from "../dialog-host/FormParts"
import { kit } from "../kit"
import { TextArea } from "../text/TextField"
import { belowOf, ChoiceBubble } from "../utils/ChoiceBubble"
import { draggingFiles } from "../utils/dragging-files"
import type { BubbleAt } from "../utils/fit"
import styles from "./ImageTextArea.module.css"
import { ImageThumbs } from "./ImageThumbs"
import { type ImageFailure, useImageAdding } from "./image-adding"
import type { ImageBatch } from "./image-batch"

export function ImageTextArea({
  images,
  max,
  onAdded,
  onRemove,
  onPutting,
  onBatch,
  batches,
  onFailedAway,
  onLibrary,
  attachBusy = false,
  className,
  ...props
}: ComponentProps<typeof TextArea> & {
  images: readonly string[]
  max: number // 添えられる画像の数
  onAdded: (assets: readonly string[], batch: ImageBatch) => void
  onRemove: (asset: string) => void
  onLibrary?: () => void // 書庫の物を添えられる所なら、選び始める
  attachBusy?: boolean // 添えている最中か（終わるまで［添付＋］を押せない）
  onPutting?: (count: number) => void // 置き場に置いている最中の画像の数が変わったら（置き終えるまで送らないダイアログなどが受ける）
  onBatch?: (batch: ImageBatch, running: boolean) => void // 1 回に足した画像を置き始めたら・置き終えたら（描かなくなったあとも知らせる。値をほかの所に持つ伝言が受ける）
  batches?: readonly ImageBatch[] // 置いている最中のまとまり（onBatch で受けて、描き直しても残る所に持つなら渡す。渡さなければ中で覚える）
  onFailedAway?: (why: ImageFailure) => void // 描かなくなったあとに画像を置けなかったら（描いている間は、訳を入力の下に出す）
}) {
  const t = useMessages(kit)
  const adding = useImageAdding(images, max, onAdded, onBatch, batches, onFailedAway)
  useEffect(() => onPutting?.(adding.putting), [adding.putting, onPutting])
  const [over, setOver] = useState(false)
  const choose = useRef<HTMLInputElement>(null)
  const [menu, setMenu] = useState<BubbleAt | null>(null)
  const chooseFile = () => choose.current?.click()
  const room = images.length + adding.putting < max // 画像をまだ足せる
  const writable = !props.readOnly && !props.disabled
  return (
    <div>
      <TextArea
        {...props}
        className={className ? `${styles.text} ${className}` : styles.text}
        data-over={over || undefined}
        onPaste={e => {
          props.onPaste?.(e)
          if (writable && !e.defaultPrevented) adding.pasted(e)
        }}
        onDragOver={e => {
          if (!writable || !draggingFiles(e)) return
          e.preventDefault()
          setOver(true)
        }}
        onDragLeave={() => setOver(false)}
        onDrop={e => {
          setOver(false)
          if (writable) adding.dropped(e)
        }}
      />
      {(images.length > 0 || writable) && (
        <div className={styles.row}>
          <ImageThumbs images={images} {...(writable ? { onRemove } : {})} />
          {writable && (room || onLibrary) && (
            <button
              type="button"
              className={styles.attach}
              disabled={attachBusy}
              onClick={e => (onLibrary ? setMenu(belowOf(e.currentTarget)) : chooseFile())}
            >
              {adding.putting > 0 ? t("Adding…") : t("Attach +")}
            </button>
          )}
        </div>
      )}
      {menu && onLibrary && (
        <ChoiceBubble
          at={menu}
          onClose={() => setMenu(null)}
          choices={[
            ...(room ? [{ label: t("Image file…"), onPick: chooseFile }] : []),
            { label: t("From the library…"), onPick: onLibrary },
          ]}
        />
      )}
      {adding.problem && <Problem>{adding.problem}</Problem>}
      <input
        ref={choose}
        type="file"
        accept={ASSET_MIME_TYPES.join(",")}
        multiple
        hidden
        onChange={e => {
          adding.add([...(e.target.files ?? [])])
          e.target.value = ""
        }}
      />
    </div>
  )
}
