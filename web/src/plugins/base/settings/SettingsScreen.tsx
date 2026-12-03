// 設定画面の中身: 左に設定カテゴリの一覧（UI マッピングがスロット settings-categories に置いたウィジェット。題名は定義の settingsCategory.title）、右に選んだ設定カテゴリのウィジェットの中身。
// 押した設定カテゴリに右の中身が切り替わる（選んでいる設定カテゴリは画面の中で持ち、UI マッピングから無くなれば先頭の設定カテゴリ）。
// ダイアログに頼らないので、ほかの置き場にもそのまま置ける（要素の id は置いた所ごとに振る）。設定を書くコマンドは stage で行う。
// 「配置で見る」で絞るプラグインも画面の中で持ち、押せば配置の設定カテゴリへ移る（一覧で設定カテゴリを選び直せば、絞るのをやめる）
import { type ReactNode, useState } from "react"
import { useT } from "../../../ui/i18n"
import { useLayout, useUiCatalog } from "../../../ui/store-context"
import { SideTabs } from "../utils/SideTabs"
import { ArrangementFocusProvider } from "./arrangement-focus"
import { ARRANGEMENT_CATEGORY } from "./categories"
import { SETTINGS_CATEGORIES } from "./settings-screen"

// initial は、初めに選んでおく設定カテゴリのウィジェットの id（無ければ先頭）
export function SettingsScreen({ initial }: { initial?: string } = {}) {
  const t = useT() // 題名はほかのプラグインの文言の鍵でもある
  const widgets = useUiCatalog().widgets
  const categories = (useLayout().slots[SETTINGS_CATEGORIES] ?? []).flatMap(id => {
    const def = widgets.get(id)
    const View = def?.view as (() => ReactNode) | undefined
    return def?.settingsCategory && View ? [{ id, title: t(def.settingsCategory.title), View }] : []
  })
  const [current, setCurrent] = useState<string | undefined>(initial)
  const [focused, setFocused] = useState<string | null>(null)
  const shown = categories.find(s => s.id === current) ?? categories[0]
  if (!shown) return null
  const focus = {
    plugin: focused,
    show: (plugin: string) => {
      setFocused(plugin)
      setCurrent(ARRANGEMENT_CATEGORY.id)
    },
    clear: () => setFocused(null),
  }
  return (
    <ArrangementFocusProvider value={focus}>
      <SideTabs
        tabs={categories}
        selected={shown.id}
        onSelect={id => {
          setFocused(null)
          setCurrent(id)
        }}
      >
        <shown.View />
      </SideTabs>
    </ArrangementFocusProvider>
  )
}
