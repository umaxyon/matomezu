// ポルトガル語（ブラジル）の訳のうち、システムフォルダの名前。画面は、開いていない言語でもこれだけは持つ（言語を変えるとき、変えた先の名前がほかのエントリと重ならないかを確かめるのに使う）
import type { MessageKey } from "../../plugin-api"

export const PT_BR_FOLDER_NAMES: Readonly<Partial<Record<MessageKey, string>>> = {
  "@matomezu/base:Documents": "Documentos",
  "@matomezu/base:Workrooms": "Salas de trabalho",
  "@matomezu/base:Scrap tray": "Bandeja de recortes",
  "@matomezu/base:Samples": "Amostras",
  "@matomezu/image:Images": "Imagens",
  "@matomezu/data:Datasets": "Conjuntos de dados",
  "@matomezu/taskboard:Project info": "Informações do projeto",
  "@matomezu/manual:Manuals": "Manuais",
  "@matomezu/favorites:Favorites": "Favoritos",
}
