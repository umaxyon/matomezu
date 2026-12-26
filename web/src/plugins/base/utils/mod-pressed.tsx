// 修飾キー Mod（Mac は Cmd、ほかは Ctrl。キーの書き方の Mod と同じ）を押しているか
import { isMac } from "../../../ui/keys"

export const modPressed = (e: { ctrlKey: boolean; metaKey: boolean }): boolean => (isMac() ? e.metaKey : e.ctrlKey)

// 選択に足す・外す押し（クリックと、何も無い所からの範囲のドラッグ）か: Mod か Shift を押している
export const additivePressed = (e: { ctrlKey: boolean; metaKey: boolean; shiftKey: boolean }): boolean =>
  modPressed(e) || e.shiftKey
