// 書きかけを預けるフック（matomezu/ui）: 利用者が自由に書き、確定するまで保存しないテキストForm の値を、書きかけ置き場（core/unfinished.ts）に預ける。
// 窓を読み直しても（matomezu でも、利用者がブラウザででも）、同じテキストForm（持ち主のプラグイン・向け先・名前が同じ）を描くと戻る。戻った値はテキストForm に入れるだけで、アクションは行わない
import { useEffect, useRef, useState } from "react"
import { NO_UNFINISHED, type Unfinished, type UnfinishedOn, unfinishedKey } from "../core/unfinished"
import type { Owner } from "./at-hooks"
import { useInstance } from "./store-context"

type At = { on?: UnfinishedOn | undefined; form: string }

// 値をほかの所（プラグイン状態など）に持つテキストForm の書きかけを預ける。text は今の値、saved は今の保存した値（新しく書く物なら空）。
// 描いたとき（鍵ごとに 1 回）、値が saved のままで書きかけがあれば、restore でそれを入れる。値が saved と違う間だけ預け、同じになったら外す。
// 閉じたら（描かなくなったら）外す（取り消した物は戻さない）。外すのは、置き場の物が自分の預けた物のときだけ（同じテキストForm をほかの所にも描いていれば、そちらの物は残す）。
// 返すのは、確定したときに呼ぶ関数（書きかけを外す）
export function useHoldUnfinished(
  kit: Owner,
  at: At,
  saved: string,
  text: string,
  restore: (text: string) => void,
): () => void {
  const instance = useInstance()
  const { on, form } = at
  const key = unfinishedKey({ plugin: kit.id, ...(on ? { on } : {}), form })
  const mine = useRef<Unfinished | null>(null)
  const now = useRef({ text, saved, restore })
  now.current = { text, saved, restore }
  const drop = () => {
    if (mine.current && instance.unfinished(key) === mine.current) instance.dropUnfinished(key)
    mine.current = null
  }
  // biome-ignore lint/correctness/useExhaustiveDependencies: 鍵ごとに 1 回だけ戻す（値は now で読む）
  useEffect(() => {
    const held = instance.unfinished(key)
    if (held !== NO_UNFINISHED && now.current.text === now.current.saved) now.current.restore(held.text)
    return drop
  }, [key, instance])
  // biome-ignore lint/correctness/useExhaustiveDependencies: 鍵・値・保存した値が変わったときだけ写す
  useEffect(() => {
    if (text === saved) return drop()
    const held: Unfinished = { plugin: kit.id, ...(on ? { on } : {}), form, text }
    instance.holdUnfinished(held)
    mine.current = held
  }, [key, text, saved, instance])
  return drop
}

const NOT_WRITING: unique symbol = Symbol("not writing")

// 値も持つ版: テキストForm の値と、値を変える関数と、確定したときに呼ぶ関数。書いていない間は saved を値にし（saved が変われば合わせる）、
// 書いた値が saved に追いついたら、書いていない間に戻る。書きかけの預け方は useHoldUnfinished
export function useUnfinishedText(
  kit: Owner,
  at: At,
  saved: string,
): readonly [text: string, setText: (text: string) => void, settle: () => void] {
  const key = unfinishedKey({ plugin: kit.id, ...(at.on ? { on: at.on } : {}), form: at.form })
  const [typed, setTyped] = useState<{ key: string; text: string | typeof NOT_WRITING }>({ key, text: NOT_WRITING })
  const writing = typed.key === key && typed.text !== NOT_WRITING && typed.text !== saved
  if (typed.key === key && typed.text === saved) setTyped({ key, text: NOT_WRITING })
  const text = writing && typed.text !== NOT_WRITING ? typed.text : saved
  const setText = (next: string) => setTyped({ key, text: next })
  const settle = useHoldUnfinished(kit, at, saved, text, setText)
  return [text, setText, settle] as const
}
