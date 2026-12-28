// 包んだ所の中にだけ重ねるモーダル: children が覆われる中身で、shown の間、その上の真ん中に Confirm と同じ見た目の枠（文 message・行 detail・中身 content・ボタンの並び actions）を出す。
// 窓の全体（top layer）には出さないので、描いたまま隠しているスクリーンやコンテンツエリアの画面の中では、中身と一緒に隠れる。出し入れしても中身は描いたまま。
// 出している間、中身を薄く暗くして押せなくする（inert）。covers が content-area なら、コントロールセンターのコンテンツエリアの全部（フッタフレームも）を覆う（コンテンツエリアの外では、包んだ所だけ）。
// 出たときに焦点は移さない（利用者の操作でなく、物の様子で出るため。ほかで打っているキーが当たらないように）。焦点が枠の中にある間、Escape は onClose（無ければ何もしない）で、どのキーも後ろのキーバインドには渡さない
import type { ReactNode } from "react"
import { keysStopped, ModalCard, modalFrameClass } from "../dialog-host/Confirm"
import { FLOATING_WINDOW } from "../utils/floating"
import styles from "./AreaModal.module.css"
import { useControlCenterCover } from "./maximize"

// 出している間の枠の中身
type Shown = {
  shown: true
  message: string
  detail?: readonly string[] // 文の下に、1 つずつ行にして出す
  content?: ReactNode // 文と行の下に置く物
  actions: ReactNode // 枠の下に並べるボタン
  onClose?: () => void // 焦点が枠の中にある間の Escape
}

export function AreaModal(
  props: (Shown | { shown: false }) & {
    covers?: "area" | "content-area" // 覆う所（既定は包んだ所だけ）
    children: ReactNode
  },
) {
  const { shown, covers = "area", children } = props
  useControlCenterCover(shown && covers === "content-area")
  return (
    <div className={styles.areaModal}>
      <div className={styles.areaContent} inert={shown} aria-hidden={shown}>
        {children}
      </div>
      {props.shown && (
        <div className={styles.areaBackdrop}>
          <div
            {...FLOATING_WINDOW}
            role="alertdialog"
            aria-label={props.message}
            className={modalFrameClass}
            onKeyDown={keysStopped(props.onClose)}
          >
            <ModalCard message={props.message} detail={props.detail} content={props.content}>
              {props.actions}
            </ModalCard>
          </div>
        </div>
      )}
    </div>
  )
}
