// 描いたまま隠した中身の中でないかの文脈。包むのは window/maximize.tsx の ControlCenterMaximizeScope と HiddenPaneScope
import { createContext, useContext } from "react"

// 中身が見えているか（包まなければ見えている）
export const FrameShown = createContext(true)

// 枠や HiddenPaneScope が描いたまま隠している中身の中でないか（包まれていなければ true）。隠した中身の物にスタンド（伝言の吹き出しなど）を立てないのに使う
// （隠した中身も大きさを持ったまま後ろに描かれているので、測ると見えている中身の上に立ってしまう）
export const useFrameShown = (): boolean => useContext(FrameShown)
