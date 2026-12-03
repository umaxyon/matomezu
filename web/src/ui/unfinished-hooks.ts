// 書きかけを預けるフック（matomezu/ui）: 利用者が自由に書き、確定するまで保存しないテキストForm の値を、書きかけ置き場（core/unfinished.ts）に預ける。
// 窓を読み直しても、同じテキストForm（持ち主のプラグイン・向け先・名前が同じ）を描くと戻る。戻った値はテキストForm に入れるだけで、アクションは行わない
import { useEffect, useRef, useState } from "react"
import { NO_UNFINISHED, type Unfinished, type UnfinishedOn, unfinishedKey } from "../core/unfinished"
import type { Owner } from "./at-hooks"
import { useInstance } from "./store-context"

interface Held {
  key: string
  saved: string // 今の、保存した値
  text: string // テキストForm の値
  base: string // 書き始めたときの、保存した値
}

// テキストForm の値と、値を変える関数と、確定したときに呼ぶ関数（書きかけを外す）。saved は今の保存した値（新しく書く物なら空）。
// 書きかけがあれば、それから始める。値が saved と違う間だけ預け、saved に戻ったら外す。書いていない間に saved が変われば、値もそれに合わせる。
// テキストForm を閉じたら（描かなくなったら）外す（取り消した物は戻さない）。自分の kit を渡し、持ち主は kit のプラグイン。
// 値をほかの所（プラグイン状態など）に持つテキストForm は、kept にその値と変える関数を渡す（戻った書きかけは、描いたときに kept.setText で入れる。値は kept の物）
export function useUnfinishedText(
  kit: Owner,
  at: { on?: UnfinishedOn | undefined; form: string },
  saved: string,
  kept?: { text: string; setText: (text: string) => void },
): readonly [text: string, setText: (text: string) => void, settle: () => void] {
  const instance = useInstance()
  const { on, form } = at
  const key = unfinishedKey({ plugin: kit.id, ...(on ? { on } : {}), form })
  const start = (): Held => {
    const held = instance.unfinished(key)
    return held === NO_UNFINISHED || kept
      ? { key, saved, text: kept ? kept.text : saved, base: saved }
      : { key, saved, text: held.text, base: held.base }
  }
  const [state, setState] = useState(start)
  let now = state
  if (now.key !== key) now = start()
  if (kept && kept.text !== now.text) now = { ...now, text: kept.text }
  if (now.saved !== saved) {
    const writing = now.text !== now.saved
    now = writing || kept ? { ...now, saved } : { ...now, saved, text: saved, base: saved }
  }
  if (now !== state) setState(now)
  const latest = useRef(now)
  latest.current = now

  const hold = (h: Held) => {
    if (h.text === h.saved) instance.dropUnfinished(h.key)
    else instance.holdUnfinished({ plugin: kit.id, ...(on ? { on } : {}), form, text: h.text, base: h.base })
  }
  const setText = (text: string) => {
    const was = latest.current
    const next = { ...was, text, base: was.text === was.saved ? was.saved : was.base }
    latest.current = next
    setState(next)
    hold(next)
    kept?.setText(text)
  }
  // 描いている間は預け、閉じたら外す（描き直しても、預けた物を残す）。値をほかの所に持ち、まだ書いていなければ、戻った書きかけをそこに入れる
  // biome-ignore lint/correctness/useExhaustiveDependencies: 鍵が変わったときだけ預け直す（値は latest で読む）
  useEffect(() => {
    const h = latest.current
    const held: Unfinished | typeof NO_UNFINISHED = kept ? instance.unfinished(key) : NO_UNFINISHED
    if (held !== NO_UNFINISHED && h.text === h.saved) {
      const next = { ...h, text: held.text, base: held.base }
      latest.current = next
      setState(next)
      kept?.setText(held.text)
    }
    hold(latest.current)
    return () => instance.dropUnfinished(key)
  }, [key, instance])

  const settle = () => instance.dropUnfinished(latest.current.key)
  return [now.text, setText, settle] as const
}
