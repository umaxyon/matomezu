// 読めない物が移った・戻ったときと、データの形を移し替えたときの知らせ（窓が読み直したあと 1 回）: 移った物の数と訳ごとの数（多い順に 3 行まで、残りは「ほか」）と、戻った物の数と、
// 移し替えたページとレコードの数（プラグインごと）のダイアログ。
// 移った物が在れば［閉じる］［見る］（読めない物のフォルダを開く）、戻っただけなら［閉じる］だけ。訳に無効のプラグインが在れば、間に［設定を開く］
// （設定画面のプラグインの設定カテゴリを開く。無効のプラグインが 1 つなら、その行に絞る。ビジターの窓では出さない）。閉じたら、同じ窓では二度と出さない（閉じた印はプラグイン状態 unreadable-notice-closed）。
// 何を知らせるかはホストクライアントが決めて運ぶ（自分の設定で無効にして移った分は除いてある）

import { isVisitor } from "../../../core/actor"
import { currentScreen } from "../../../core/window"
import { useCommand } from "../../../ui/commands"
import { useMessages } from "../../../ui/i18n"
import { defineWidget } from "../../../ui/layout"
import { usePluginState, useSetPluginState } from "../../../ui/plugin-state-hooks"
import { useActor, useMatomezuState } from "../../../ui/store-context"
import { Confirm, Notice } from "../dialog-host/Confirm"
import { kit } from "../kit"
import { PLUGINS_CATEGORY } from "../settings/categories"
import { usePluginTitle } from "../settings/hooks"
import { useOpenSettings } from "../settings/open-settings"
import { usePutViewInside } from "../window/views-inside-hooks"
import { useUnreadableNotice } from "./hooks"
import { NO_TYPE } from "./library-rows"
import { pluginGuidesOf, useReasonOf, useReasonText } from "./reasons"
import { LIBRARY_SCREEN, LIBRARY_UNREADABLE_OPEN } from "./screen"
import { NOTICE_CLOSED, UNREADABLE_NOTICE_CLOSED } from "./state"

// 名前を出す訳の行の数（ほかは数だけ）
const SHOWN_REASONS = 3

function UnreadableNoticeView() {
  const notice = useUnreadableNotice()
  const closed = usePluginState(kit, UNREADABLE_NOTICE_CLOSED) === NOTICE_CLOSED
  const setClosed = useSetPluginState(kit, UNREADABLE_NOTICE_CLOSED)
  const t = useMessages(kit)
  const reasonOf = useReasonOf()
  const reasonText = useReasonText()
  const settable = !isVisitor(useActor())
  const pluginTitle = usePluginTitle()
  const items = (notice?.moved ?? []).map(m => ({
    reason: reasonOf(m.code, m.type ?? NO_TYPE, m.owners ?? []),
    count: m.count,
  }))
  const disabled = pluginGuidesOf(items).filter(g => g.word === "disabled")
  const openSettings = useOpenSettings(PLUGINS_CATEGORY.id, disabled.length === 1 ? disabled[0]?.plugin : undefined)
  const run = useCommand(LIBRARY_UNREADABLE_OPEN.id).run
  // コントロールセンターなど、書庫の画面を中に描くスクリーンの上なら、その画面を出す値を入れてから開く
  const putInside = usePutViewInside(LIBRARY_SCREEN.id)
  const current = useMatomezuState(s => currentScreen(s.window).def)
  const open = () => {
    putInside(current)
    run()
  }
  if (!notice || closed) return null
  const moved = notice.moved.reduce((n, m) => n + m.count, 0)
  // 移し替えたプラグインごとの数（ページとレコードを足す）。訳の行と同じく、多い順に SHOWN_REASONS 行まで、残りは「ほか」
  const migratedCounts = (notice.migrated ?? [])
    .map(m => ({ plugin: m.plugin, count: (m.pages ?? 0) + (m.records ?? 0) }))
    .sort((a, b) => b.count - a.count)
  const migratedRest = migratedCounts.slice(SHOWN_REASONS).reduce((n, m) => n + m.count, 0)
  const migrated = [
    ...migratedCounts
      .slice(0, SHOWN_REASONS)
      .map(m => t("{reason}: {count}", { reason: pluginTitle(m.plugin), count: m.count })),
    ...(migratedRest > 0 ? [t("{count} more", { count: migratedRest })] : []),
  ]
  if (moved === 0 && notice.returned === 0 && migrated.length === 0) return null
  const close = () => setClosed(NOTICE_CLOSED)
  const returned = t("{count} items are readable again and went back", { count: notice.returned })
  const migratedTitle = t("Moved the data to the shape of the new versions")
  if (moved === 0 && migrated.length === 0) return <Notice message={returned} close={t("Close")} onClose={close} />
  if (moved === 0)
    return (
      <Notice
        message={migratedTitle}
        detail={[...migrated, ...(notice.returned > 0 ? [returned] : [])]}
        close={t("Close")}
        onClose={close}
      />
    )
  // 訳の言葉ごとの数（同じプラグインの別のタイプは 1 行にまとめる）。多い順
  const counts = new Map<string, number>()
  for (const { reason, count } of items) {
    const text = reasonText(reason)
    counts.set(text, (counts.get(text) ?? 0) + count)
  }
  const reasons = [...counts].sort((a, b) => b[1] - a[1])
  const rest = reasons.slice(SHOWN_REASONS).reduce((n, [, c]) => n + c, 0)
  return (
    <Confirm
      message={t("{count} items became unreadable and moved to the unreadable folder", { count: moved })}
      detail={[
        ...reasons.slice(0, SHOWN_REASONS).map(([reason, count]) => t("{reason}: {count}", { reason, count })),
        ...(rest > 0 ? [t("{count} more", { count: rest })] : []),
        ...(notice.returned > 0 ? [returned] : []),
        ...(migrated.length > 0 ? [migratedTitle, ...migrated] : []),
      ]}
      ok={t("View")}
      cancel={t("Close")}
      others={
        settable && disabled.length > 0
          ? [
              {
                label: t("Open settings"),
                onClick: () => {
                  close()
                  openSettings()
                },
              },
            ]
          : undefined
      }
      onOk={() => {
        close()
        open()
      }}
      onCancel={close}
    />
  )
}

export const UNREADABLE_NOTICE = defineWidget({
  id: kit.name("unreadable-notice"),
  slots: ["root"],
  view: UnreadableNoticeView,
})
