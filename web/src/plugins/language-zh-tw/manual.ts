// manual の文言の訳
import type { MessageKey } from "../../plugin-api"

export const ZH_TW_MANUAL = {
  "@matomezu/manual:Added plugin: {plugin}": "附加外掛程式　{plugin}",
  "@matomezu/manual:Removing manuals":
    "解除安裝會刪除此外掛程式的手冊及其中的便利貼和標記。重新安裝也無法還原便利貼和標記。",
  "@matomezu/manual:Manuals": "手冊",
  "@matomezu/manual:Read-only": "唯讀",
  "@matomezu/manual:Codex settings": "Codex 設定",
  "@matomezu/manual:matomezu intro slides": "matomezu 介紹投影片",
  "@matomezu/manual:matomezu intro image": "matomezu 介紹投影片圖片",
  "@matomezu/manual:Read about Codex settings": "閱讀 Codex 設定說明",
} as const satisfies Partial<Record<MessageKey, string>>
