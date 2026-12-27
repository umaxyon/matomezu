// 原本を開いたとき、書名の横に読み取り専用と示す
import { NO_BACKYARD_ENTRY, useBackyardEntry, useBook, useMessages } from "../../plugin-api/ui"
import { ORIGINALS } from "."
import { kit } from "./kit"

export function ManualNotice() {
  const t = useMessages(kit)
  const entry = useBackyardEntry(useBook())
  return entry !== NO_BACKYARD_ENTRY && entry.backyard === ORIGINALS.id ? <span>{t("Read-only")}</span> : null
}
