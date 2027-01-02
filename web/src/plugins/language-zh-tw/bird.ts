// bird の文言の中国語（繁体字）の訳（文言の鍵 → 訳）
import type { MessageKey } from "../../plugin-api"

export const ZH_TW_BIRD = {
  "@matomezu/bird:Bird": "鳥",
  "@matomezu/bird:Add bird": "新增鳥",
  "@matomezu/bird:Edit bird": "編輯鳥",
  "@matomezu/bird:Palette": "調色盤",
  "@matomezu/bird:Facing": "朝向",
  "@matomezu/bird:Caption": "標題",
  "@matomezu/bird:Cancel": "取消",
  "@matomezu/bird:Add": "新增",
  "@matomezu/bird:OK": "確定",
} as const satisfies Partial<Record<MessageKey, string>>
