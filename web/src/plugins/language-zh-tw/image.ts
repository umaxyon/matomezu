// image の文言の中国語（繁体字）の訳（文言の鍵 → 訳）
import type { MessageKey } from "../../plugin-api"

export const ZH_TW_IMAGE = {
  "@matomezu/image:Image": "圖片",
  "@matomezu/image:Import images…": "匯入圖片…",
  "@matomezu/image:Import images": "匯入圖片",
  "@matomezu/image:Make a scrap": "建立剪貼",
  "@matomezu/image:Could not make the scrap": "無法建立剪貼",
  "@matomezu/image:Put in the scrap tray": "放入剪貼盤",
  "@matomezu/image:No image": "沒有圖片",
  "@matomezu/image:Could not import {name}": "無法匯入 {name}",
  "@matomezu/image:It is larger than 25MB": "超過 25MB",
  "@matomezu/image:It is not an image that can be imported (PNG, JPEG, GIF, WebP, SVG)":
    "不是可匯入的圖片（PNG、JPEG、GIF、WebP、SVG）",
  "@matomezu/image:The server could not take it": "伺服器無法接收",
  "@matomezu/image:Right-click: image": "右鍵：圖片",
} as const satisfies Partial<Record<MessageKey, string>>
