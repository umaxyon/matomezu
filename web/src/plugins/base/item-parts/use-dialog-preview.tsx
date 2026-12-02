// アイテムの編集のダイアログが、決める前に選んだ値を、描いているステージエントリに下書きとして重ねて見せるフック
import { useCallback } from "react"
import { NO_OUTERMOST } from "../../../core/folders-tree"
import { NO_DIALOG_PREVIEW } from "../../../store/dialogs"
import { useActions } from "../../../ui/view-hooks"
import { useOutermostOf } from "./parts"

type Fields = Readonly<Record<string, unknown>>

// アイテム item の項目の下書き props（中身も変えるなら content）を重ねる関数を返す。props が null なら、置いた下書きを消す。
// 描く所がステージエントリを開いていなければ、何も重ねない
export function useDialogPreview<P extends Fields = Fields>(item: string): (props: P | null, content?: Fields) => void {
  const outermost = useOutermostOf()
  const { previewDialog } = useActions()
  return useCallback(
    (props, content) =>
      previewDialog(
        props && outermost !== NO_OUTERMOST
          ? { outermost, item, props, ...(content ? { content } : {}) }
          : NO_DIALOG_PREVIEW,
      ),
    [outermost, item, previewDialog],
  )
}
