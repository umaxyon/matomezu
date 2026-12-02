// 設定の項目の値を、値が無いときの値と合わせて読む

import { NOT_SET } from "../../../core/def/setting"

// 設定の項目の値 value（NOT_SET なら or）
export const settingOr = <V, O>(value: V | typeof NOT_SET, or: O): V | O => (value === NOT_SET ? or : value)
