// 伝言の形（文・画像・依頼アクション）と、アノテーションの種類

import { z } from "zod"
import type { Annotation } from "../../../core/annotation"
import { ASSET_ID } from "../assets/kinds"
import { kit } from "../kit"
import { NOTE_EXPIRY, noteExpiresAt } from "./expiry"
import { NOTE_TEXT_MAX } from "./length"
import { NoteRequestSchema, noteRequestBrief } from "./request"

// 伝える文（空白だけの文は書かない。画面の「付ける」「再送」も、これで押せるかを決める）
export const NoteTextSchema = z
  .string()
  .max(NOTE_TEXT_MAX)
  .refine(s => s.trim() !== "")

// 1 つの伝言に添えられる画像の数
export const NOTE_IMAGES_MAX = 3

// 添えた画像（アセットの id。重ねない）
export const NoteImagesSchema = z
  .array(ASSET_ID)
  .max(NOTE_IMAGES_MAX)
  .refine(ids => new Set(ids).size === ids.length, { message: "the same image twice" })

// 画像の並び a と b が同じか（順も見る）
export const sameImages = (a: readonly string[] = [], b: readonly string[] = []) =>
  a.length === b.length && a.every((id, i) => id === b[i])

// 書いている伝言の画像の並び images（無ければ無し）に、置き終えた画像 added を足した並び（もう在る物は重ねない）
export const imagesAdded = (images: readonly string[] | undefined, added: readonly string[]): readonly string[] => [
  ...(images ?? []),
  ...added.filter(id => !images?.includes(id)),
]

// 書いている伝言の画像の並び images から、画像 image を外した並び
export const imageRemoved = (images: readonly string[] | undefined, image: string): readonly string[] =>
  (images ?? []).filter(id => id !== image)

// 添えた画像 images を伝言の形に置く（無ければ省く）
export const withImages = <P extends object>(
  props: P,
  images: readonly string[] | undefined,
): P & { images?: string[] } => {
  const { images: _, ...rest } = props as P & { images?: string[] }
  return (images && images.length > 0 ? { ...rest, images: [...images] } : rest) as P & { images?: string[] }
}

const NoteSchema = z.strictObject({
  workroom: z
    .string()
    .min(1)
    .describe("The id of the workroom it is sent to (the AIs of other workrooms are refused note-read)"),
  text: NoteTextSchema.describe("What the user wants AI to know"),
  bubble: z.boolean(), // 吹き出しを出すか（出さなければ、たたんだ伝言の絵だけ）
  addedAt: z.string().describe("When the user put it on"),
  readAt: z
    .string()
    .optional()
    .describe(
      "When AI read it (none: unread; the user changing the text, the images or the things it is on makes it unread again)",
    ),
  talkedAt: z
    .string()
    .optional()
    .describe(
      "When the user talked to AI after it was read: the note is removed when the user's note expiry has passed since then (unless it is set to never)",
    ),
  removeOnRead: z.boolean().describe("true: the note is removed once it is read; otherwise it stays, marked read"),
  images: NoteImagesSchema.min(1)
    .optional()
    .describe("The ids of images the user put with it: see them with read_image"),
  request: NoteRequestSchema.optional().describe(
    "What the user asks the AI of its workroom to do: perform this action with these arguments (the ones the user chose; decide the others from the text)",
  ),
})
export type NoteProps = z.output<typeof NoteSchema>

export const NOTE = kit.defineAnnotation({
  id: "note",
  title: "Note",
  shownToVisitors: true,
  onBooks: true,
  aiDescription:
    "A note the user put on things of a page (anchors: their ids) to tell AI something; its actions take on.page. One on a book, or on a binder not in a book (anchors: that id; shown as bookAnnotations by read_book and read_folder), takes on.book. Only its workroom's AI is told and answers. No reply: with request, do that action as asked (with request.args, deciding other arguments from the text), then note-read; else take it in (told at the user's talk it may be cut, ending with … and its length: read the page before answering), then note-read to tell the user it reached you.",
  props: NoteSchema,
  awaits: p => p.readAt === undefined,
  recipient: p => p.workroom,
  // 利用者の文（長ければ core が切るので、画像の数を頭に置く）
  aiBrief: p =>
    (p.request ? noteRequestBrief(p.request) : "") +
    (p.images ? `[${p.images.length} image${p.images.length === 1 ? "" : "s"}] ${p.text}` : p.text),
  assetsOf: props => NoteSchema.parse(props).images ?? [],
  expiresAt: (p, setting) => noteExpiresAt(p, setting(NOTE_EXPIRY.id)),
})

// id の伝言（無いか、伝言でなければ undefined）
export const findNote = (annotations: readonly Annotation[], id: string) =>
  annotations.find(a => a.id === id && a.annotation === NOTE.id)
