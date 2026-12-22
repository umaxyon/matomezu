// フランス語の訳のうち、システムフォルダの名前。画面は、開いていない言語でもこれだけは持つ（言語を変えるとき、変えた先の名前がほかのエントリと重ならないかを確かめるのに使う）
import type { MessageKey } from "../../plugin-api"

export const FR_FOLDER_NAMES: Readonly<Partial<Record<MessageKey, string>>> = {
  "@matomezu/base:Documents": "Documents",
  "@matomezu/base:Workrooms": "Salles de travail",
  "@matomezu/base:Scrap tray": "Bac à extraits",
  "@matomezu/base:Samples": "Exemples",
  "@matomezu/image:Images": "Images",
  "@matomezu/data:Datasets": "Jeux de données",
  "@matomezu/taskboard:Project info": "Infos du projet",
  "@matomezu/manual:Manuals": "Manuels",
  "@matomezu/favorites:Favorites": "Favoris",
}
