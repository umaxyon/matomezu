// 繁体字中国語の訳のうち、システムフォルダの名前。画面は、開いていない言語でもこれだけは持つ（言語を変えるとき、変えた先の名前がほかのエントリと重ならないかを確かめるのに使う）
import type { MessageKey } from "../../plugin-api"

export const ZH_TW_FOLDER_NAMES: Readonly<Partial<Record<MessageKey, string>>> = {
  "@matomezu/base:Documents": "文件",
  "@matomezu/base:Workrooms": "工作室",
  "@matomezu/base:Scrap tray": "剪貼盤",
  "@matomezu/base:Samples": "範例",
  "@matomezu/image:Images": "圖片",
  "@matomezu/data:Datasets": "資料集",
  "@matomezu/taskboard:Project info": "專案資訊",
  "@matomezu/manual:Manuals": "手冊",
  "@matomezu/favorites:Favorites": "我的最愛",
}
