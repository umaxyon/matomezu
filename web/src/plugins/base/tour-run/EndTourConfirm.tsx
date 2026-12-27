// 「ツアーを終えますか？」の確認: 始めた所へ戻るか、ツアーを続けるか。others はほかの終え方のボタン
import type { ComponentProps } from "react"
import { useMessages } from "../../../ui/i18n"
import { Confirm } from "../dialog-host/Confirm"
import { kit } from "../kit"

// 枠の幅（3 つのボタンを 1 行に並べる）
const WIDTH = 440

export function EndTourConfirm(props: Pick<ComponentProps<typeof Confirm>, "others" | "onOk" | "onCancel">) {
  const t = useMessages(kit)
  return (
    <Confirm
      message={t("End the tour?")}
      ok={t("Back to where you started")}
      cancel={t("Continue the tour")}
      width={WIDTH}
      {...props}
    />
  )
}
