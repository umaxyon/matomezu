// 韓国語の訳のうち、システムフォルダの名前。画面は、開いていない言語でもこれだけは持つ（言語を変えるとき、変えた先の名前がほかのエントリと重ならないかを確かめるのに使う）
import type { MessageKey } from "../../plugin-api"

export const KO_FOLDER_NAMES: Readonly<Partial<Record<MessageKey, string>>> = {
  "@matomezu/base:Documents": "문서",
  "@matomezu/base:Workrooms": "작업실",
  "@matomezu/base:Scrap tray": "스크랩 트레이",
  "@matomezu/base:Samples": "샘플",
  "@matomezu/image:Images": "이미지",
  "@matomezu/data:Datasets": "데이터셋",
  "@matomezu/taskboard:Project info": "프로젝트 정보",
  "@matomezu/manual:Manuals": "매뉴얼",
  "@matomezu/favorites:Favorites": "즐겨찾기",
}
