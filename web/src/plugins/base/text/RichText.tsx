// 装飾した本文の 1 行（rich.ts の区切りの並び）を描く: 太字は太さ 700、マーカーは字の下半分の帯、色は文字の色の CSS 変数（ステージがブックの要素に置く。無い色なら文字の色のまま）。絵文字は EmojiText

import { Fragment } from "react"
import { EmojiText } from "./EmojiText"
import { MARKER_BACKGROUND } from "./marker"
import { type LineHead, parseRich, type RichLine } from "./rich"
import { textColorVarName } from "./text-colors"

export function RichText({ line }: { line: RichLine }) {
  return (
    <>
      {line.head.kind !== "plain" && <LineHeadMark head={line.head} />}
      <Runs line={line} />
    </>
  )
}

// 行の頭の印の列: 印と空白 1 つを、測ったのと同じ字で描く（rich.ts の headWidth）。折り返した続きの行は、同じ字を見えなくして字の頭をそろえる。
// 印は本文の字でないので、選んで写す字に入れない
function LineHeadMark({ head }: { head: Exclude<LineHead, { kind: "plain" }> }) {
  return (
    <span
      aria-hidden={head.kind === "hang"}
      style={{ whiteSpace: "pre", userSelect: "none", visibility: head.kind === "hang" ? "hidden" : undefined }}
    >
      {`${head.mark} `}
    </span>
  )
}

function Runs({ line }: { line: RichLine }) {
  return line.runs.map((r, i) =>
    !r.bold && !r.marker && r.color === null ? (
      // biome-ignore lint/suspicious/noArrayIndexKey: 区切りは本文の順の並びで、並べ替えない
      <EmojiText key={i} text={r.text} />
    ) : (
      <span
        // biome-ignore lint/suspicious/noArrayIndexKey: 区切りは本文の順の並びで、並べ替えない
        key={i}
        style={{
          fontWeight: r.bold ? 700 : undefined,
          backgroundImage: r.marker ? MARKER_BACKGROUND : undefined,
          color: r.color === null ? undefined : `var(${textColorVarName(r.color)}, inherit)`,
        }}
      >
        <EmojiText text={r.text} />
      </span>
    ),
  )
}

// 文字の装飾を読む文字 text を、改行を残して描く（行をどう並べるかは、呼ぶ側の white-space に任せる。EmojiText と同じ）
export function RichString({ text }: { text: string }) {
  return parseRich(text, "rich").map((line, i) => (
    // biome-ignore lint/suspicious/noArrayIndexKey: 行は文字の順の並びで、並べ替えない
    <Fragment key={i}>
      {i > 0 && "\n"}
      <RichText line={line} />
    </Fragment>
  ))
}
