// 常駐がワークルームについて引く物: 管理者のワークルームか・作業名・作業机・会話を空にする頼み・作業の様子。
// レコードはホストの読み口から引く（口が無ければ、レコードが無い物として答える）。台帳アセンブルの結果（Assembled）は、呼ぶたびに引数で受ける

import { lineupWithoutHiddenOf } from "../core/book"
import { rowsLibraryOf } from "../core/folders-tree"
import { splitId } from "../core/names"
import { waitLongActions } from "../core/participant"
import { readerOf } from "../core/record-source"
import type { Book } from "../core/schema/book"
import { restoreSettings, userSetting } from "../core/settings"
import {
  adminWorkroomIn,
  type BranchFacts,
  type BriefingPart,
  handoffDueIn,
  instructionsIn,
  isChosenAdminWorkroomIn,
  joinedBriefingIn,
  myWorkdeskIn,
  READS_ADMIN,
  type StallFacts,
  showRefusalIn,
  type WorktreeSide,
  waitNudgesAnsweredFrom,
  workroomActivitiesFrom,
  workroomGoOnNudgeFrom,
  workroomMergeNudgeFrom,
  workroomStallFrom,
  workroomWaitNudgeFrom,
  workroomWorkFrom,
  workTitleIn,
  worktreeNudgeFrom,
} from "../plugins/base"
import type { Assembled } from "../store/plugin"
import { hostSourceOrEmpty } from "./records"
import { userLangIn } from "./texts"
import { parseOr } from "./wire"

// engine.ts の matomezuIsChosenAdminWorkroom の中身: ワークルーム（id）が、利用者が選んだ管理者のワークルームか（isChosenAdminWorkroomIn）
export function isChosenAdminWorkroom(of: Assembled, workroom: string): boolean {
  return isChosenAdminWorkroomIn(readerOf(of.catalog.core, hostSourceOrEmpty(), [READS_ADMIN.subject]), workroom)
}

// ワークルーム（id）が管理者のワークルームか。管理者向けの案内を渡すかを決めるので、受け入れで自動に付いた印も数える
function isAdminWorkroom(of: Assembled, workroom: string): boolean {
  return adminWorkroomIn(readerOf(of.catalog.core, hostSourceOrEmpty(), [READS_ADMIN.subject])) === workroom
}

// engine.ts の matomezuWorkTitle の中身: ワークルーム（id と名前）に参加しているセッションの作業名（WorkTitle の JSON。設定が止めていれば off のまま。
// 言語は設定の言語の項目で、選んでいなければ userLang: 利用者の窓の今の言語）
export function workTitle(of: Assembled, settings: string, userLang: string, workroom: string, name: string): string {
  const catalog = of.catalog.core
  return JSON.stringify(
    workTitleIn(
      catalog,
      restoreSettings(JSON.parse(settings)),
      hostSourceOrEmpty(),
      { id: workroom, name },
      userLangIn(catalog, userLang),
    ),
  )
}

// engine.ts の matomezuMyWorkdesk の中身: ワークルーム workroom の作業机（MyWorkdesk の JSON）。folders は書庫のフォルダの行の全部
export function myWorkdesk(of: Assembled, workroom: string, folders: string): string {
  const source = hostSourceOrEmpty()
  const { folders: table } = rowsLibraryOf(JSON.parse(folders) as unknown[], {})
  return JSON.stringify(myWorkdeskIn(of.catalog.core, source, table, workroom))
}

// engine.ts の matomezuHandoffDue の中身: ワークルーム workroom の AI が、前の作業の事とノートを書いて会話を空にする頼み（HandoffDue の JSON。
// 文 text・文を書いたプラグイン plugin・前の作業のレコード target。無ければ空の文字）
export function handoffDue(of: Assembled, workroom: string): string {
  const due = handoffDueIn(of.catalog.core, hostSourceOrEmpty(), workroom)
  return due ? JSON.stringify(due) : ""
}

// engine.ts の matomezuWorkroomActivities の中身: ワークルームの id の並び workrooms（JSON）それぞれの作業の様子（id → working・idle・unknown の JSON）
export function workroomActivities(of: Assembled, workrooms: string): string {
  return JSON.stringify(workroomActivitiesFrom(of.catalog.core, hostSourceOrEmpty(), JSON.parse(workrooms) as string[]))
}

// engine.ts の matomezuWorkroomStall の中身: ワークルーム workroom の参加者が時点 now（ミリ秒）に停滞しているか（StallAnswer の JSON）。
// facts は常駐だけが知る様子（StallFacts の JSON）
// resting（プラグインの id の並び）の種類には聞かない（計算が終わらず、常駐がしばらく計算しない物）
export function workroomStall(of: Assembled, workroom: string, facts: string, now: number, resting: string): string {
  const core = of.catalog.core
  const off = new Set(JSON.parse(resting) as string[])
  const asked = off.size
    ? { ...core, subjects: new Map([...core.subjects].filter(([id]) => !off.has(splitId(id).owner ?? ""))) }
    : core
  return JSON.stringify(workroomStallFrom(asked, hostSourceOrEmpty(), workroom, JSON.parse(facts) as StallFacts, now))
}

// engine.ts の matomezuWorkroomGoOnNudge の中身: ターンを終えようとするワークルーム workroom の参加者に、今の作業を続けるよう促すか（GoOnNudgeAnswer の JSON）。
// facts は常駐だけが知る様子（StallFacts の JSON）
export function workroomGoOnNudge(of: Assembled, workroom: string, facts: string): string {
  return JSON.stringify(
    workroomGoOnNudgeFrom(of.catalog.core, hostSourceOrEmpty(), workroom, JSON.parse(facts) as StallFacts),
  )
}

// engine.ts の matomezuWorkroomMergeNudge の中身: ターンを終えたワークルーム workroom の参加者にマージを催促するか（MergeNudgeAnswer の JSON）。
// facts は常駐だけが知る様子（StallFacts の JSON）、branch はフックが読んだブランチ（BranchFacts の JSON）
export function workroomMergeNudge(of: Assembled, workroom: string, facts: string, branch: string): string {
  return JSON.stringify(
    workroomMergeNudgeFrom(
      of.catalog.core,
      hostSourceOrEmpty(),
      workroom,
      JSON.parse(facts) as StallFacts,
      JSON.parse(branch) as BranchFacts,
    ),
  )
}

// engine.ts の matomezuWorktreeNudge の中身: ワークルームの参加者 editor が、参加者 other の居る worktree を編集したときに、
// それぞれへ送る文（WorktreeNudgeAnswer の JSON）。editor と other は WorktreeSide の JSON
export function worktreeNudge(of: Assembled, editor: string, other: string): string {
  return JSON.stringify(
    worktreeNudgeFrom(
      of.catalog.core,
      hostSourceOrEmpty(),
      JSON.parse(editor) as WorktreeSide,
      JSON.parse(other) as WorktreeSide,
    ),
  )
}

// 常駐が利用者として行う 1 つ: アクション action を、引数 args で（record は宛先のレコード）
interface HostPerform {
  readonly action: string
  readonly args: unknown
  readonly record?: string
}

// engine.ts の matomezuWaitNudges の中身: 常駐が待ち催促で利用者として行う物（HostPerform の並びの JSON）。
// AI待機対象に全部答えた待ち催促の郵便に答えたと記す物（役 settle。参加者の居ないワークルームの物も）と、参加者の居るワークルームごとに催促する物（役 nudge）。
// 役を名乗るアクションが無ければ、その物は無い。rooms は参加者の居るワークルームとその常駐だけが知る様子（{workroom, facts: StallFacts} の並びの JSON）、
// now は時点のミリ秒
export function waitNudges(of: Assembled, rooms: string, now: number): string {
  const catalog = of.catalog.core
  const ids = waitLongActions(catalog)
  const source = hostSourceOrEmpty()
  const out: HostPerform[] = []
  if (ids.settle)
    for (const mail of waitNudgesAnsweredFrom(catalog, source)) out.push({ action: ids.settle, args: {}, record: mail })
  if (ids.nudge)
    for (const r of JSON.parse(rooms) as { workroom: string; facts: StallFacts }[]) {
      const nudge = workroomWaitNudgeFrom(catalog, source, r.workroom, r.facts, now)
      if (nudge) out.push({ action: ids.nudge, args: nudge })
    }
  return JSON.stringify(out)
}

// engine.ts の matomezuWorkroomWorkKey の中身: ワークルーム workroom の作業のレコード（WorkKey の JSON。作業中でなければ空の文字）
export function workroomWorkKey(of: Assembled, workroom: string): string {
  const work = workroomWorkFrom(of.catalog.core, hostSourceOrEmpty(), workroom)
  return work !== "unknown" && work.kind === "working" ? JSON.stringify(work.key) : ""
}

// ホストが置いた、書庫のブックを引く口（常駐が参加の文を組む間だけ答える。組んだブックの JSON。無ければ空の文字）
const hostBookOf = globalThis as { matomezuHostBook?: (id: string) => string }

// engine.ts の matomezuJoinedBriefing の中身: ワークルーム workroom の AI に、参加を伝える文に続けて渡す文（joinedBriefingIn。無ければ空）。
// folders は書庫のフォルダの行の全部、budget はこの文に使える字数、part はどこまでを組むか。ブックは常駐が置いた口から引き、隠しページを除いて渡す
export function joinedBriefing(
  of: Assembled,
  settings: string,
  workroom: string,
  folders: string,
  budget: number,
  part: BriefingPart,
): string {
  const catalog = of.catalog.core
  const source = hostSourceOrEmpty()
  const { folders: table } = rowsLibraryOf(JSON.parse(folders) as unknown[], {})
  // 設定がまだ無い（空の文字）ときは、どの項目も既定
  const restored = restoreSettings((parseOr(settings) ?? {}) as Parameters<typeof restoreSettings>[0])
  const book = hostBookOf.matomezuHostBook
  const admin = isAdminWorkroom(of, workroom)
  return joinedBriefingIn(
    catalog,
    {
      source,
      folders: table,
      bookOf: id => {
        const found = book ? (parseOr(book(id)) as Book | null | undefined) : undefined
        return found ? lineupWithoutHiddenOf(found) : undefined
      },
      setting: id => userSetting(catalog, restored, id),
      now: new Date(),
    },
    workroom,
    admin,
    budget,
    part,
  )
}

// 常駐が受け手を決めた通知に、プラグインが添える指示
export function noticeInstructions(of: Assembled, event: string, room: string, ai: string, model: string) {
  const catalog = of.catalog.core
  const source = hostSourceOrEmpty()
  const admin = event === "all" && isAdminWorkroom(of, room)
  return JSON.stringify(instructionsIn(catalog, source, { event, room, ai, model, admin }))
}

// engine.ts の matomezuWorkroomShowRefusal の中身: ワークルーム workroom の AI の show を断るか（断るなら { detail, plugin } の JSON、断らなければ空）
export function workroomShowRefusal(of: Assembled, workroom: string): string {
  const refusal = showRefusalIn(of.catalog.core, hostSourceOrEmpty(), workroom)
  return refusal ? JSON.stringify(refusal) : ""
}
