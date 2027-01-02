// bird の文言の中国語（簡体字）の訳（文言の鍵 → 訳）
import type { MessageKey } from "../../plugin-api"

export const ZH_CN_BIRD = {
  "@matomezu/bird:Bird": "鸟",
  "@matomezu/bird:Add bird": "添加鸟",
  "@matomezu/bird:Edit bird": "编辑鸟",
  "@matomezu/bird:Palette": "调色板",
  "@matomezu/bird:Facing": "朝向",
  "@matomezu/bird:Caption": "标题",
  "@matomezu/bird:Cancel": "取消",
  "@matomezu/bird:Add": "添加",
  "@matomezu/bird:OK": "确定",
} as const satisfies Partial<Record<MessageKey, string>>
