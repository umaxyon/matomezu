// 字のアンカー（ビューが字を描く要素。stand/anchor-context.tsx の useAnchorTextRef）の、引き方の形と、描いた字とページの今の字の位置を照らす所。
// 字の変わる前と今とでスパンを写す carrySpan は、書きかけの伝言のスパンも使う
import { followSpan, GONE, type TextSpan, textChanges } from "../../../core/text-span"

// 字のアンカー: ビューが字を描く要素の上の、スパン ⇔ Range の引き方（フィールド 1 つ分）と、スタンドの立て方
// （いつも立てる always か、ポインタを乗せている間か書く所 caret が字の中にある間だけ立てる hover）
export type AnchorText = AnchorTextWays & ({ stands: "always" } | { stands: "hover"; caret: number | typeof NO_CARET })
interface AnchorTextWays {
  text: string // 描いた字（ページのフィールドの、描いたときの文字列）
  rangesOf(span: TextSpan): readonly Range[] // 描いた字の位置のスパンの字を描いた所（行ごとなど、いくつにも分かれる。描いていなければ空）
  spanOf(range: Range): TextSpan | typeof NO_SPAN // 要素の中の Range の字の、描いた字の位置のスパン（描いた字に当たらなければ NO_SPAN）
}
// Range の字が、原文の字に当たらない
export const NO_SPAN = "none"
// 字を書いていない（書く所が無い。描いた字の位置で知らせる書く所の代わり）
export const NO_CARET = "none"

// 知らせた字のアンカー: 要素と、引き方と、ページの今の字と描いた字の違いで写す関数
export type HeldText = AnchorText & {
  el: Element
  toDrawn(span: TextSpan): TextSpan | typeof GONE // 今の字の位置 → 描いた字の位置
  toNow(span: TextSpan): TextSpan | typeof GONE // 描いた字の位置 → 今の字の位置（字が違えば GONE）
}

// 要素 el の字のアンカー drawn を、ページの今の字 now と照らす形にする（違いは使うときに 1 回だけ求める）
export function heldText(el: Element, drawn: AnchorText, now: string): HeldText {
  const there = once(() => textChanges(now, drawn.text))
  return {
    ...drawn,
    el,
    toDrawn: span => (now === drawn.text ? span : followSpan(span, there())),
    toNow: span => carrySpan(span, drawn.text, now),
  }
}

// 初めて呼んだときだけ make を行い、そのあとは同じ値を返す関数
function once<T>(make: () => T): () => T {
  let made: { value: T } | undefined
  return () => {
    if (!made) made = { value: make() }
    return made.value
  }
}

// 字 before の上のスパン span を、字 now の上へ写す（字が変わっていなければそのまま。写した所の字が span の字と違えば GONE）
export function carrySpan(span: TextSpan, before: string, now: string): TextSpan | typeof GONE {
  if (before === now) return span
  const at = followSpan(span, textChanges(before, now))
  return at !== GONE && now.slice(at.start, at.end) === before.slice(span.start, span.end) ? at : GONE
}
