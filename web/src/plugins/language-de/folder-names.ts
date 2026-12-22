// ドイツ語の訳のうち、システムフォルダの名前。画面は、開いていない言語でもこれだけは持つ（言語を変えるとき、変えた先の名前がほかのエントリと重ならないかを確かめるのに使う）
import type { MessageKey } from "../../plugin-api"

export const DE_FOLDER_NAMES: Readonly<Partial<Record<MessageKey, string>>> = {
  "@matomezu/base:Documents": "Dokumente",
  "@matomezu/base:Workrooms": "Arbeitsräume",
  "@matomezu/base:Scrap tray": "Ausschnittablage",
  "@matomezu/base:Samples": "Beispiele",
  "@matomezu/image:Images": "Bilder",
  "@matomezu/data:Datasets": "Datensätze",
  "@matomezu/taskboard:Project info": "Projektinfo",
  "@matomezu/manual:Manuals": "Handbücher",
  "@matomezu/favorites:Favorites": "Favoriten",
}
