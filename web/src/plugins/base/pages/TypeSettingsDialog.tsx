// タイプの設定のダイアログ（題は「ツリー設定」のようにタイプの名前を付ける）: ページのタイプが選んだ設定の項目のうち、タイプとアイテムのプラグインが定義した物（pageSettingDefsIn の type）を
// 名前の列のある行に並べ、その下にタイプが足すコンポーネント（pageSettingsPanes。フィールドを書けるかを書かずに確かめる関数を渡す）を置く。
// どれも変えたらすぐ書くので、見出しの行には閉じるボタンだけを置く。認可ステップが page-update を止めていれば（ロックなど）どれも押せない

import type { MessageKey } from "../../../core/catalog"
import { NO_PAGE } from "../../../core/stage"
import { useMessages } from "../../../ui/i18n"
import { type DialogProps, NO_HELP } from "../../../ui/plugin"
import { useCatalog, useUiCatalog } from "../../../ui/store-context"
import { NO_PERMISSION, useAllowed, usePageById, useTryPerform } from "../../../ui/view-hooks"
import { NO_LINE_LABEL, typeSettingLinesOf } from "../book-settings"
import { useSettingControls } from "../book-settings/SettingControls"
import { Dialog } from "../dialog-host/Dialog"
import { ActionButton, Fields } from "../dialog-host/FormParts"
import { useRefusalText } from "../dialog-host/refusal-hooks"
import { kit } from "../kit"
import { SettingLineGroup } from "../settings/SettingLine"
import { helpOf } from "../settings/SettingRow"
import type { TypeSettingsArgs } from "./commands"
import { PAGE_UPDATE } from "./page-update"

export function TypeSettingsDialog({ args, onClose }: DialogProps<TypeSettingsArgs>) {
  const t = useMessages(kit)
  const catalog = useCatalog().core
  const ui = useUiCatalog()
  const found = usePageById(args.page)
  const tryPerform = useTryPerform()
  const refusalText = useRefusalText()
  const update = useAllowed(PAGE_UPDATE.id, { page: args.page })
  const blocked = !update.ok && update.permission !== NO_PERMISSION
  const lines = found === NO_PAGE ? [] : typeSettingLinesOf(catalog, found.type)
  // 行の名前を替えた項目（1 つの行）と、2 つめから小さな名前を替えた項目の、名前
  const labels = new Map(
    lines.flatMap(line =>
      line.items.flatMap((item, i): [string, string][] => {
        const own = i === 0 && line.items.length === 1 ? line.label : item.label
        return own === NO_LINE_LABEL ? [] : [[item.def.id, t(own as MessageKey)]]
      }),
    ),
  )
  const controls = useSettingControls(
    { of: "page", page: found },
    lines.flatMap(l => l.items.map(i => i.def.id)),
    labels,
  )
  const controlOf = new Map(controls.map(c => [c.key, c]))
  if (found === NO_PAGE) return null
  const page = found
  const Pane = ui.pageSettingsPanes.get(page.type)
  const typeTitle = catalog.pageTypes.get(page.type)?.title
  return (
    <Dialog
      title={typeTitle === undefined ? t("Type settings") : t("{type} settings", { type: t(typeTitle) })}
      width={TYPE_SETTINGS_WIDTH}
      onClose={onClose}
      actions={<ActionButton onClick={onClose}>{t("Close")}</ActionButton>}
    >
      <Fields disabled={blocked}>
        {lines.map(line => {
          const shown = line.items.flatMap(i => controlOf.get(i.def.id) ?? [])
          const helps = line.items.flatMap(i => {
            const help = helpOf(i.def, t)
            return help === NO_HELP ? [] : [help]
          })
          return (
            <SettingLineGroup
              key={line.items[0]?.def.id}
              label={line.label === NO_LINE_LABEL ? "" : t(line.label as MessageKey)}
              help={helps.length > 0 ? helps.join(" ") : NO_HELP}
              controls={shown}
            />
          )
        })}
        {Pane && (
          <Pane
            page={page}
            disabled={blocked}
            refused={fields => refusalText(tryPerform(PAGE_UPDATE.id, { fields }, { page: page.id }), "probe")}
          />
        )}
      </Fields>
    </Dialog>
  )
}

// ダイアログの幅（px。項目の行が「？」込みで 1 行に収まる幅）
export const TYPE_SETTINGS_WIDTH = 420
