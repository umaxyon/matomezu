// プロジェクト用語集のプラグイン: プロジェクトごとの用語と使わない言葉を持つページのタイプ（プロジェクト情報のブックに 1 枚）と、
// その行を書くアクション（利用者だけ）、見せる・隠す切り替えのアクション、1 冊に 1 枚の認可ステップ、行を書くダイアログ
import { defineBuiltin } from "../../../plugin-api/builtin"
import { BANNED_REMOVE, BANNED_SET, GLOSSARY_SWITCH, TERM_REMOVE, TERM_SET } from "./actions"
import { BANNED_DIALOG, TERM_DIALOG } from "./dialogs"
import { GLOSSARY_PRESENTATION, PROJECT_GLOSSARY } from "./glossary"
import { kit } from "./kit"
import { ONE_GLOSSARY } from "./permission"

export const PROJECT_GLOSSARY_PLUGIN = defineBuiltin(
  kit.plugin({
    title: "Project glossary",
    description: "The terms of each project and the words it does not use",
    pageTypes: [PROJECT_GLOSSARY],
    presentations: [GLOSSARY_PRESENTATION],
    actions: [TERM_SET, TERM_REMOVE, BANNED_SET, BANNED_REMOVE, GLOSSARY_SWITCH],
    permissions: [ONE_GLOSSARY],
    dialogs: [TERM_DIALOG, BANNED_DIALOG],
  }),
)

declare module "../../../core/catalog" {
  interface PageTypeTable {
    "@matomezu/project-glossary:project-glossary": typeof PROJECT_GLOSSARY
  }
  interface PresentationTable {
    "@matomezu/project-glossary:project-glossary": typeof GLOSSARY_PRESENTATION
  }
  interface ActionTable {
    "@matomezu/project-glossary:term-set": typeof TERM_SET
    "@matomezu/project-glossary:term-remove": typeof TERM_REMOVE
    "@matomezu/project-glossary:banned-set": typeof BANNED_SET
    "@matomezu/project-glossary:banned-remove": typeof BANNED_REMOVE
    "@matomezu/project-glossary:glossary-switch": typeof GLOSSARY_SWITCH
  }
  interface PermissionTable {
    "@matomezu/project-glossary:one-glossary": typeof ONE_GLOSSARY
  }
  interface DialogTable {
    "@matomezu/project-glossary:term": typeof TERM_DIALOG
    "@matomezu/project-glossary:banned": typeof BANNED_DIALOG
  }
  interface MessageTable extends Readonly<typeof kit.messages> {}
}
