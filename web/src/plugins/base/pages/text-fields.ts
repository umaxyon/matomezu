// 文字 1 つが中身のタイプ（マークダウン・HTML）のページのフィールドの受け方（base の page-add・page-update が使う）: フィールド field を丸ごと替えるか、
// その中にちょうど 1 か所ある find を replace に替える。両方を一緒には受けない。find が無い・2 か所以上ある（重なる出現も数える）なら断る。作るときは丸ごと。
// 改行はいつも \n だけにする: 書くたびに、書いたあとのフィールド全体の \r\n と \r を \n にそろえる（受けた find・replace もそろえてから使う）
import { z } from "zod"
import { type PageFieldsWay, pageFieldsWay } from "./page-fields"

// 文字 text の中の find の位置。無ければ NOWHERE、2 か所以上（重なる出現も数える）なら TWICE
const NOWHERE = "nowhere"
const TWICE = "twice"
function onlyPlace(text: string, find: string): number | typeof NOWHERE | typeof TWICE {
  const at = text.indexOf(find)
  if (at < 0) return NOWHERE
  return text.indexOf(find, at + 1) >= 0 ? TWICE : at
}

// 文字 text の中に find がちょうど 1 か所あるか（重なる出現も数える）
export const occursOnce = (text: string, find: string): boolean => typeof onlyPlace(text, find) === "number"

// 改行を \n にそろえた字
const toLf = (text: string): string => text.replace(/\r\n?/g, "\n")

// フィールド field（文字）を丸ごとか 1 か所の置き換えで受ける受け方。describe は丸ごと替えるときの値の説明（AI 向けの英語）
export function wholeTextFields(field: string, describe: string): { add: PageFieldsWay; update: PageFieldsWay } {
  const whole = z.string().describe(describe).optional()
  const written = (text: string | undefined) => ({ fields: text === undefined ? {} : { [field]: toLf(text) } })
  return {
    add: pageFieldsWay({
      args: z.strictObject({ [field]: whole }),
      write: (_page, input) => written(input[field] as string | undefined),
    }),
    update: pageFieldsWay({
      args: z.strictObject({
        [field]: whole,
        find: z
          .string()
          .min(1)
          .describe(
            `Text to replace with replace: it must occur exactly once in ${field} (refused if it occurs nowhere or twice or more, overlaps counted). Not with ${field}`,
          )
          .optional(),
        replace: z.string().describe("What find is replaced with (empty removes it)").optional(),
      }),
      write: (page, input) => {
        const text = input[field] as string | undefined
        const find = input.find as string | undefined
        const replace = input.replace as string | undefined
        if (find === undefined && replace === undefined) return written(text)
        if (text !== undefined) return { declined: `fields.${field}: not with find or replace` }
        if (find === undefined) return { declined: "fields.find: not given with replace" }
        if (replace === undefined) return { declined: "fields.replace: not given with find" }
        const now = toLf(typeof page[field] === "string" ? (page[field] as string) : "")
        const [from, to] = [toLf(find), toLf(replace)]
        const at = onlyPlace(now, from)
        if (at === NOWHERE) return { declined: `fields.find: it does not occur in ${field}` }
        if (at === TWICE) return { declined: `fields.find: it occurs twice or more in ${field} (overlaps counted)` }
        return { fields: { [field]: now.slice(0, at) + to + now.slice(at + from.length) } }
      },
    }),
  }
}
