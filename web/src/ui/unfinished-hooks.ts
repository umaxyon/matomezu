// 書きかけを預けるフック（matomezu/ui）: 利用者が自由に書き、確定するまで保存しないテキストForm の値を、書きかけ置き場（core/unfinished.ts）に預ける。
// 窓を読み直しても（matomezu でも、利用者がブラウザででも）、同じテキストForm（持ち主のプラグイン・向け先・名前が同じ）を描くと戻る。戻った値はテキストForm に入れるだけで、アクションは行わない
import { type RefObject, useEffect, useRef, useState } from "react"
import { NO_UNFINISHED, type Unfinished, type UnfinishedOn, unfinishedKey } from "../core/unfinished"
import { PANE_TEXT_NOT_KEPT, warnOnce } from "../store/actions"
import type { Owner } from "./at-hooks"
import { useInstance } from "./store-context"

// 内蔵ブラウザの窓で、AI が字を入れうるツールを動かしている間に変わった値を、ツールが終わったら前の値に戻し、トーストで知らせる（AI が打った物かもしれないので、利用者の物として書かない）。
// value は今の値、key は持ち主を見分ける物（変われば、覚えた値を捨てる）。返すのは、ツールが始まった時の値（動いていなければ null）
export function useUndoPaneTyping<T>(
  key: string,
  value: T,
  restore: (value: T) => void,
): RefObject<{ value: T } | null> {
  const instance = useInstance()
  const now = useRef({ value, restore })
  now.current = { value, restore }
  const before = useRef<{ value: T } | null>(null)
  // biome-ignore lint/correctness/useExhaustiveDependencies: 値と restore は now で読む
  useEffect(() => {
    const follow = () => {
      if (instance.paneSending() === "typing") {
        before.current ??= { value: now.current.value }
        return
      }
      const was = before.current
      before.current = null
      if (was === null || now.current.value === was.value) return
      now.current.restore(was.value)
      warnOnce(instance.state.getState(), instance.actions, PANE_TEXT_NOT_KEPT)
    }
    follow()
    const stop = instance.watchPaneSending(follow)
    return () => {
      stop()
      before.current = null
    }
  }, [key, instance])
  return before
}

type At = { on?: UnfinishedOn | undefined; form: string }

// 値をほかの所（プラグイン状態など）に持つテキストForm の書きかけを預ける。text は今の値、saved は今の保存した値（新しく書く物なら空）。
// 描いたとき（鍵ごとに 1 回）、値が saved のままで、読み直す前の窓から運ばれた書きかけがあれば、restore でそれを入れる（同じ窓のほかの所で書いている物は入れない）。
// 値が saved と違う間だけ預け、同じになったら外す。
// 閉じたら（描かなくなったら）外す（取り消した物は戻さない）。外すのは、置き場の物が自分の預けた物のときだけ（同じテキストForm をほかの所にも描いていれば、そちらの物は残す）。
// 内蔵ブラウザの窓で、AI が字を入れうるツールを動かしている間に変わった値は預けない（戻し方は useUndoPaneTyping）。そのときも restore を呼ぶ（書いていなかったなら saved で）。
// 返すのは、確定したときに呼ぶ関数（書きかけを外す）
export function useHoldUnfinished(
  kit: Owner,
  at: At,
  saved: string,
  text: string,
  restore: (text: string) => void,
): () => void {
  return useHoldUnfinishedWhileWritten(kit, at, saved, text, restore, NEVER)
}
const NEVER = () => false

// 描かなくなっても値を持ち続けるテキストForm の版（base の中だけで使う）: 描かなくなったとき、written（預けた文を、まだ書いている物として持っているか）が真なら外さず、
// 偽になったら無い物とする。written は描かなくなったあとも呼ぶので、今の値を読む関数にする
export function useHoldUnfinishedWhileWritten(
  kit: Owner,
  at: At,
  saved: string,
  text: string,
  restore: (text: string) => void,
  written: (text: string) => boolean,
): () => void {
  const instance = useInstance()
  const { on, form } = at
  const key = unfinishedKey({ plugin: kit.id, ...(on ? { on } : {}), form })
  const mine = useRef<Unfinished | null>(null)
  const now = useRef({ text, saved, restore })
  now.current = { text, saved, restore }
  // 書いていないなら undefined（戻すのは、ツールが始まった時の保存した値でなく、今の物）
  const before = useUndoPaneTyping<string | undefined>(key, text === saved ? undefined : text, was =>
    now.current.restore(was ?? now.current.saved),
  )
  const drop = () => {
    if (mine.current && instance.unfinished(key) === mine.current) instance.dropUnfinished(key)
    mine.current = null
  }
  // biome-ignore lint/correctness/useExhaustiveDependencies: 鍵ごとに 1 回だけ戻す（値は now で読む。written は、その鍵を描き始めたときの物）
  useEffect(() => {
    const held = instance.unfinishedToRestore(key)
    const back = held !== NO_UNFINISHED && now.current.text === now.current.saved ? held.text : null
    if (back !== null) {
      now.current.restore(back)
      if (before.current) before.current = { value: back }
    }
    return () => {
      const held = mine.current
      if (held && written(held.text) && instance.unfinished(key) === held) {
        instance.holdUnfinished(held, () => written(held.text))
        mine.current = null
      } else drop()
    }
  }, [key, instance])
  // biome-ignore lint/correctness/useExhaustiveDependencies: 鍵・値・保存した値が変わったときだけ写す
  useEffect(() => {
    const mineNow = before.current ? (before.current.value ?? saved) : text
    if (mineNow === saved) return drop()
    // 戻した書きかけがまだ描かれていない間は、置き場の物のまま（自分の物にすると、描き直しの片付けで外してしまう）
    const there = instance.unfinished(key)
    if (text === saved && there !== NO_UNFINISHED && there.text === mineNow && there !== mine.current) return
    const held: Unfinished = { plugin: kit.id, ...(on ? { on } : {}), form, text: mineNow }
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
