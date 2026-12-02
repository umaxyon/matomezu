// スパンの持ち手（ビューが字を描く要素。stand/anchors.tsx の useSpanHost）の、引き方の形と、描いた字とページの今の字の位置を照らす所
import { followSpan, GONE, type TextSpan, textChanges } from "../../../core/text-span"

// スパンの持ち手: ビューが字を描く要素の上の、スパン ⇔ Range の引き方（フィールド 1 つ分）
export interface SpanHost {
  text: string // 描いた字（ページのフィールドの、描いたときの文字列）
  stands: "always" | "hover" // スタンドの立て方
  rangesOf(span: TextSpan): readonly Range[] // 描いた字の位置のスパンの字を描いた所（行ごとなど、いくつにも分かれる。描いていなければ空）
  spanOf(range: Range): TextSpan | typeof NO_SPAN // 要素の中の Range の字の、描いた字の位置のスパン（描いた字に当たらなければ NO_SPAN）
}
// Range の字が、原文の字に当たらない
export const NO_SPAN = "none"

// 知らせた持ち手: 要素と、引き方と、ページの今の字と描いた字の違いで写す関数
export interface HeldHost {
  el: Element
  host: SpanHost
  toDrawn(span: TextSpan): TextSpan | typeof GONE // 今の字の位置 → 描いた字の位置
  toNow(span: TextSpan): TextSpan | typeof GONE // 描いた字の位置 → 今の字の位置（字が違えば GONE）
}

// 要素 el の持ち手 host を、ページの今の字 now と照らす形にする（違いは使うときに 1 回だけ求める）
export function heldHost(el: Element, host: SpanHost, now: string): HeldHost {
  const there = once(() => textChanges(now, host.text))
  const back = once(() => textChanges(host.text, now))
  return {
    el,
    host,
    toDrawn: span => (now === host.text ? span : followSpan(span, there())),
    toNow: span => {
      if (now === host.text) return span
      const at = followSpan(span, back())
      return at !== GONE && now.slice(at.start, at.end) === host.text.slice(span.start, span.end) ? at : GONE
    },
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
