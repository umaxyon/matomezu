// image の文言のベトナム語の訳（文言の鍵 → 訳）
import type { MessageKey } from "../../plugin-api"

export const VI_IMAGE = {
  "@matomezu/image:Image": "Hình ảnh",
  "@matomezu/image:Import images…": "Nhập hình ảnh…",
  "@matomezu/image:Import images": "Nhập hình ảnh",
  "@matomezu/image:Make a scrap": "Tạo mẩu cắt",
  "@matomezu/image:Could not make the scrap": "Không tạo được mẩu cắt",
  "@matomezu/image:Put in the scrap tray": "Đã cho vào khay mẩu cắt",
  "@matomezu/image:No image": "Không có hình ảnh",
  "@matomezu/image:Could not import {name}": "Không nhập được {name}",
  "@matomezu/image:It is larger than 25MB": "Tệp lớn hơn 25MB",
  "@matomezu/image:It is not an image that can be imported (PNG, JPEG, GIF, WebP, SVG)":
    "Đây không phải hình ảnh có thể nhập (PNG, JPEG, GIF, WebP, SVG)",
  "@matomezu/image:The server could not take it": "Máy chủ không nhận được tệp",
  "@matomezu/image:Right-click: image": "Nhấp chuột phải: hình ảnh",
} as const satisfies Partial<Record<MessageKey, string>>
