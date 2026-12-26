// markdown の文言のベトナム語の訳（文言の鍵 → 訳）
import type { MessageKey } from "../../plugin-api"

export const VI_MARKDOWN = {
  "@matomezu/markdown:Meeting notes": "Biên bản họp",
  "@matomezu/markdown:To write down a meeting: what was decided and what is left to do":
    "Để ghi lại cuộc họp: điều đã quyết và việc còn phải làm",
  "@matomezu/markdown:Weekly meeting": "Họp hằng tuần",
  "@matomezu/markdown:Decided": "Đã quyết",
  "@matomezu/markdown:Release on the 20th": "Phát hành vào ngày 20",
  "@matomezu/markdown:Keep the old screen for a month": "Giữ màn hình cũ thêm một tháng",
  "@matomezu/markdown:To do": "Việc cần làm",
  "@matomezu/markdown:Update the manual": "Cập nhật tài liệu hướng dẫn",
  "@matomezu/markdown:Tell the customers": "Báo cho khách hàng",
  "@matomezu/markdown:Markdown": "Markdown",
  "@matomezu/markdown:GitHub-like": "Kiểu GitHub",
  "@matomezu/markdown:Source": "Mã nguồn",
  "@matomezu/markdown:Preview": "Xem trước",
  "@matomezu/markdown:Source only": "Chỉ mã nguồn",
  "@matomezu/markdown:Side by side": "Cạnh nhau",
  "@matomezu/markdown:Top and bottom": "Trên và dưới",
  "@matomezu/markdown:Preview only": "Chỉ xem trước",
  "@matomezu/markdown:Panes": "Ngăn",
  "@matomezu/markdown:Line numbers": "Số dòng",
  "@matomezu/markdown:Underline the cursor line": "Gạch chân dòng có con trỏ",
  "@matomezu/markdown:Show spaces and tabs": "Hiện dấu cách và tab",
  "@matomezu/markdown:Tab key": "Phím Tab",
  "@matomezu/markdown:Number of spaces": "Số dấu cách",
  "@matomezu/markdown:Spaces": "Dấu cách",
  "@matomezu/markdown:Tab": "Tab",
  "@matomezu/markdown:Right-click: Markdown": "Nhấp chuột phải: Markdown",
} as const satisfies Partial<Record<MessageKey, string>>
