// 注意書きのビュー: 左の帯と薄い塗りを文字の色（--notice-band）で描き、題と本文を notice-size.ts の並びのとおりに置く。
// 文字の色を持てば、題の頭（題が無ければ本文の頭）に文字の色の絵（色の丸に、base の色なら ✓ i ! × の印。ほかの色は丸だけ）を描く
import type { CSSProperties } from "react"
import type { ItemViewProps } from "../../../plugin-api/ui"
import { textColorId } from "../../base"
import { OneLineText, RichText } from "../../base/ui"
import styles from "./NoticeView.module.css"
import { type NoticeProps, noticeContent, noticeVars } from "./notice"
import { noticeLayout } from "./notice-size"

// base の文字の色（本文に書く名前）ごとの、丸の中の印（16×16 の中の白い線）
const MARK_PATHS: Readonly<Record<string, string>> = {
  [textColorId("success")]: "M4.5 8.2 L7 10.6 L11.5 5.6",
  [textColorId("info")]: "M8 7.2 V11.5 M8 4.6 V4.7",
  [textColorId("warn")]: "M8 4.5 V8.8 M8 11.3 V11.4",
  [textColorId("error")]: "M5.5 5.5 L10.5 10.5 M10.5 5.5 L5.5 10.5",
}

// 文字の色の絵
function NoticeMark({ textColor }: { textColor: string }) {
  const path = MARK_PATHS[textColorId(textColor)]
  return (
    <svg className={styles.mark} viewBox="0 0 16 16" width={16} height={16} aria-hidden="true">
      <circle cx={8} cy={8} r={8} />
      {path !== undefined && <path d={path} />}
    </svg>
  )
}

export function NoticeView({ props, size }: ItemViewProps<NoticeProps>) {
  const content = noticeContent(props)
  const laid = noticeLayout(content, size.w)
  const mark = props.textColor === undefined ? null : <NoticeMark textColor={props.textColor} />
  return (
    <div className={styles.notice} style={noticeVars(props.textColor) as CSSProperties} data-color={props.textColor}>
      <div className={styles.inner}>
        {props.caption !== "" && (
          <div className={styles.title}>
            {mark}
            <OneLineText
              className={styles.caption}
              text={props.caption}
              marks="rich"
              style={{ width: laid.captionW }}
            />
          </div>
        )}
        {props.caption === "" && mark !== null && <div className={styles.headMark}>{mark}</div>}
        {laid.body.length > 0 && (
          <div className={styles.body} style={{ top: laid.bodyY, left: laid.bodyX }}>
            {laid.body.map((line, i) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: 行は本文の順の並びで、並べ替えない
              <div key={i}>
                <RichText line={line} />
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
