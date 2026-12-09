// 切り抜くダイアログ（ScrapForm で範囲と倍率を決め、スクラップトレイに入れる）
import { useState } from "react"
import { useShallow } from "zustand/react/shallow"
import { openablePage } from "../../../core/library"
import { useCommand } from "../../../ui/commands"
import { useMessages } from "../../../ui/i18n"
import type { DialogProps } from "../../../ui/plugin"
import { useCatalog, useMatomezuState } from "../../../ui/store-context"
import { useActions } from "../../../ui/view-hooks"
import { Dialog } from "../dialog-host/Dialog"
import { ActionButton, Form } from "../dialog-host/FormParts"
import { kit } from "../kit"
import { LIBRARY_SYSTEM_FOLDER_OPEN } from "../library/screen"
import { refusalMessage } from "../utils/refusal"
import { ScrapForm } from "./ScrapForm"
import { SCRAP_CUT, SCRAP_TRAY, type Scrap, wholePage } from "./scrap"

// 切り抜くダイアログ: 範囲は、はじめはページ全体（等倍）。決めるとスクラップトレイに入れ、書庫をスクラップトレイで開く
export function ScrapCutDialog({ args, onClose }: DialogProps<{ page: string }>) {
  const t = useMessages(kit)
  const catalog = useCatalog().core
  const { perform, showToast } = useActions()
  const openTray = useCommand(LIBRARY_SYSTEM_FOLDER_OPEN.id, { systemFolder: SCRAP_TRAY.id })
  const start = useMatomezuState(
    useShallow(s => {
      const at = openablePage(s, args.page)
      return at ? wholePage(catalog, at.page) : null
    }),
  )
  const [value, setValue] = useState<Scrap | null>(start ? { page: args.page, area: start, scale: 1 } : null)
  const form = "scrap-cut-form"
  return (
    <Dialog
      title={t("Cut out a scrap")}
      large
      onClose={onClose}
      actions={
        <>
          <ActionButton onClick={onClose}>{t("Cancel")}</ActionButton>
          <ActionButton form={form} primary disabled={!value}>
            {t("Put in the tray")}
          </ActionButton>
        </>
      }
    >
      <Form
        id={form}
        fill
        ready={value !== null}
        onSubmit={() => {
          if (!value) return
          const done = perform(SCRAP_CUT.id, value)
          if (!done.ok) {
            showToast({ kind: "warn", message: refusalMessage(catalog, done, kit.message("Cut out a scrap")) })
            return
          }
          onClose()
          // 書庫をスクラップトレイで開く（ブックスクリーンの下の行）
          openTray.run({ systemFolder: SCRAP_TRAY.id })
        }}
      >
        {value && <ScrapForm value={value} onChange={setValue} expandWholePageToMeasured />}
      </Form>
    </Dialog>
  )
}
