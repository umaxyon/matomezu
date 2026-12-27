// ヘルプセンターの一覧の、マニュアルの入口の行
import { useMessages } from "../../plugin-api/ui"
import { UsageTourRow } from "../base/ui"
import { FOLDER } from "."
import { kit } from "./kit"

export function ManualsRow() {
  const t = useMessages(kit)
  return <UsageTourRow title={t("Manuals")} systemFolder={FOLDER.id} />
}
