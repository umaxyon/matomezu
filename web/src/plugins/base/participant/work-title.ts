// 作業名: 参加しているワークルームの名前と作業から作る、AI のセッション名に書く名前。
// 一覧で末尾が切れても、会話ではワークルーム、ADE では作業を見分けられる順にする。
// 管理者のワークルームは、作業が無くても空きと添えない（仕事を配る側なので）。
// 書くのは AI のプログラムのフックと、ADE のワークスペースの表示名（どちらもホストが行う）。利用者の設定の項目で、書くのを止められる
import { z } from "zod"
import type { CoreCatalog } from "../../../core/core-catalog"
import { type Lang, translate } from "../../../core/i18n/i18n"
import { type RecordSource, readerOf } from "../../../core/record-source"
import { NO_RECORD } from "../../../core/records"
import { langOf, type Settings, userSetting } from "../../../core/settings"
import { kit } from "../kit"
import { workRecordNameOf, workRecordNameReadsOf, workRecordTitleOf, workroomWorkFrom } from "./activity"
import { ADMIN_MARK, adminWorkroomIn } from "./admin-mark"
import { WORKROOM, workroomIn } from "./workroom"

export const SESSION_RENAME = kit.defineSetting({
  id: "session-rename",
  title: "Name sessions by work",
  help: kit.message("Name each AI's conversation by its work name, made from its workroom's name and its current work"),
  schema: z.boolean(),
  default: true,
  userOnly: true, // 利用者が自分の見え方のために決める（AI は変えられず、頼むだけ）
  proposable: true,
})

const IDLE_TITLE = kit.message("{name} (idle)")
const LEFT_TITLE = kit.message("{name} (left)")

// セッション名に書く名前（作業名か、外れた会話の名前）。off は、利用者の設定が書くのを止めている（名前を書かない）
export type WorkTitle = { kind: "title"; title: string; sessionTitle?: string } | { kind: "off" }

// 利用者の設定 settings で、ワークルーム（id と名前 name）に参加しているセッションの作業名（言語は設定の言語。選んでいなければ fallback）。
// 作業中なら作業の題名と名前、作業が無ければ空きと添え（管理者のワークルームは名前だけ）、作業を答える種類が無ければ名前だけ
export function workTitleIn(
  catalog: CoreCatalog,
  settings: Settings,
  source: RecordSource,
  workroom: { id: string; name: string },
  fallback: Lang = "en",
): WorkTitle {
  const global = userSetting(catalog, settings, SESSION_RENAME.id) !== false
  const read = readerOf(catalog, source, [ADMIN_MARK.id, WORKROOM.id])
  const room = workroomIn(read, workroom.id)
  const rename = room === NO_RECORD ? global : (room.sessionRename ?? global)
  if (!global && !rename) return { kind: "off" }
  // ADE は従来の全体設定だけに従う。名前が同じなら会話用の値を省く。
  const titles = (workspace: string, session = workspace): WorkTitle => {
    const title = global ? workspace : ""
    const sessionTitle = rename ? session : ""
    return title === sessionTitle ? { kind: "title", title } : { kind: "title", title, sessionTitle }
  }
  const work = workroomWorkFrom(catalog, source, workroom.id)
  if (work === "unknown") return titles(workroom.name)
  if (work.kind === "working") {
    const name = workRecordNameOf(catalog, readerOf(catalog, source, workRecordNameReadsOf(catalog)), work.key)
    if (!name) return titles(workroom.name)
    const task = workRecordTitleOf(name)
    return titles(`${task} ${workroom.name}`, `${workroom.name} ${task}`)
  }
  if (adminWorkroomIn(read) === workroom.id) return titles(workroom.name)
  return titles(translate(catalog.messages, langOf(catalog, settings, fallback), IDLE_TITLE, { name: workroom.name }))
}

// 利用者の設定 settings で、ワークルームの名前 name から外れた（別の会話が入った・利用者が外した）セッションに書く名前（一覧で、今の会話と見分ける。言語は workTitleIn と同じ）
export function leftTitleIn(
  catalog: CoreCatalog,
  settings: Settings,
  name: string,
  fallback: Lang = "en",
  rename?: boolean,
): WorkTitle {
  if ((rename ?? userSetting(catalog, settings, SESSION_RENAME.id)) === false) return { kind: "off" }
  return {
    kind: "title",
    title: translate(catalog.messages, langOf(catalog, settings, fallback), LEFT_TITLE, { name }),
  }
}
