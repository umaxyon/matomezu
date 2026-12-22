// スペイン語の訳のうち、システムフォルダの名前。画面は、開いていない言語でもこれだけは持つ（言語を変えるとき、変えた先の名前がほかのエントリと重ならないかを確かめるのに使う）
import type { MessageKey } from "../../plugin-api"

export const ES_FOLDER_NAMES: Readonly<Partial<Record<MessageKey, string>>> = {
  "@matomezu/base:Documents": "Documentos",
  "@matomezu/base:Workrooms": "Salas de trabajo",
  "@matomezu/base:Scrap tray": "Bandeja de recortes",
  "@matomezu/base:Samples": "Ejemplos",
  "@matomezu/image:Images": "Imágenes",
  "@matomezu/data:Datasets": "Conjuntos de datos",
  "@matomezu/taskboard:Project info": "Información del proyecto",
  "@matomezu/manual:Manuals": "Manuales",
  "@matomezu/favorites:Favorites": "Favoritos",
}
