// 人へ郵便を書くダイアログを開くコマンド: 書庫の行の［郵便で送る…］と、書庫で添える物を選び終えたあと
import { z } from "zod"
import { kit } from "../kit"
import { copiedOf } from "../library/entry-clip"
import { findsNamed, type Named } from "../library/screen-reads"
import { libraryShownReadsOf } from "../library/shown-rows"
import { OUTBOX_LETTER_WRITE_DIALOG } from "./dialogs"
import { OUTBOX_LETTER_KEEP, OUTBOX_LETTER_SEND } from "./outbox-letter"

// 書庫の行（ページ・バインダ・ブック）を添えて書く
export const ENTRY_MAIL = kit.defineScreenCommand({
  id: "entry-mail",
  readsSubjects: libraryShownReadsOf,
  title: "Send by mail…",
  performs: [OUTBOX_LETTER_SEND.id, OUTBOX_LETTER_KEEP.id], // 開いたダイアログが行う
  run: (ctx, a, named: Named | undefined) => {
    const entry = copiedOf(ctx, named)
    if (entry !== undefined) a.openDialog(OUTBOX_LETTER_WRITE_DIALOG.id, { entry })
  },
  when: () => true,
  accepts: findsNamed(copiedOf),
})

// 書きかけの郵便（下書き draft か、選んでいた受け手 addressee）に戻る。chosen は書庫で選んだ、添える物（選ばずに取消したなら無い）
const writeOnArgs = z.strictObject({
  draft: z.string().min(1).optional(),
  addressee: z.string().min(1).optional(),
  chosen: z.string().min(1).optional(),
})

export const LETTER_WRITE_ON = kit.defineScreenCommand({
  id: "letter-write-on",
  title: "Write mail",
  performs: [OUTBOX_LETTER_SEND.id, OUTBOX_LETTER_KEEP.id], // 開いたダイアログが行う
  run: (_ctx, a, { chosen, ...letter }: z.infer<typeof writeOnArgs>) =>
    a.openDialog(OUTBOX_LETTER_WRITE_DIALOG.id, { ...letter, ...(chosen === undefined ? {} : { entry: chosen }) }),
  when: () => true,
  accepts: (_ctx, args) => writeOnArgs.safeParse(args).success,
})
