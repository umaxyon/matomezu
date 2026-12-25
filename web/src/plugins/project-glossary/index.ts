// プロジェクト用語集のプラグイン: プロジェクトごとの用語と使わない言葉を持つページのタイプ（プロジェクト情報のブックに 1 枚）と、
// その行を書くアクション（利用者だけ）、見せる・隠す切り替えのアクション、AI が出す用語提案（レコード・アクション・郵便・確かめるスクリーン）、1 冊に 1 枚の認可ステップ、行を書くダイアログ、
// 字の中の用語に点線を引いて意味を見せる用語の道具
import { defineBuiltin } from "../../plugin-api/builtin"
import { BANNED_SET, CATEGORY_RENAME, GLOSSARY_CLEAR, GLOSSARY_SWITCH, TERM_REMOVE, TERM_SET } from "./actions"
import { FOLLOW_CONSULT, FOLLOW_CONSULT_GONE, TERM_ANSWER, TERM_CONSULT_STOP } from "./consult"
import { ADOPT_ALL_DIALOG, BANNED_DIALOG, RENAME_DIALOG, TERM_DIALOG } from "./dialogs"
import { GLOSSARY_PRESENTATION, PROJECT_GLOSSARY } from "./glossary"
import { kit } from "./kit"
import { ONE_GLOSSARY } from "./permission"
import { TERM_PROPOSAL } from "./proposal"
import {
  TERM_ADOPT,
  TERM_ADOPT_ALL,
  TERM_DECLINE,
  TERM_PROPOSALS_OPENED,
  TERM_PROPOSE,
  TERM_WITHDRAW,
} from "./proposal-actions"
import { TERM_PROPOSAL_MAIL } from "./proposal-mail"
import { TERM_PROPOSALS_SCREEN } from "./screen"
import { TERM_TOOL } from "./term-tool"

export const PROJECT_GLOSSARY_PLUGIN = defineBuiltin(
  kit.plugin({
    title: "Project glossary",
    description: "The terms of each project and the words it does not use",
    pageTypes: [PROJECT_GLOSSARY],
    presentations: [GLOSSARY_PRESENTATION],
    actions: [
      TERM_SET,
      TERM_REMOVE,
      BANNED_SET,
      CATEGORY_RENAME,
      GLOSSARY_SWITCH,
      GLOSSARY_CLEAR,
      TERM_PROPOSE,
      TERM_ADOPT,
      TERM_ADOPT_ALL,
      TERM_DECLINE,
      TERM_WITHDRAW,
      TERM_PROPOSALS_OPENED,
      TERM_ANSWER,
      TERM_CONSULT_STOP,
    ],
    followSteps: [FOLLOW_CONSULT, FOLLOW_CONSULT_GONE],
    subjects: [TERM_PROPOSAL],
    mails: [TERM_PROPOSAL_MAIL],
    screens: [TERM_PROPOSALS_SCREEN],
    permissions: [ONE_GLOSSARY],
    dialogs: [ADOPT_ALL_DIALOG, TERM_DIALOG, BANNED_DIALOG, RENAME_DIALOG],
    tools: [TERM_TOOL],
  }),
)

declare module "../../core/catalog" {
  interface PageTypeTable {
    "@matomezu/project-glossary:project-glossary": typeof PROJECT_GLOSSARY
  }
  interface PresentationTable {
    "@matomezu/project-glossary:project-glossary": typeof GLOSSARY_PRESENTATION
  }
  interface ActionTable {
    "@matomezu/project-glossary:term-set": typeof TERM_SET
    "@matomezu/project-glossary:term-remove": typeof TERM_REMOVE
    "@matomezu/project-glossary:category-rename": typeof CATEGORY_RENAME
    "@matomezu/project-glossary:banned-set": typeof BANNED_SET
    "@matomezu/project-glossary:glossary-switch": typeof GLOSSARY_SWITCH
    "@matomezu/project-glossary:glossary-clear": typeof GLOSSARY_CLEAR
    "@matomezu/project-glossary:term-propose": typeof TERM_PROPOSE
    "@matomezu/project-glossary:term-adopt": typeof TERM_ADOPT
    "@matomezu/project-glossary:term-adopt-all": typeof TERM_ADOPT_ALL
    "@matomezu/project-glossary:term-decline": typeof TERM_DECLINE
    "@matomezu/project-glossary:term-withdraw": typeof TERM_WITHDRAW
    "@matomezu/project-glossary:term-proposals-opened": typeof TERM_PROPOSALS_OPENED
    "@matomezu/project-glossary:term-answer": typeof TERM_ANSWER
    "@matomezu/project-glossary:term-consult-stop": typeof TERM_CONSULT_STOP
  }
  interface SubjectTable {
    "@matomezu/project-glossary:term-proposal": typeof TERM_PROPOSAL
  }
  interface MailTable {
    "@matomezu/project-glossary:term-proposal-mail": typeof TERM_PROPOSAL_MAIL
  }
  interface ScreenTable {
    "@matomezu/project-glossary:term-proposals": typeof TERM_PROPOSALS_SCREEN
  }
  interface PermissionTable {
    "@matomezu/project-glossary:one-glossary": typeof ONE_GLOSSARY
  }
  interface DialogTable {
    "@matomezu/project-glossary:adopt-all": typeof ADOPT_ALL_DIALOG
    "@matomezu/project-glossary:term": typeof TERM_DIALOG
    "@matomezu/project-glossary:rename-category": typeof RENAME_DIALOG
    "@matomezu/project-glossary:banned": typeof BANNED_DIALOG
  }
  interface ToolTable {
    "@matomezu/project-glossary:term-lookup": typeof TERM_TOOL
  }
  interface MessageTable extends Readonly<typeof kit.messages> {}
}

export { glossaryMd } from "./glossary-md"
