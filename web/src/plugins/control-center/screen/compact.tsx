// 狭いコントロールセンターの中だけで使う表示状態。履歴の画面や、選んだ部屋には書き込まない。
import { createContext } from "react"

export const Compact = createContext<{ count: number; people: boolean; close: () => void } | undefined>(undefined)
export const Disclosure = createContext<
  { expanded: boolean; toggle: () => void; showButtons: (show: boolean) => void } | undefined
>(undefined)
