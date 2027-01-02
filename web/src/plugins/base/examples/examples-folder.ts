// サンプルのフォルダ: 物を置かせないシステムフォルダ。書庫のツリーと書庫の検索では、その下に、作例を名乗ったページのタイプごとの行（ブックの絵）と、
// その下に作例の行（タイプのページの絵）を並べる（shownRows。機能台帳から組む）。行の id は、タイプの行が typeRowId（このフォルダの id とタイプの id。作例の id と重ならない）、作例の行が作例の id。
// 中身の代わりに出すビュー（ExamplesView）が、選んだ行の作例を並べ、作例を大きく見せて写す
import { translate } from "../../../core/i18n/i18n"
import { kit } from "../kit"
import { NO_ROW_TITLE, NOT_TITLED, type TitledShownRow } from "../library/shown-row-defs"
import { type Example, examplesOf } from "./examples"

const EXAMPLES_ID = kit.name("examples")

// タイプ type の行の id と、行の id からタイプ（タイプの行でなければ undefined）
export const typeRowId = (type: string): string => `${EXAMPLES_ID}/${type}`
export const typeOfRow = (id: string): string | undefined =>
  id.startsWith(`${EXAMPLES_ID}/`) ? id.slice(EXAMPLES_ID.length + 1) : undefined

// 選んだ行 picked が見せる物: 作例の行ならその作例、作例のあるタイプの行ならそのタイプ、ほか（選んでいない・外したプラグインの行）は全部
export const ALL_EXAMPLES = "all"
export type PickedExamples = { example: Example } | { type: string } | typeof ALL_EXAMPLES
export function pickedExamplesOf(examples: readonly Example[], picked: string): PickedExamples {
  const example = examples.find(e => e.def.id === picked)
  if (example) return { example }
  const type = typeOfRow(picked)
  return type !== undefined && examples.some(e => e.type === type) ? { type } : ALL_EXAMPLES
}

export const EXAMPLES_FOLDER = kit.defineSystemFolder({
  id: "examples",
  title: "Samples",
  order: 90,
  holdsNothing: true,
  shownRows: {
    rowsOf: ({ catalog, titled }) => {
      const t = (key: Parameters<typeof translate>[2]) =>
        titled !== NOT_TITLED ? translate(catalog.messages, titled.naming.lang, key) : NO_ROW_TITLE
      const byType = new Map<string, TitledShownRow>()
      for (const e of examplesOf(catalog)) {
        const type = catalog.pageTypes.get(e.type)
        const row = byType.get(e.type) ?? {
          id: typeRowId(e.type),
          title: type ? t(type.title) : NO_ROW_TITLE,
          rows: [],
        }
        byType.set(e.type, {
          ...row,
          rows: [...(row.rows ?? []), { id: e.def.id, title: t(e.def.title), type: e.type }],
        })
      }
      return [...byType.values()]
    },
  },
  aiDescription: "The page types' examples (their ids are listed by each page type in actions).",
})
