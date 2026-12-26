// workroom-note の文言のベトナム語の訳（文言の鍵 → 訳）
import type { MessageKey } from "../../plugin-api"

export const VI_WORKROOM_NOTE = {
  "@matomezu/workroom-note:Workroom notebooks": "Sổ ghi chú phòng làm việc",
  "@matomezu/workroom-note:Notes each workroom keeps across sessions: what is going on, and how to work here":
    "Ghi chú mà mỗi phòng làm việc giữ qua các phiên: tình hình hiện tại và cách làm ở đây",
  "@matomezu/workroom-note:Workroom note page": "Ghi chú phòng làm việc",
  "@matomezu/workroom-note:Workroom note": "Ghi chú phòng làm việc",
  "@matomezu/workroom-note:Operations note": "Ghi chú vận hành",
  "@matomezu/workroom-note:Administrator's note": "Ghi chú của quản trị viên",
  "@matomezu/workroom-note:Workroom note line": "Dòng của ghi chú phòng làm việc hoặc ghi chú vận hành",
  "@matomezu/workroom-note:Workroom note lines": "Các dòng ghi chú của phòng làm việc",
  "@matomezu/workroom-note:Workroom note writers": "Người được viết ghi chú phòng làm việc",
  "@matomezu/workroom-note:Project administrator's note": "Ghi chú của quản trị viên dự án",
  "@matomezu/workroom-note:characters": "ký tự",
  "@matomezu/workroom-note:The most characters an AI can write in its workroom note":
    "Số ký tự tối đa AI được viết trong ghi chú phòng làm việc của nó",
  "@matomezu/workroom-note:The most characters an AI can write in its operations note":
    "Số ký tự tối đa AI được viết trong ghi chú vận hành của nó",
  "@matomezu/workroom-note:The most characters the administrator's AI can write in the administrator's note":
    "Số ký tự tối đa AI của quản trị viên được viết trong ghi chú của quản trị viên",
  "@matomezu/workroom-note:The most characters a project administrator's AI can write in its note":
    "Số ký tự tối đa AI của quản trị viên dự án được viết trong ghi chú của nó",
  "@matomezu/workroom-note:{count} / {limit} characters": "{count} / {limit} ký tự",
  "@matomezu/workroom-note:Today": "Hôm nay",
  "@matomezu/workroom-note:{days} days ago": "{days} ngày trước",
  "@matomezu/workroom-note:1 day ago": "1 ngày trước",
  "@matomezu/workroom-note:No lines yet": "Chưa có dòng nào",
  "@matomezu/workroom-note:Add a line": "Thêm dòng",
  "@matomezu/workroom-note:Edit line": "Chỉnh sửa dòng",
  "@matomezu/workroom-note:Remove line": "Gỡ dòng",
  "@matomezu/workroom-note:Text": "Nội dung",
  "@matomezu/workroom-note:Note": "Nơi ghi",
  "@matomezu/workroom-note:Over the limit of the {note} ({limit} characters) by {over}":
    "Vượt giới hạn của {note} ({limit} ký tự) {over} ký tự",
  "@matomezu/workroom-note:Cancel": "Hủy",
  "@matomezu/workroom-note:Save": "Lưu",
  "@matomezu/workroom-note:Could not write the line": "Không ghi được dòng",
  "@matomezu/workroom-note:add workroom note line": "Thêm dòng vào ghi chú phòng làm việc hoặc ghi chú vận hành",
  "@matomezu/workroom-note:update workroom note line": "Cập nhật dòng của ghi chú phòng làm việc hoặc ghi chú vận hành",
  "@matomezu/workroom-note:remove workroom note line": "Gỡ dòng của ghi chú phòng làm việc hoặc ghi chú vận hành",
} as const satisfies Partial<Record<MessageKey, string>>
