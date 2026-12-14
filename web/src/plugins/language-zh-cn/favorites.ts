// favorites の文言の中国語（簡体字）の訳（文言の鍵 → 訳）
import type { MessageKey } from "../../plugin-api"

export const ZH_CN_FAVORITES = {
  "@matomezu/favorites:Favorites": "收藏",
  "@matomezu/favorites:Favorites of the library": "书库的收藏",
  "@matomezu/favorites:Favorite": "收藏",
  "@matomezu/favorites:Add to favorites": "添加到收藏",
  "@matomezu/favorites:Remove from favorites": "从收藏中移除",
} as const satisfies Partial<Record<MessageKey, string>>
