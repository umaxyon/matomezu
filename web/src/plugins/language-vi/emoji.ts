// emoji の文言のベトナム語の訳（文言の鍵 → 訳）
import type { MessageKey } from "../../plugin-api"

export const VI_EMOJI = {
  "@matomezu/emoji:Emoji": "Emoji",
  "@matomezu/emoji:Pick emoji from a panel or with :name in any text field":
    "Chọn emoji từ bảng hoặc gõ :tên trong bất kỳ ô nhập nào",
  "@matomezu/emoji:Open emoji panel": "Mở bảng emoji",
  "@matomezu/emoji:Recent emoji": "Emoji gần đây",
  "@matomezu/emoji:Emoji skin tone": "Màu da của emoji",
  "@matomezu/emoji:No skin tone": "Không chọn màu da",
  "@matomezu/emoji:Light skin tone": "Da sáng",
  "@matomezu/emoji:Medium-light skin tone": "Da khá sáng",
  "@matomezu/emoji:Medium skin tone": "Da trung bình",
  "@matomezu/emoji:Medium-dark skin tone": "Da khá tối",
  "@matomezu/emoji:Dark skin tone": "Da tối",
  "@matomezu/emoji:Skin tone": "Màu da",
  "@matomezu/emoji:Search": "Tìm kiếm",
  "@matomezu/emoji:Search results": "Kết quả tìm kiếm",
  "@matomezu/emoji:Recently used": "Dùng gần đây",
  "@matomezu/emoji:Smileys & emotion": "Mặt cười & cảm xúc",
  "@matomezu/emoji:People & body": "Người & cơ thể",
  "@matomezu/emoji:Animals & nature": "Động vật & thiên nhiên",
  "@matomezu/emoji:Food & drink": "Đồ ăn & thức uống",
  "@matomezu/emoji:Travel & places": "Du lịch & địa điểm",
  "@matomezu/emoji:Activities": "Hoạt động",
  "@matomezu/emoji:Objects": "Đồ vật",
  "@matomezu/emoji:Symbols": "Ký hiệu",
  "@matomezu/emoji:Flags": "Cờ",
  "@matomezu/emoji:Loading emoji": "Đang tải emoji",
  "@matomezu/emoji:No emoji found": "Không tìm thấy emoji",
  "@matomezu/emoji:Cannot read emoji": "Không đọc được emoji",
} as const satisfies Partial<Record<MessageKey, string>>
