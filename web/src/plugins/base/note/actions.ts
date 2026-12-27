// 伝言のアクション: 付ける・変える・読んだと知らせる・利用者トリガートークを書く・消す

import { z } from "zod"
import { isAI, workroomOfActor } from "../../../core/actor"
import type { Annotation } from "../../../core/annotation"
import { idRef } from "../../../core/id-ref"
import { kit } from "../kit"
import { AnchorsArg } from "../utils/anchors"
import { freshId } from "../utils/ids"
import { findNote, NOTE, NoteImagesSchema, type NoteProps, NoteTextSchema, sameImages, withImages } from "./note"
import { NoteRequestSchema, noteRequestRefusal } from "./request"

// id の伝言が無いときの断り
const noNote = (id: string) => ({ declined: `no such note: ${id}` })

// id の伝言の中身（無いか、伝言でなければ undefined）
const noteIn = (annotations: readonly Annotation[], id: string) =>
  findNote(annotations, id)?.props as NoteProps | undefined

// id の伝言を change で変えた並び（無いか、伝言でなければ null。change が null を返しても断る）
function changeNote(
  annotations: readonly Annotation[],
  id: string,
  change: (props: NoteProps) => NoteProps | null,
): Annotation[] | null {
  const found = findNote(annotations, id)
  if (!found) return null
  const props = change(found.props as NoteProps)
  return props ? annotations.map(a => (a === found ? { ...found, props } : a)) : null
}

// id の伝言を除いた並び（無ければ null）
function withoutNote(annotations: readonly Annotation[], id: string): Annotation[] | null {
  const next = annotations.filter(a => !(a.id === id && a.annotation === NOTE.id))
  return next.length === annotations.length ? null : next
}

const ID_ARGS = z.strictObject({ note: z.string().min(1) })

export const NOTE_ADD = kit.defineAction({
  id: "note-add",
  attach: { annotations: [NOTE.id] },
  aiDescription:
    "Add a note to things in the book (only the user adds notes): workroom is the id of the workroom it is sent to (refused if no such workroom); anchors are the ids of the things it is about (items, lines, list rows, tree nodes, folder rows; one or more, not pages; the bubble stands by the last). bubble (default true) shows the start of the text in a bubble. images: ids of images the user put with it (up to 3). request: the action the user asks the AI to perform and the arguments the user chose (not an action only the user performs). removeOnRead: whether it is removed once it is read. Returns the new note's id.",
  title: "Add note",
  target: "annotations",
  userOnly: true,
  args: z.strictObject({
    workroom: idRef(z.string().min(1)),
    anchors: AnchorsArg,
    text: NoteTextSchema,
    bubble: z.boolean().optional(),
    images: NoteImagesSchema.optional(),
    removeOnRead: z.boolean(),
    request: NoteRequestSchema.optional(),
  }),
  run: ({ annotations, ...on }, args, ctx) => {
    const refused = args.request && noteRequestRefusal(ctx.catalog, args.request)
    if (refused) return { declined: refused }
    const id = freshId(
      ctx.newId,
      annotations.map(a => a.id),
    )
    const props: NoteProps = withImages(
      {
        workroom: args.workroom,
        text: args.text,
        bubble: args.bubble ?? true,
        addedAt: ctx.now,
        removeOnRead: args.removeOnRead,
        ...(args.request ? { request: args.request } : {}),
      },
      args.images,
    )
    const note: Annotation = { id, annotation: NOTE.id, anchors: args.anchors, props }
    return { next: { ...on, annotations: [...annotations, note] }, result: { note: id } }
  },
})

export const NOTE_UPDATE = kit.defineAction({
  id: "note-update",
  attach: { annotations: [NOTE.id] },
  aiDescription:
    "Change a note's text, its images (the whole list; empty removes them), whether it shows a bubble or whether it is removed once it is read (only the user). Changing the text or the images makes it unread again (sent again). Refused if nothing changes.",
  title: "Change note",
  target: "annotations",
  userOnly: true,
  args: z.strictObject({
    note: z.string().min(1),
    text: NoteTextSchema.optional(),
    images: NoteImagesSchema.optional(),
    bubble: z.boolean().optional(),
    removeOnRead: z.boolean().optional(),
  }),
  run: ({ annotations, ...on }, { note, images, ...change }) => {
    const next = changeNote(annotations, note, p => {
      const changed = withImages({ ...p, ...change }, images ?? p.images)
      if (changed.text === p.text && sameImages(changed.images, p.images))
        return changed.bubble === p.bubble && changed.removeOnRead === p.removeOnRead ? null : changed
      const { readAt: _, talkedAt: __, ...unread } = changed
      return unread
    })
    if (next) return { next: { ...on, annotations: next }, result: {} }
    return findNote(annotations, note) ? { declined: `the note ${note} would not change` } : noNote(note)
  },
})

export const NOTE_READ = kit.defineAction({
  id: "note-read",
  attach: { annotations: [NOTE.id] },
  aiDescription:
    "Tell the user a note reached AI: it is marked read. Refused if it is already read, or if it is sent to a workroom other than yours.",
  title: "Mark note read",
  target: "annotations",
  args: ID_ARGS,
  run: ({ annotations, ...on }, args, ctx) => {
    const props = noteIn(annotations, args.note)
    if (!props) return noNote(args.note)
    if (props.readAt) return { declined: `the note ${args.note} is read already` }
    if (isAI(ctx.actor) && props.workroom !== workroomOfActor(ctx.actor))
      return { declined: `the note ${args.note} is sent to another workroom, not yours` }
    const next = changeNote(annotations, args.note, p => ({ ...p, readAt: ctx.now }))
    return next ? { next: { ...on, annotations: next }, result: {} } : noNote(args.note)
  },
})

// 利用者トリガートークのとき（matomezu が行う）: 話した AI のワークルームに送った伝言のうち、読まれていて、読んだら消す物でなく、まだ会話の時点の無い物に、会話の時点を付ける（そこから伝言期限が数え始まる）
export const NOTE_TALKED = kit.defineAction({
  id: "note-talked",
  attach: { annotations: [NOTE.id] },
  aiDescription:
    "Done by matomezu when the user talks to AI: the notes sent to that AI's workroom that it has read start their expiry.",
  title: "Start note expiry",
  target: "annotations",
  userOnly: true,
  runsWhenUserTalks: true,
  args: z.strictObject({}),
  run: ({ annotations, ...on }, _args, ctx) => {
    let changed = false
    const next = annotations.map(a => {
      if (a.annotation !== NOTE.id) return a
      const p = a.props as NoteProps
      if (!p.readAt || p.talkedAt || p.removeOnRead || p.workroom !== ctx.talkedWorkroom) return a
      changed = true
      return { ...a, props: { ...p, talkedAt: ctx.now } }
    })
    return changed
      ? { next: { ...on, annotations: next }, result: {} }
      : { declined: "no note sent to the workroom talked to is read and waiting to start its expiry" }
  },
})

export const NOTE_REMOVE = kit.defineAction({
  id: "note-remove",
  attach: { annotations: [NOTE.id] },
  aiDescription: "Remove a note (only the user).",
  title: "Remove note",
  target: "annotations",
  userOnly: true,
  args: ID_ARGS,
  run: ({ annotations, ...on }, args) => {
    const next = withoutNote(annotations, args.note)
    return next ? { next: { ...on, annotations: next }, result: {} } : noNote(args.note)
  },
})
