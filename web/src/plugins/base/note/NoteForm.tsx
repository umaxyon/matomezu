// 伝言を書く所の部品（AI に伝えるスタンドで使う）: 文と添える画像のテキストForm、文が長すぎるときの字の数、送れない理由、「読んだら消す」
import { useEffect, useLayoutEffect, useRef } from "react"
import { useMessages } from "../../../ui/i18n"
import { useSettings } from "../../../ui/view-hooks"
import { ImageTextArea } from "../image-attach/ImageTextArea"
import type { ImageBatch } from "../image-attach/image-batch"
import { kit } from "../kit"
import { numberText } from "../utils/shown-time"
import { NOTE_TEXT_MAX, noteTextOver } from "./length"
import styles from "./NoteForm.module.css"
import stand from "./NoteStand.module.css"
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
  onImageBatch,
  batches,
  onImageRemove,
  placeholder,
  label,
  autoFocus,
  readOnly,
}: {
  value: string
  onChange: (v: string) => void
  images: readonly string[]
  onImagesAdded: (assets: readonly string[], batch: ImageBatch) => void // 置き終えた画像（置く間に変わった状態に足せるよう、足した分だけ渡す）
  onImageBatch: (batch: ImageBatch, running: boolean) => void // 画像を置き始めた・置き終えた
  batches: readonly ImageBatch[] | undefined // 置いている最中のまとまり（スタンドの状態の物。無ければ無し）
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
      onBatch={onImageBatch}
      batches={batches ?? []}
      onRemove={onImageRemove}
    />
  )
}

// 送り先に送れない理由 reason と、伝言を送れないこと
export function CannotSend({ reason }: { reason: string }) {
  const t = useMessages(kit)
  return (
    <p className={stand.none} role="status">
      {reason}
      <br />
      {t("A note cannot be sent")}
    </p>
  )
}

// 文が伝言の上限を超えている間だけ出す、字の数と超えた数（伝言も再送も押せない理由）
export function NoteOver({ text }: { text: string }) {
  const t = useMessages(kit)
  const { lang } = useSettings()
  const over = noteTextOver(text)
  if (over === 0) return null
  return (
    <p className={stand.none} role="status">
      {t("{count} / {limit} characters · {over} over", {
        count: numberText(text.length, lang),
        limit: numberText(NOTE_TEXT_MAX, lang),
        over: numberText(over, lang),
      })}
    </p>
  )
}

// 「読んだら消す」のチェックボックス
export function RemoveOnRead({
  checked,
  disabled,
  onChange,
}: {
  checked: boolean
  disabled: boolean
  onChange: (checked: boolean) => void
}) {
  const t = useMessages(kit)
  return (
    <label className={stand.removeOnRead}>
      <input type="checkbox" checked={checked} disabled={disabled} onChange={e => onChange(e.target.checked)} />
      {t("Remove when read")}
    </label>
  )
}
