// イタリア語の訳のうち、システムフォルダの名前。画面は、開いていない言語でも、これは持つ（言語を変えるとき、変えた先の名前がほかのエントリと重ならないかを確かめるのに使う）
import type { MessageKey } from "../../plugin-api"

export const IT_FOLDER_NAMES: Readonly<Partial<Record<MessageKey, string>>> = {
  "@matomezu/base:Documents": "Documenti",
  "@matomezu/base:Workrooms": "Stanze di lavoro",
  "@matomezu/base:Scrap tray": "Vassoio dei ritagli",
  "@matomezu/base:Samples": "Esempi",
  "@matomezu/image:Images": "Immagini",
  "@matomezu/data:Datasets": "Set di dati",
  "@matomezu/taskboard:Project info": "Informazioni sul progetto",
  "@matomezu/manual:Manuals": "Manuali",
  "@matomezu/favorites:Favorites": "Preferiti",
}
