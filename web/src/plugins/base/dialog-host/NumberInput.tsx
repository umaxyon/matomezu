// 数の入力Form: 打った字を持ち、数として読めて accepts が受ける数なら、打つたびに onTyped で知らせる。打ってから外へ出たら（enterLeaves なら Enter でも）、
// 受ける数なら onLeave でその数を知らせて字をその数の字にし、受けない字なら onLeave で NOT_A_NUMBER を知らせて字を value に戻す。
// 打っていなければ、外へ出ても知らせず、外で value が変わればその数の字にする。
// leavesOnClose なら、打ってから外へ出ないまま入力Form が消えるとき（ダイアログを閉じるときなど）にも、受ける数を onLeave で知らせる。
// 内蔵ブラウザで AI が打ったかもしれない字を戻したら（useOnUnmount の undo）、onTyped で値を持つ親が合わせられるよう、最後に知らせていた数を onUndone で知らせる。
// 字の始めは value を shown で書いた物（無ければそのまま）
import { useState } from "react"
import { useOnUnmount } from "./useOnUnmount"

// 打った字が、数として読めないか、受けない数のとき
export const NOT_A_NUMBER = "not-a-number"

export function NumberInput({
  id,
  label,
  value,
  min,
  max,
  step,
  className,
  disabled,
  enterLeaves = false,
  leavesOnClose = false,
  shown = String,
  accepts = () => true,
  onTyped,
  onUndone,
  onLeave,
}: {
  id?: string
  label?: string // 名前（見える名前の label を htmlFor で付けるなら id を渡し、無くてよい）
  value: number
  min?: number
  max?: number
  step?: number
  className?: string
  disabled?: boolean
  enterLeaves?: boolean // Enter（変換中は除く）で外へ出る（ダイアログの中では Enter で決めるので出さない）
  leavesOnClose?: boolean // 選び直しや key の変わりでも消える所（スライドの入力）では使わない
  shown?: (n: number) => string
  accepts?: (n: number) => boolean
  onTyped?: (n: number) => void
  onUndone?: (n: number) => void
  onLeave?: (n: number | typeof NOT_A_NUMBER) => void
}) {
  // 出している字 text・親が知っている数 told（最後に onTyped で知らせた数。まだなら value）・最後に外へ出たあとに打ったか typed・字を合わせた value（seen）
  const untouched = () => ({ text: shown(value), told: value, typed: false, seen: value })
  const [kept, setDraft] = useState(untouched)
  // 打っていない間に外で value が変わったら、字を合わせる
  const moved = !kept.typed && !Object.is(kept.seen, value)
  const draft = moved ? untouched() : kept
  if (moved) setDraft(draft)
  const { text } = draft
  const read = (s: string): number | typeof NOT_A_NUMBER => {
    const n = Number(s)
    return s.trim() === "" || !Number.isFinite(n) || !accepts(n) ? NOT_A_NUMBER : n
  }
  useOnUnmount(
    () => {
      const n = read(text)
      if (leavesOnClose && draft.typed && n !== NOT_A_NUMBER) onLeave?.(n)
    },
    {
      value: draft,
      restore: was => {
        setDraft(was)
        onUndone?.(was.told)
      },
    },
  )
  return (
    <input
      id={id}
      aria-label={label}
      type="number"
      min={min}
      max={max}
      step={step}
      className={className}
      value={text}
      disabled={disabled}
      onChange={e => {
        const n = read(e.target.value)
        setDraft({ ...draft, text: e.target.value, told: n === NOT_A_NUMBER ? draft.told : n, typed: true })
        if (n !== NOT_A_NUMBER) onTyped?.(n)
      }}
      onBlur={() => {
        if (!draft.typed) return
        const n = read(text)
        setDraft({ ...draft, text: shown(n === NOT_A_NUMBER ? value : n), typed: false, seen: value })
        onLeave?.(n)
      }}
      onKeyDown={e => {
        if (enterLeaves && e.key === "Enter" && !e.nativeEvent.isComposing) e.currentTarget.blur()
      }}
    />
  )
}
