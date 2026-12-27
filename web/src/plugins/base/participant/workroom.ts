// ワークルームの定義と見方。生きているかは、最後に呼ばれた時刻と今の時刻と、起こす知らせを渡せる matomezu watch がつながっているかで決まる
// （アクションの入力に無いので、受け入れのダイアログが見て、行うアクションの選び方を決める）
import { z } from "zod"
import type { RecordReader } from "../../../core/record-source"
import { NO_RECORD, type Records } from "../../../core/records"
import type { WakeReach } from "../../../core/settings"
import { BIRD_KIND, v2BirdId } from "../birds"
import { BIRD_PALETTE, v1PaletteId } from "../birds/colors"
import { kit } from "../kit"
import { enumRef } from "../utils/enum-ref"
import { recordIn } from "../utils/record-in"
import type { Participant, Workroom } from "."
import { AFTER_SWITCH } from "./activity"

// 作業のレコードの印（種類と id）
export const WORK_KEY = z.strictObject({ subject: z.string().min(1), id: z.string().min(1) })

export const WORKROOM_NAME_MAX = 20 // ワークルームの名前の長さの上限（字。常駐がホストをまたぐ封筒で確かめる workroomNameMax と同じ）

// 版 1 のワークルーム 1 件を版 2 にする: 配色の名前を値の id にする（知らない名前と、形の違う物はそのまま）
export function migrateV1(room: unknown): unknown {
  if (typeof room !== "object" || room === null) return room
  const palette = (room as { palette?: unknown }).palette
  return typeof palette === "string" ? { ...room, palette: v1PaletteId(palette) } : room
}

// 版 2 のワークルーム 1 件を版 3 にする: 鳥の頭の無い名前（inko）を鳥の種類の値の id にする（知らない名前と、形の違う物はそのまま）
export function migrateV2(room: unknown): unknown {
  if (typeof room !== "object" || room === null) return room
  const bird = (room as { bird?: unknown }).bird
  return typeof bird === "string" ? { ...room, bird: v2BirdId(bird) } : room
}

// ワークルームの鳥と配色を写した物（同じ項目名 bird・palette を持つ物。taskboard の書いた者など）を、版 1・2 の名前から今の値の id にする
// （写した側の版の移し替えが使う。今の id と、知らない名前と、形の違う物はそのまま）
export const birdCopyNow = (copy: unknown): unknown => migrateV2(migrateV1(copy))

export const WORKROOM = kit.defineSubject({
  id: "workroom",
  shownToVisitors: true,
  title: "workroom",
  aiDescription: `A workroom: a name (up to ${WORKROOM_NAME_MAX} characters, not repeated), a bird (a value of ${kit.name("bird-kind")}; a bird whose value is not there now is drawn as the Tsunagidori) and its palette. A workroom with no participant in it is empty. work is the record of its current work (none when idle); handoffTarget is the work it had before that (when there comes a handoffTarget, an AI that can have its conversation cleared is asked right after it is told that its work changed, and, until it does, at the end of each turn, to write what belongs to that work in its record and to have its conversation cleared with ${kit.name("refresh-request")}; handoffTarget is cleared by ${kit.name("refresh-request")} and when another participant enters the workroom); afterSwitch, kept with handoffTarget while the workroom has current work, tells what the AI does after its conversation is cleared, as its current work answers: start (read the current work and start it) or wait (wait for the user's instructions). waitAllowedAt is when its AI told matomezu (wait-allow) that the user allowed it to keep waiting for another AI's reply in its current work; it is cleared when its work changes. nudgedWaits are the keys of the waits matomezu has already sent the user a wait nudge mail for.`,
  role: "workrooms",
  // 版 2: 配色を頭の無い名前（forest）から値の id（@matomezu/base:bird-palette-forest）にした
  // 版 3: 鳥を頭の無い名前（inko）から鳥の種類の値の id（@matomezu/base:bird-kind-inko）にした
  version: 3,
  migrate: { 1: migrateV1, 2: migrateV2 },
  record: z.strictObject({
    id: z.string().min(1),
    name: z.string().trim().min(1).max(WORKROOM_NAME_MAX),
    bird: enumRef(BIRD_KIND.id), // 鳥の種類の値の id（機能台帳に無い値も残す。描くときはつなぎどり）
    palette: enumRef(BIRD_PALETTE.id).optional(), // 配色の値の id（機能台帳に無い値も残す。描くときは鳥の元の配色）
    sessionRename: z.boolean().optional(), // 無ければ利用者の全体設定に従う
    createdAt: z.string(),
    // 今の作業の写し（作業のレコード。空きなら無い）と、引継ぎ対象チケット（その前の作業のレコード。AI が refresh-request で会話を空にしたら外し、ほかの参加者が入っても外す）。
    // どちらも base のフォローステップ（work-change.ts）が、作業が替わった書き込みの中で書く（引継ぎ対象チケットを外すのは、refresh-request と参加者の受け入れ）
    work: WORK_KEY.optional(),
    handoffTarget: WORK_KEY.optional(),
    // 引継ぎ対象チケットと同じ間だけ持つ、今の作業が答えた、会話を空にしたあとに始めるか待つか（今の作業が無ければ無い）
    afterSwitch: z.enum(AFTER_SWITCH).optional(),
    // AI が、ほかの AI の返事を利用者の許しで待っていると名乗った時刻（wait-allow が書き、作業が替わったら外す。stall.ts）
    waitAllowedAt: z.string().optional(),
    nudgedWaits: z.array(z.string().min(1)).optional(), // 待ち催促した AI待機対象の鍵（AI待機対象 1 つに 1 度だけ送る。送るときに今の AI待機対象に絞る。wait-nudge）
  }),
  // 伝言などは、ワークルームそれ自身（参加者一覧の行）に付く。AI はその伝言を、ワークルームの名前で見分けて読む
  annotations: { anchors: w => [w.id] },
  aiBrief: w => w.name,
  keys: {
    name: { type: "text", of: w => w.name },
    createdAt: { type: "text", of: w => w.createdAt },
  },
})

// 参加者が呼ばれていないときの、最後に呼ばれた時刻の値
// 読み口 read の、id のワークルームの今のレコード（無いか、定義の record に合わないか、id が違えば NO_RECORD）
export const workroomIn = (read: Pick<RecordReader, "record">, id: string): Workroom | typeof NO_RECORD => {
  const room = recordIn(read, WORKROOM, id)
  return room !== NO_RECORD && room.id === id ? room : NO_RECORD
}

// アクションが読んだレコードの表 records（reads が答えた物）の、id のワークルームの今のレコード
export const workroomInRecords = (records: Records | undefined, id: string) =>
  workroomIn({ record: (subject, at) => records?.[subject]?.[at] }, id)

export const NOT_CALLED = "none"

// 参加者の、生きているかを決める様子: 最後に呼ばれた時刻（呼ばれていなければ NOT_CALLED）と、起こす知らせを渡せる matomezu watch がつながっているか
export interface Presence {
  calledAt: string | typeof NOT_CALLED
  wake: WakeReach
}

type IsAlive = (presence: Presence, nowMs: number) => boolean

// ワークルームにいる受け入れ済みの参加者（いなければ空室）
export const occupantOf = (participants: readonly Participant[], room: Workroom): Participant | undefined =>
  participants.find(p => p.state === "joined" && p.workroom === room.id)

// 引き継げるワークルーム: 空室か、いる参加者が生きていないワークルーム（作った順）
export function takeable(
  rooms: readonly Workroom[],
  participants: readonly Participant[],
  presenceOf: (participant: string) => Presence,
  isAlive: IsAlive,
  nowMs: number,
): Workroom[] {
  return rooms.filter(r => {
    const who = occupantOf(participants, r)
    return who === undefined || !isAlive(presenceOf(who.id), nowMs)
  })
}

// ワークルームの名前が、すでにあるワークルームに使われているか（同じ名前のワークルームは作れない）
export const nameInUse = (rooms: readonly Workroom[], name: string): Workroom | undefined => {
  const trimmed = name.trim()
  return trimmed === "" ? undefined : rooms.find(r => r.name === trimmed)
}

// 受け入れのダイアログの選び方: new は新しく始める、takeover は引き継げるワークルームを一覧から選ぶ
export type JoinMode = "new" | "takeover"

// 受け入れのダイアログで OK を押したときに行う事: 引き継ぐワークルーム confirm を最後に確かめる（discardable なら、消して新しく始めるも選べる）か、
// 新しく始める（START_NEW）か、何もしない（NO_SUBMIT。一覧から選んでいない）
export const START_NEW = "start-new"
export const NO_SUBMIT = "none"
type JoinSubmit = { confirm: Workroom; discardable: boolean } | typeof START_NEW | typeof NO_SUBMIT

// 受け入れのダイアログの判断: 選び方 mode・全部のワークルーム rooms・引き継げるワークルーム quiet・入れた名前 name・一覧で選んだワークルーム chosen と、
// 新しく始める・引き継ぐ受け入れを行えるか（allowedNew・allowedAccept）から、
// 名前が生きている参加者のワークルームに使われているか inUse・名前が引き継げるワークルームと同じならそのワークルーム sameQuiet・OK を押せるか ready・OK で行う事 submit
interface JoinChoice {
  inUse: boolean
  sameQuiet: Workroom | undefined
  ready: boolean
  submit: JoinSubmit
}
export function joinChoice(input: {
  mode: JoinMode
  rooms: readonly Workroom[]
  quiet: readonly Workroom[]
  name: string
  chosen: Workroom | undefined
  allowedNew: boolean
  allowedAccept: boolean
}): JoinChoice {
  const { mode, rooms, quiet, name, chosen, allowedNew, allowedAccept } = input
  const trimmed = name.trim()
  const sameName = nameInUse(rooms, name)
  const quietSame = sameName !== undefined && quiet.some(r => r.id === sameName.id)
  const inUse = sameName !== undefined && !quietSame
  const sameQuiet = quietSame ? sameName : undefined
  if (mode === "takeover")
    return {
      inUse,
      sameQuiet,
      ready: chosen !== undefined && allowedAccept,
      submit: chosen ? { confirm: chosen, discardable: false } : NO_SUBMIT,
    }
  return {
    inUse,
    sameQuiet,
    ready: trimmed !== "" && !inUse && allowedNew,
    submit: sameQuiet ? { confirm: sameQuiet, discardable: true } : START_NEW,
  }
}

// 全部のワークルームの索引キー（名前が重ならないかを見る）
export const READS_WORKROOM_KEYS = { subject: WORKROOM.id, where: [], keysOnly: true as const }
