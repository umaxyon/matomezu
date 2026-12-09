// マーク: 利用者がブックの物に付ける、文の無い印のアノテーション（core/def/annotation.ts）。付けるのは利用者だけ（userOnly）で、利用者も AI も外せる。
// 送り先のワークルーム（workroom）を持ち、そのワークルームの鳥と色で描く。1 つの物にマークは 1 つで、別のマークを付けると置き換わる。
// AI が読んだかは readAt で持ち、読まれていないマークは送り先の AI の応えを待つ物に数える（フックが知らせる）。会話で用が済んだら AI が外す。
// 既読にする・外すのは、利用者と送り先の AI だけ
import { z } from "zod"
import { isAI, workroomOfActor } from "../../../core/actor"
import { type Annotation, anchorsOf, NO_ANCHORS } from "../../../core/annotation"
import { idRef } from "../../../core/id-ref"
import { kit } from "../kit"
import { AnchorsArg, hasAnchor } from "../utils/anchors"
import { freshId } from "../utils/ids"

const MarkSchema = z.strictObject({
  // 送り先のワークルームの id（その AI だけが読み、知らされる。マークはそのワークルームの鳥と色で描く）
  workroom: z
    .string()
    .min(1)
    .describe(
      "The id of the workroom it is sent to (the AIs of other workrooms are refused mark-read and mark-remove)",
    ),
  addedAt: z.string().describe("When the user put it on"),
  readAt: z.string().optional().describe("When AI read it (none: unread)"),
})
export type MarkProps = z.output<typeof MarkSchema>

export const MARK = kit.defineAnnotation({
  id: "mark",
  title: "Mark",
  shownToVisitors: true,
  onBooks: true,
  aiDescription:
    "A mark the user put on things of a page (anchors, the ids of things on that page), with no text: the user points at them; its actions take on.page, the page it is on. A mark on a book itself, or on a binder that is not in a book (its anchors are that id; read_book and read_folder show them as bookAnnotations), takes on.book, that id. It is drawn with its workroom's bird, and only the AI of that workroom is told of it: mark it read with mark-read, and once the talk about it is done, remove it with mark-remove.",
  props: MarkSchema,
  // 読まれていないもの
  awaits: p => p.readAt === undefined,
  recipient: p => p.workroom,
  // 送信トレイでは付けた物の名前を出し、取消で外す
  listed: {
    addedAt: (p: MarkProps) => p.addedAt,
    withdraw: { action: kit.name("mark-remove"), args: id => ({ mark: id }) },
  },
})

const ID_ARGS = z.strictObject({ mark: z.string().min(1) })

const isMark = (a: Annotation) => a.annotation === MARK.id

// 行う者 actor がマーク a を既読にし・外してよいか（AI なら送り先のワークルームの AI だけ）
const mayAnswer = (a: Annotation, actor: Parameters<typeof isAI>[0]) =>
  !isAI(actor) || (a.props as MarkProps).workroom === workroomOfActor(actor)

export const MARK_ADD = kit.defineAction({
  id: "mark-add",
  attach: { annotations: [MARK.id] },
  aiDescription:
    "Add a mark to things in the book (only the user adds marks): workroom is the id of the workroom it is sent to (refused if no such workroom), anchors are the ids of the things (one or more, not pages). A thing has one mark: the marks already on these things leave them. Returns the new mark's id.",
  title: "Add mark",
  target: "annotations",
  userOnly: true,
  args: z.strictObject({ workroom: idRef(z.string().min(1)), anchors: AnchorsArg }),
  run: ({ annotations, ...on }, args, ctx) => {
    const anchors = args.anchors
    // 付ける物から、ほかのマークを外す（付く物が無くなったマークは消す）
    const kept = annotations.flatMap(a => {
      if (!isMark(a) || !a.anchors.some(x => hasAnchor(anchors, x))) return [a]
      const rest = anchorsOf(a.anchors.filter(x => !hasAnchor(anchors, x)))
      return rest !== NO_ANCHORS ? [{ ...a, anchors: rest }] : []
    })
    const id = freshId(
      ctx.newId,
      annotations.map(a => a.id),
    )
    const props: MarkProps = { workroom: args.workroom, addedAt: ctx.now }
    const mark: Annotation = { id, annotation: MARK.id, anchors, props }
    return { next: { ...on, annotations: [...kept, mark] }, result: { mark: id } }
  },
})

export const MARK_READ = kit.defineAction({
  id: "mark-read",
  attach: { annotations: [MARK.id] },
  aiDescription:
    "Mark a mark as read by AI, so the user's hook stops telling about it. Refused if it is already read, or if it is sent to a workroom other than yours.",
  title: "Mark mark read",
  target: "annotations",
  args: ID_ARGS,
  run: ({ annotations, ...on }, args, ctx) => {
    const found = annotations.find(a => a.id === args.mark && isMark(a))
    if (!found) return { declined: `no such mark: ${args.mark}` }
    if ((found.props as MarkProps).readAt) return { declined: `the mark ${args.mark} is read already` }
    if (!mayAnswer(found, ctx.actor))
      return { declined: `the mark ${args.mark} is sent to another workroom, not yours` }
    const next = annotations.map(a =>
      a === found ? { ...a, props: { ...(a.props as MarkProps), readAt: ctx.now } } : a,
    )
    return { next: { ...on, annotations: next }, result: {} }
  },
})

export const MARK_REMOVE = kit.defineAction({
  id: "mark-remove",
  attach: { annotations: [MARK.id] },
  aiDescription:
    "Remove a mark, by the user or by the AI it is sent to (AI removes it once the talk about it is done; refused if it is sent to a workroom other than yours).",
  title: "Remove mark",
  target: "annotations",
  args: ID_ARGS,
  run: ({ annotations, ...on }, args, ctx) => {
    const found = annotations.find(a => a.id === args.mark && isMark(a))
    if (!found) return { declined: `no such mark: ${args.mark}` }
    if (!mayAnswer(found, ctx.actor))
      return { declined: `the mark ${args.mark} is sent to another workroom, not yours` }
    return { next: { ...on, annotations: annotations.filter(a => a !== found) }, result: {} }
  },
})
