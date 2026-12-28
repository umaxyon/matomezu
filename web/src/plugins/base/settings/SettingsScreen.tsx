// 設定画面の中身: 左に設定カテゴリの一覧（UI マッピングがスロット settings-categories に置いたウィジェット。題名は定義の settingsCategory.title）、右に選んだ設定カテゴリのウィジェットの中身。
// 押した設定カテゴリに右の中身が切り替わる（選んでいる設定カテゴリは画面の中で持ち、UI マッピングから無くなれば先頭の設定カテゴリ）。
// ダイアログに頼らないので、ほかの置き場にもそのまま置ける（要素の id は置いた所ごとに振る）。設定を書くコマンドは stage で行う。
// 設定カテゴリへの絞り込み（category-focus.tsx）も画面の中で持ち、出している設定カテゴリにだけ渡す（一覧で設定カテゴリを選び直せば消える）。
// 中身は名前の列のある行の並び（linesClass）に置き、設定の項目の行（SettingLine）は名前の列のある行にする（名前の列は、その設定カテゴリでいちばん長い名前に合わせる）
import { type ReactNode, useState } from "react"
import { useT } from "../../../ui/i18n"
import { useLayout, useUiCatalog } from "../../../ui/store-context"
import { linesClass } from "../dialog-host/FormParts"
import { SettingLinePlace } from "../dialog-host/SettingLine"
import { ScreenRegion } from "../stand/ScreenRegion"
import { SideTabs } from "../utils/SideTabs"
import { CategoryFocusProvider } from "./category-focus"
import { SETTINGS_CATEGORIES } from "./settings-screen"

// initial は、初めに選んでおく設定カテゴリのウィジェットの id（無ければ先頭）、focus は、それへの初めの絞り込みの値
export function SettingsScreen({ initial, focus: initialFocus }: { initial?: string; focus?: string } = {}) {
  const t = useT() // 題名はほかのプラグインの文言の鍵でもある
  const widgets = useUiCatalog().widgets
  const categories = (useLayout().slots[SETTINGS_CATEGORIES] ?? []).flatMap(id => {
    const def = widgets.get(id)
    const View = def?.view as (() => ReactNode) | undefined
    return def?.settingsCategory && View ? [{ id, title: t(def.settingsCategory.title), View }] : []
  })
  const [current, setCurrent] = useState<string | undefined>(initial)
  const [focused, setFocused] = useState<{ category: string; value: string } | null>(
    initial !== undefined && initialFocus !== undefined ? { category: initial, value: initialFocus } : null,
  )
  const shown = categories.find(s => s.id === current) ?? categories[0]
  if (!shown) return null
  const focus = {
    value: focused?.category === shown.id ? focused.value : null,
    open: (category: string, value: string) => {
      setFocused({ category, value })
      setCurrent(category)
    },
    clear: () => setFocused(null),
  }
  return (
    <CategoryFocusProvider value={focus}>
      <SideTabs
        tabs={categories}
        selected={shown.id}
        onSelect={id => {
          setFocused(null)
          setCurrent(id)
        }}
      >
        {/* 選んだカテゴリの中身は、カテゴリごとの画面区画（名前はカテゴリの定義の id。データに残るので変えない） */}
        <ScreenRegion name={shown.id}>
          <div className={linesClass}>
            <SettingLinePlace mode="line">
              <shown.View />
            </SettingLinePlace>
          </div>
        </ScreenRegion>
      </SideTabs>
    </CategoryFocusProvider>
  )
}
