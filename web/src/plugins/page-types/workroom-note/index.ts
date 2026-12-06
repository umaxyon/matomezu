// ワークルームのノートのプラグイン: ノートのページのタイプ（ワークルームノート・運用ノート・管理者ノート・プロジェクトの管理者ノート）と、その行のレコード、行を書くアクション、字数の上限の設定、書ける者の認可ステップ
import { defineBuiltin } from "../../../plugin-api/builtin"
import { NOTE_LINE_ADD, NOTE_LINE_REMOVE, NOTE_LINE_UPDATE } from "./actions"
import { NOTE_LINE_DIALOG } from "./dialogs"
import { kit } from "./kit"
import { NOTE_LINE } from "./line"
import { NOTE_PRESENTATION, WORKROOM_NOTE } from "./note"
import { NOTE_WRITERS } from "./permission"
import { ADMIN_NOTE_LIMIT, OPERATIONS_NOTE_LIMIT, PROJECT_ADMIN_NOTE_LIMIT, WORKROOM_NOTE_LIMIT } from "./settings"

export const WORKROOM_NOTE_PLUGIN = defineBuiltin(
  kit.plugin({
    title: "Workroom notebooks",
    description: "Notes each workroom keeps across sessions: what is going on, and how to work here",
    pageTypes: [WORKROOM_NOTE],
    presentations: [NOTE_PRESENTATION],
    subjects: [NOTE_LINE],
    actions: [NOTE_LINE_ADD, NOTE_LINE_UPDATE, NOTE_LINE_REMOVE],
    userSettings: [WORKROOM_NOTE_LIMIT, OPERATIONS_NOTE_LIMIT, ADMIN_NOTE_LIMIT, PROJECT_ADMIN_NOTE_LIMIT],
    permissions: [NOTE_WRITERS],
    dialogs: [NOTE_LINE_DIALOG],
  }),
)

declare module "../../../core/catalog" {
  interface PageTypeTable {
    "@matomezu/workroom-note:workroom-note": typeof WORKROOM_NOTE
  }
  interface PresentationTable {
    "@matomezu/workroom-note:workroom-note": typeof NOTE_PRESENTATION
  }
  interface SubjectTable {
    "@matomezu/workroom-note:note-line": typeof NOTE_LINE
  }
  interface ActionTable {
    "@matomezu/workroom-note:note-line-add": typeof NOTE_LINE_ADD
    "@matomezu/workroom-note:note-line-update": typeof NOTE_LINE_UPDATE
    "@matomezu/workroom-note:note-line-remove": typeof NOTE_LINE_REMOVE
  }
  interface UserSettingTable {
    "@matomezu/workroom-note:workroom-note-limit": typeof WORKROOM_NOTE_LIMIT
    "@matomezu/workroom-note:operations-note-limit": typeof OPERATIONS_NOTE_LIMIT
    "@matomezu/workroom-note:admin-note-limit": typeof ADMIN_NOTE_LIMIT
    "@matomezu/workroom-note:project-admin-note-limit": typeof PROJECT_ADMIN_NOTE_LIMIT
  }
  interface PermissionTable {
    "@matomezu/workroom-note:note-writers": typeof NOTE_WRITERS
  }
  interface DialogTable {
    "@matomezu/workroom-note:note-line": typeof NOTE_LINE_DIALOG
  }
  interface MessageTable extends Readonly<typeof kit.messages> {}
}
