// ex1: an added plugin with no page type of its own that only adds to the screen (no React)
// Commands (without arguments, with arguments, receiving the right-clicked item), menus to be placed in, default keybindings, dialogs, texts and languages, and a user setting
import { definePlugin, z } from "matomezu"
import { kit } from "./kit"
import { EX1_FRENCH } from "./messages"

export const HELLO_DIALOG = kit.defineDialog({ id: "hello", title: "sayHello" })
export const INSPECT_DIALOG = kit.defineDialogWith<{ item: string }>()({ id: "inspect", title: "inspectItem" })

// Open the greeting dialog. Asks to be put in the stage menu
export const HELLO = kit.defineCommand({
  id: "hello",
  title: "sayHello",
  run: (_ctx, a) => a.openDialog(HELLO_DIALOG.id),
  when: () => true,
  place: { menus: ["@matomezu/base:stage-menu"] },
})

// User setting: the name to greet. Only the user changes it (the AI cannot change it and it is not shown in the settings the AI reads)
export const GREETING_NAME = kit.defineSetting({
  id: "greeting-name",
  title: "greetingName",
  schema: z.string().min(1).max(20),
  default: "matomezu",
  userOnly: true,
})

// French language pack
const FRENCH = kit.defineLanguagePack(EX1_FRENCH)

// language -> id of its language pack
const PACKS = { ja: "matomezu:ja", en: "matomezu:en", fr: FRENCH.id } as const

// Command with arguments: change the language (commands of built-in plugins can also be called with their types)
export const SWITCH_LANG = kit.defineCommand({
  id: "lang",
  title: "switchLanguage",
  run: (_ctx, a, lang: keyof typeof PACKS) => {
    a.command("@matomezu/base:settings-set", { "@matomezu/base:lang": PACKS[lang] })
  },
  when: () => true,
})

// Command that receives the right-clicked item. Asks to be put in the item right-click menu
export const INSPECT = kit.defineCommand({
  id: "inspect",
  title: "inspectItem",
  run: (_ctx, a, target: { item: string }) => a.openDialog(INSPECT_DIALOG.id, target),
  when: () => true,
  place: { contextMenus: ["@matomezu/paper:item-context"] },
})

// Default keys. Only its own commands can be bound; for a command with arguments, write fixed values in args
export const EX1_KEYS = [
  kit.defineKey({ id: "hello-key", key: "Mod+Shift+H", command: HELLO.id, scope: "stage" }),
  kit.defineKey({
    id: "lang-ja-key",
    key: "Mod+Shift+J",
    command: SWITCH_LANG.id,
    scope: "global",
    args: "ja",
    title: "switchToJapanese",
  }),
]

export const EX1 = definePlugin(
  kit.plugin({
    commands: [HELLO, SWITCH_LANG, INSPECT],
    keys: EX1_KEYS,
    dialogs: [HELLO_DIALOG, INSPECT_DIALOG],
    userSettings: [GREETING_NAME],
    languages: [FRENCH],
  }),
)

export default EX1

declare module "matomezu/catalog" {
  interface MessageTable extends Readonly<typeof kit.messages> {}
  interface CommandTable {
    "ex1:hello": typeof HELLO
    "ex1:lang": typeof SWITCH_LANG
    "ex1:inspect": typeof INSPECT
  }
  interface UserSettingTable {
    "ex1:greeting-name": typeof GREETING_NAME
  }
  interface DialogTable {
    "ex1:hello": typeof HELLO_DIALOG
    "ex1:inspect": typeof INSPECT_DIALOG
  }
}
