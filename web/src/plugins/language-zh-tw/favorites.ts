// favorites の文言の中国語（繁体字）の訳（文言の鍵 → 訳）
import type { MessageKey } from "../../plugin-api"

export const ZH_TW_FAVORITES = {
  "@matomezu/favorites:Favorites": "我的最愛",
  "@matomezu/favorites:Favorites of the library": "書庫的我的最愛",
  "@matomezu/favorites:Favorite": "我的最愛",
  "@matomezu/favorites:Add to favorites": "加入我的最愛",
  "@matomezu/favorites:Remove from favorites": "從我的最愛移除",
} as const satisfies Partial<Record<MessageKey, string>>
