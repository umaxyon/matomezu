// 伝言を書く所の部品（AI に伝えるスタンドで使う）: 文と添える画像のテキストForm
import { useEffect, useLayoutEffect, useRef } from "react"
import { ImageTextArea } from "../image-attach/ImageTextArea"
import styles from "./NoteForm.module.css"
import { NOTE_IMAGES_MAX } from "./note"
import { NOTE_TEXT_KEY_SCOPE } from "./send"

// 文のテキストForm: 幅は置いた所の幅で折り返し、5 行の高さから、書いた分だけ下へ伸びる（画面の高さの上限からは中で巻く）。
// テキストForm そのものが画像の貼り付けと落とすを受け、下に縮めた絵と［添付＋］を並べる（ImageTextArea）。
// 名乗る範囲 NOTE_TEXT_KEY_SCOPE の Mod+Enter で送る（コマンド note-send）
export function GrowingText({
  value,
  onChange,
  images,
  onImagesAdded,
  onImageRemove,
  placeholder,
  label,
  autoFocus,
  readOnly,
}: {
  value: string
  onChange: (v: string) => void
  images: readonly string[]
  onImagesAdded: (assets: readonly string[]) => void // 置き終えた画像（置く間に変わった状態に足せるよう、足した分だけ渡す）
  onImageRemove: (asset: string) => void
  placeholder: string
  label: string
  autoFocus?: boolean
  readOnly?: boolean
}) {
  const ref = useRef<HTMLTextAreaElement>(null)
  // biome-ignore lint/correctness/useExhaustiveDependencies: 文が変わるたびに高さを測り直す
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    el.style.height = "auto"
    el.style.height = `${el.scrollHeight}px`
  }, [value])
  // 鳥ツールで物を押したら、すぐ書ける（スタンドは測り終えるまで隠れているので、見えてから焦点を入れる）
  useEffect(() => {
    if (!autoFocus) return
    let frame = 0
    const tryFocus = () => {
      const el = ref.current
      if (!el) return
      el.focus()
      if (document.activeElement !== el) frame = requestAnimationFrame(tryFocus)
    }
    tryFocus()
    return () => cancelAnimationFrame(frame)
  }, [autoFocus])
  return (
    <ImageTextArea
      ref={ref}
      className={styles.text}
      rows={5}
      readOnly={readOnly}
      value={value}
      placeholder={placeholder}
      aria-label={label}
      onChange={e => onChange(e.target.value)}
      data-key-scope={NOTE_TEXT_KEY_SCOPE.id}
      images={images}
      max={NOTE_IMAGES_MAX}
      onAdded={onImagesAdded}
      onRemove={onImageRemove}
    />
  )
}
