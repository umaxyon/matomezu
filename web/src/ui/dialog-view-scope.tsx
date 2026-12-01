// ダイアログに結んだビューの中か: base のダイアログの置き場（DialogHost）が中のビューを包んで知らせ、Dialog がそれを確かめる（置き場の外では、決めるキーも Escape も効かず、窓の全体に残るため）。
// テストでダイアログのビューを置き場を通さずに描くときも、これで包む（matomezu/testing。testing は土台しか読めないので、base でなく土台に置く）
import { createContext, type ReactNode, useContext } from "react"

const InDialogView = createContext(false)

export function DialogViewScope({ children }: { children: ReactNode }) {
  return <InDialogView.Provider value={true}>{children}</InDialogView.Provider>
}

export const useInDialogView = (): boolean => useContext(InDialogView)
