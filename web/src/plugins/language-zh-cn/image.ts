// image の文言の中国語（簡体字）の訳（文言の鍵 → 訳）
import type { MessageKey } from "../../plugin-api"

export const ZH_CN_IMAGE = {
  "@matomezu/image:Image": "图片",
  "@matomezu/image:Import images…": "导入图片…",
  "@matomezu/image:Import images": "导入图片",
  "@matomezu/image:Make a scrap": "制作剪贴",
  "@matomezu/image:Could not make the scrap": "无法制作剪贴",
  "@matomezu/image:Put in the scrap tray": "放入剪贴盘",
  "@matomezu/image:No image": "无图片",
  "@matomezu/image:Could not import {name}": "无法导入 {name}",
  "@matomezu/image:It is larger than 25MB": "超过 25MB",
  "@matomezu/image:It is not an image that can be imported (PNG, JPEG, GIF, WebP, SVG)":
    "该文件不是可导入的图片（PNG、JPEG、GIF、WebP、SVG）",
  "@matomezu/image:The server could not take it": "服务器无法接收",
  "@matomezu/image:Right-click: image": "右键单击：图片",
} as const satisfies Partial<Record<MessageKey, string>>
