// 設定画面の中の、設定カテゴリへの絞り込み: ほかの設定カテゴリから、設定カテゴリ category を開き、それに 1 つの値 value を渡す（Plugins の行の［パーツポジションで見る］など）。
// 設定画面を開くときに初めの値を渡すこともできる（読めない物のフォルダの帯の［設定で有効にする］など。open-settings.tsx）。
// 設定画面（SettingsScreen）が持ち、出している設定カテゴリにだけ渡す。一覧で設定カテゴリを選び直すか、閉じれば消える
import { createContext, useContext } from "react"

// 出している設定カテゴリへの値 value（無ければ null）と、設定カテゴリ category を開いて value を渡す open、値を消す clear
export interface CategoryFocus {
  value: string | null
  open: (category: string, value: string) => void
  clear: () => void
}

const NO_FOCUS: CategoryFocus = { value: null, open: () => {}, clear: () => {} }
const CategoryFocusContext = createContext<CategoryFocus>(NO_FOCUS)

export const CategoryFocusProvider = CategoryFocusContext.Provider

// 今の絞り込み（設定画面の外では値が無く、開かない）
export const useCategoryFocus = (): CategoryFocus => useContext(CategoryFocusContext)
