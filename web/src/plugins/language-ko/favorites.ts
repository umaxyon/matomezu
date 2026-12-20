// favorites の文言の韓国語の訳（文言の鍵 → 訳）
import type { MessageKey } from "../../plugin-api"

export const KO_FAVORITES = {
  "@matomezu/favorites:Favorites": "즐겨찾기",
  "@matomezu/favorites:Favorites of the library": "서재의 즐겨찾기",
  "@matomezu/favorites:Favorite": "즐겨찾기",
  "@matomezu/favorites:Add to favorites": "즐겨찾기에 추가",
  "@matomezu/favorites:Remove from favorites": "즐겨찾기에서 제거",
} as const satisfies Partial<Record<MessageKey, string>>
