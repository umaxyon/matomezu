// 手紙の郵便添付を書庫に置く（利用者だけ）: 今日の日付フォルダ（決まった所に置くタイプはそのシステムフォルダ）に写しを置き、置いた先を手紙に書く。
// 運搬ファイルは引数で受けず、手紙のレコードから引く。置いた写しが書庫に在る間は置き直せない（消すか元に戻せば、また置ける）
import { z } from "zod"
import { ANY_PAGE_TYPE } from "../../../core/def/action"
import type { LibraryTargets } from "../../../core/def/permission-scope"
import type { Library } from "../../../core/folders"
import { idInText } from "../../../core/id-in-text"
import { idRef } from "../../../core/id-ref"
import { inSight } from "../../../core/references"
import { kit } from "../kit"
import { type LetterProps, MAIL_LETTER } from "./actions"
import { placedCarried } from "./carry"
import { MailSchema } from "./mail"
import { MAIL } from "./subject"

// 手紙の props の郵便添付を置いた写しが、書庫 folders の見える所に在れば、その写し（ゴミ箱に入れた・消した・元に戻したなら undefined）
export const placedOf = (folders: Library["folders"], props: LetterProps): LetterProps["placed"] =>
  props.placed && inSight(folders, props.placed.id) ? props.placed : undefined

export const MAIL_ATTACHMENT_PLACE = kit.defineAction({
  id: "mail-attachment-place",
  title: "Put attachment in library",
  aiDescription:
    "Done by the user's screen to put a copy of what came attached to the letter mail into the library, in the folder of today (only the user). Refused while the copy it made before is in the library, or when this host lacks a plugin the copy needs.",
  target: "library",
  userOnly: true,
  carryFiles: "reads",
  readsPages: "meta",
  readsSubjects: () => [MAIL.id],
  writes: [MAIL.id],
  // 添えた物がブックなら、新しいブックを作る（引数からは分からないので、いつも問う）
  permissionScope: (): LibraryTargets => ({
    books: [],
    pages: [{ creates: ANY_PAGE_TYPE }],
    creates: [{ kind: "book" }],
  }),
  args: z.strictObject({ mail: idRef(z.string().min(1)) }),
  run: (library, { mail: id }, ctx) => {
    const mail = MailSchema.safeParse(ctx.record?.(MAIL.id, id)).data
    const props = mail?.mail === MAIL_LETTER.id ? MAIL_LETTER.props.safeParse(mail.props).data : undefined
    if (!mail || !props?.attachment) return { declined: `the mail ${idInText(id)} has nothing attached` }
    if (placedOf(library.folders, props)) return { declined: "a copy of it is in the library already" }
    const text = ctx.carryFile?.(MAIL.id, id)
    if (text === undefined) return { declined: "what came with the mail is not on this host" }
    const placed = placedCarried(library, text, ctx)
    if ("declined" in placed) return placed
    return {
      next: placed.next,
      others: [{ subject: MAIL.id, id, record: { ...mail, props: { ...props, placed: placed.entry } } }],
      result: placed.entry,
    }
  },
})
