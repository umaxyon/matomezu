// ベトナム語の訳のうち、システムフォルダの名前。画面は、開いていない言語でも、これは持つ（言語を変えるとき、変えた先の名前がほかのエントリと重ならないかを確かめるのに使う）
import type { MessageKey } from "../../plugin-api"

export const VI_FOLDER_NAMES: Readonly<Partial<Record<MessageKey, string>>> = {
  "@matomezu/base:Documents": "Tài liệu",
  "@matomezu/base:Workrooms": "Phòng làm việc",
  "@matomezu/base:Scrap tray": "Khay mẩu cắt",
  "@matomezu/base:Samples": "Mẫu",
  "@matomezu/image:Images": "Hình ảnh",
  "@matomezu/data:Datasets": "Tập dữ liệu",
  "@matomezu/taskboard:Project info": "Thông tin dự án",
  "@matomezu/manual:Manuals": "Sách hướng dẫn",
  "@matomezu/favorites:Favorites": "Mục yêu thích",
}
