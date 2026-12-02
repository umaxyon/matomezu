// 常駐がワークルームについて引く物: 管理者のワークルームか・作業名・作業机・引継ぎページの頼み・作業の様子。
// レコードはホストの読み口から引く（口が無ければ、レコードが無い物として答える）。台帳アセンブルの結果（Assembled）は、呼ぶたびに引数で受ける

import { rowsLibraryOf } from "../core/folders-tree"
import { readerOf } from "../core/record-source"
import { restoreSettings } from "../core/settings"
import {
  handoffDueIn,
  isChosenAdminWorkroomIn,
  myWorkdeskIn,
  READS_ADMIN,
  workroomActivitiesFrom,
  workTitleIn,
} from "../plugins/base"
import type { Assembled } from "../store/plugin"
import { hostSourceOrEmpty } from "./records"

// engine.ts の matomezuIsChosenAdminWorkroom の中身: ワークルーム（id）が、利用者が選んだ管理者のワークルームか（isChosenAdminWorkroomIn）
export function isChosenAdminWorkroom(of: Assembled, workroom: string): boolean {
  return isChosenAdminWorkroomIn(readerOf(of.catalog.core, hostSourceOrEmpty(), [READS_ADMIN.subject]), workroom)
}

// engine.ts の matomezuWorkTitle の中身: ワークルーム（id と名前）に参加しているセッションの作業名（WorkTitle の JSON。設定が止めていれば off のまま）
export function workTitle(of: Assembled, settings: string, workroom: string, name: string): string {
  return JSON.stringify(
    workTitleIn(of.catalog.core, restoreSettings(JSON.parse(settings)), hostSourceOrEmpty(), { id: workroom, name }),
  )
}

// engine.ts の matomezuMyWorkdesk の中身: ワークルーム workroom の作業机（MyWorkdesk の JSON）。folders は書庫のフォルダの行の全部
export function myWorkdesk(of: Assembled, workroom: string, folders: string): string {
  const source = hostSourceOrEmpty()
  const { folders: table } = rowsLibraryOf(JSON.parse(folders) as unknown[], {})
  return JSON.stringify(myWorkdeskIn(of.catalog.core, source, table, workroom))
}

// engine.ts の matomezuHandoffDue の中身: ワークルーム workroom の AI が、ターンを終える前に書く引継ぎページの頼み（無ければ空）
export function handoffDue(of: Assembled, workroom: string): string {
  return handoffDueIn(of.catalog.core, hostSourceOrEmpty(), workroom)
}

// engine.ts の matomezuWorkroomActivities の中身: ワークルームの id の並び workrooms（JSON）それぞれの作業の様子（id → working・idle・unknown の JSON）
export function workroomActivities(of: Assembled, workrooms: string): string {
  return JSON.stringify(workroomActivitiesFrom(of.catalog.core, hostSourceOrEmpty(), JSON.parse(workrooms) as string[]))
}
