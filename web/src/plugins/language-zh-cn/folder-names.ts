// 簡体字中国語の訳のうち、システムフォルダの名前。画面は、開いていない言語でもこれだけは持つ（言語を変えるとき、変えた先の名前がほかのエントリと重ならないかを確かめるのに使う）
import type { MessageKey } from "../../plugin-api"

export const ZH_CN_FOLDER_NAMES: Readonly<Partial<Record<MessageKey, string>>> = {
  "@matomezu/base:Documents": "文档",
  "@matomezu/base:Workrooms": "工作室",
  "@matomezu/base:Scrap tray": "剪贴盘",
  "@matomezu/base:Samples": "示例",
  "@matomezu/image:Images": "图片",
  "@matomezu/data:Datasets": "数据集",
  "@matomezu/taskboard:Project info": "项目信息",
  "@matomezu/manual:Manuals": "手册",
  "@matomezu/favorites:Favorites": "收藏",
}
