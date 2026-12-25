// paper の文言のベトナム語の訳（文言の鍵 → 訳）
import type { MessageKey } from "../../plugin-api"

export const VI_PAPER = {
  "@matomezu/paper:Place item": "Đặt mục",
  "@matomezu/paper:Move items": "Di chuyển các mục",
  "@matomezu/paper:Update item": "Cập nhật mục",
  "@matomezu/paper:Resize item": "Đổi kích thước mục",
  "@matomezu/paper:Remove items": "Gỡ các mục",
  "@matomezu/paper:Attach to edge": "Gắn vào mép",
  "@matomezu/paper:Detach from edge": "Tách khỏi mép",
  "@matomezu/paper:Reparent item": "Đổi mục cha",
  "@matomezu/paper:Paste items": "Dán các mục",
  "@matomezu/paper:Cut": "Cắt",
  "@matomezu/paper:Settings…": "Cài đặt…",
  "@matomezu/paper:Copy": "Sao chép",
  "@matomezu/paper:Paste": "Dán",
  "@matomezu/paper:Duplicate": "Nhân bản",
  "@matomezu/paper:Cannot be copied": "Không sao chép được",
  "@matomezu/paper:Delete": "Xóa",
  "@matomezu/paper:Select all": "Chọn tất cả",
  "@matomezu/paper:Does not fit on the paper": "Không vừa trên giấy",
  "@matomezu/paper:No free spot": "Không còn chỗ trống",
  "@matomezu/paper:Paper": "Giấy",
  "@matomezu/paper:Right-click: paper": "Nhấp chuột phải: giấy",
  "@matomezu/paper:Right-click: item": "Nhấp chuột phải: mục",
} as const satisfies Partial<Record<MessageKey, string>>
