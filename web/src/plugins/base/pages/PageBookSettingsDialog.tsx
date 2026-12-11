// 基本設定のダイアログ: ページの設定（PageSettingsPane）とブックの設定（BookSettingsPane）を、上のタブで切り替える。開くときに選ぶタブは args.tab。
// ページのタブは args.page があるとき、ブックのタブはステージがブックを開いているときに出す。タブが 1 つなら、タブの並びを出さない。
// どのタブも変えたらすぐ書くので、見出しの行には閉じるボタンだけを置く

import { useState } from "react"
import { NO_BOOK } from "../../../store/commands/def"
import { useMessages } from "../../../ui/i18n"
import type { DialogProps } from "../../../ui/plugin"
import { useBook } from "../../../ui/view-hooks"
import { BookSettingsPane } from "../book-look/BookSettingsPane"
import { Dialog } from "../dialog-host/Dialog"
import { ActionButton } from "../dialog-host/FormParts"
import { kit } from "../kit"
import { ScreenRegion } from "../stand/ScreenRegion"
import { SideTabs } from "../utils/SideTabs"
import type { PageBookSettingsArgs } from "./commands"
import { PageSettingsPane } from "./PageSettingsPane"
import { TYPE_SETTINGS_WIDTH } from "./TypeSettingsDialog"

export function PageBookSettingsDialog({ args, onClose }: DialogProps<PageBookSettingsArgs>) {
  const t = useMessages(kit)
  const hasBook = useBook() !== NO_BOOK
  const [selected, setSelected] = useState<string>(args.tab)
  const tabs = [
    ...(args.page === undefined ? [] : [{ id: "page", title: t("Page") }]),
    ...(hasBook ? [{ id: "book", title: t("Book") }] : []),
  ]
  const pane = (tab: string) =>
    tab === "page" && args.page !== undefined ? (
      <PageSettingsPane page={args.page} onClose={onClose} />
    ) : (
      <BookSettingsPane />
    )
  return (
    <Dialog
      title={t("Basic settings")}
      width={TYPE_SETTINGS_WIDTH}
      onClose={onClose}
      actions={<ActionButton onClick={onClose}>{t("Close")}</ActionButton>}
    >
      {tabs.length > 1 ? (
        <SideTabs tabs={tabs} selected={selected} onSelect={setSelected} place="top">
          {/* 選んだタブの中身は、タブごとの画面区画（名前はタブの id から。データに残るので変えない） */}
          <ScreenRegion name={kit.name(`settings-tab-${selected}`)}>{pane(selected)}</ScreenRegion>
        </SideTabs>
      ) : (
        pane(tabs[0]?.id ?? "book")
      )}
    </Dialog>
  )
}
