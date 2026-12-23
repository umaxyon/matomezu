// image の文言の韓国語の訳（文言の鍵 → 訳）
import type { MessageKey } from "../../plugin-api"

export const KO_IMAGE = {
  "@matomezu/image:Image": "이미지",
  "@matomezu/image:Import images…": "이미지 가져오기…",
  "@matomezu/image:Import images": "이미지 가져오기",
  "@matomezu/image:Make a scrap": "스크랩 만들기",
  "@matomezu/image:Could not make the scrap": "스크랩을 만들지 못했습니다",
  "@matomezu/image:Put in the scrap tray": "스크랩 트레이에 넣기",
  "@matomezu/image:No image": "이미지 없음",
  "@matomezu/image:Could not import {name}": "{name}을(를) 가져오지 못했습니다",
  "@matomezu/image:It is larger than 25MB": "25MB보다 큽니다",
  "@matomezu/image:It is not an image that can be imported (PNG, JPEG, GIF, WebP, SVG)":
    "가져올 수 있는 이미지가 아닙니다 (PNG, JPEG, GIF, WebP, SVG)",
  "@matomezu/image:The server could not take it": "서버가 받지 못했습니다",
  "@matomezu/image:Right-click: image": "오른쪽 클릭: 이미지",
} as const satisfies Partial<Record<MessageKey, string>>
