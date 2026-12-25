// favorites の文言のベトナム語の訳（文言の鍵 → 訳）
import type { MessageKey } from "../../plugin-api"

export const VI_FAVORITES = {
  "@matomezu/favorites:Favorites of the library": "Mục yêu thích của thư viện",
  "@matomezu/favorites:Favorite": "Yêu thích",
  "@matomezu/favorites:Add to favorites": "Thêm vào mục yêu thích",
  "@matomezu/favorites:Remove from favorites": "Gỡ khỏi mục yêu thích",
} as const satisfies Partial<Record<MessageKey, string>>
