// 画面レコード: 物の無い所（基本設定のダイアログ・余白など）を鳥ツールで囲んだ伝言の付け先。スクリーンかダイアログの定義ごとに 1 件で、
// 囲んだ所（鳥レンジ）は伝言の側が持つ。利用者が初めてその画面に伝言を付けるとき、画面が作るアクションと伝言を足すアクションを 1 つのアクションバルクで行う

import { z } from "zod"
import type { RecordReader } from "../../../core/record-source"
import { NO_RECORD } from "../../../core/records"
import { kit } from "../kit"
import { indexKeyRowsIn } from "../utils/index-key-rows"

// 画面の種類: スクリーンかダイアログ
const SCREEN_KINDS = ["screen", "dialog"] as const

// 画面レコードが指す画面の定義（種類と、スクリーンかダイアログの定義の id）
const ABOUT = z.strictObject({ kind: z.enum(SCREEN_KINDS), id: z.string().min(1) })
export type ScreenAbout = z.output<typeof ABOUT>

// 索引キー about の値（種類と定義の id を : でつないだ物）
export const aboutKey = (about: ScreenAbout): string => `${about.kind}:${about.id}`

// 画面レコードの題名の長さの上限（字）
const TITLE_MAX = 200

export const SCREEN_RECORD = kit.defineSubject({
  id: "screen-record",
  title: "Screen record",
  aiDescription:
    "A screen of matomezu that the user put notes on (one for each kind of screen or dialog, such as the settings dialog): title is the screen's title in the user's language, about the kind (screen or dialog) and the id of its definition. Its annotations are tied to bird ranges: the parts of the screen the user enclosed, as the regions of the screen they are in, x, y, w and h, the place in the last region as fractions (0 to 1) of that region's content (it scrolls with the content), and content, what the screen showed then (kind: a record's subject id, or book, page, binder or folder for those in the library, or item for a thing on a page, with page, the page's id, or page-type or example for a page type or an example shown in the samples, with the id of its definition, or message for a message between AIs waiting for approval; and id; with name, the name of the record, the library thing, the page type or the example, and pageName, the page's name; or none when it showed nothing in particular). Only the user makes one.",
  record: z.strictObject({
    id: z.string().min(1),
    about: ABOUT,
    title: z.string().trim().min(1).max(TITLE_MAX),
    createdAt: z.string(),
  }),
  // 伝言などは、画面の囲んだ所（鳥レンジ）に付く。レコードの中の物の id は答えない
  annotations: { anchors: () => [], ranges: true },
  aiBrief: r => r.title,
  keys: {
    about: { type: "text", of: r => aboutKey(r.about) },
  },
})

export const SCREEN_RECORD_ADD = kit.defineAction({
  id: "screen-record-add",
  aiDescription:
    "Add the screen record of a kind of screen or dialog (only the user, the first time the user puts a note on that screen). Refused when that screen has one. Returns the screen record's id.",
  title: "Add a screen record",
  target: SCREEN_RECORD.id,
  reads: args => [{ subject: SCREEN_RECORD.id, where: [{ key: "about", eq: aboutKey(args.about) }], keysOnly: true }],
  userOnly: true,
  args: z.strictObject({ about: ABOUT, title: z.string().trim().min(1).max(TITLE_MAX) }),
  run: (now, args, ctx) => {
    if (now !== NO_RECORD) return { declined: "this adds a new screen record: leave on out" }
    const had = indexKeyRowsIn(ctx, SCREEN_RECORD.id)[0]
    if (had !== undefined) return { declined: `this screen has a screen record: ${had.id}` }
    const next = { id: ctx.newId(), about: args.about, title: args.title, createdAt: ctx.now }
    return { next, result: { screenRecord: next.id } }
  },
})

// 読み口 read で引いた、画面 about の画面レコードの id（無ければ undefined。read は SCREEN_RECORD を読める物）
export const screenRecordIn = (read: Pick<RecordReader, "find">, about: ScreenAbout): string | undefined => {
  const found = SCREEN_RECORD.record.safeParse(read.find(SCREEN_RECORD.id, [{ key: "about", eq: aboutKey(about) }])[0])
  return found.success ? found.data.id : undefined
}
