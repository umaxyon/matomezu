// 土台 の文言のベトナム語の訳（文言の鍵 → 訳）
import type { MessageKey } from "../../plugin-api"

export const VI_CORE = {
  "An edit could not be saved": "Một chỉnh sửa không lưu được",
  "Timed out": "Hết thời gian chờ",
  "This was not sent. Click the screen once, then try again":
    "Nội dung chưa được gửi. Hãy nhấp vào màn hình một lần rồi thử lại",
  "Text that changed while the AI was using this browser was not kept. Check what you wrote":
    "Văn bản thay đổi trong khi AI dùng trình duyệt này không được giữ lại. Hãy kiểm tra nội dung bạn đã viết",
  "The data written by another version of the plugin is kept, so this cannot be written":
    "Dữ liệu do phiên bản plugin khác ghi được giữ lại, nên không ghi được",
  "Whole screen": "Toàn màn hình",
  "Screens without stages": "Màn hình không có vùng hiển thị",
  "While writing text": "Khi đang viết chữ",
  Stage: "Vùng hiển thị",
  "While a dialog is open": "Khi đang mở hộp thoại",
  "While a context menu is open": "Khi đang mở menu chuột phải",
  "While the right-press menu is open": "Khi đang mở menu nhấn giữ chuột phải",
} as const satisfies Partial<Record<MessageKey, string>>
