# Build your first matomezu plugin

[日本語](README.ja.md) · [API by task](api.md) · [SDK index](index.md) · [Ids you may name](ids.md)

Save a short note, read it back in a test, install the plugin locally and package it for someone else. Then add a frame that shows only on the boards of chosen projects.

## 1. Create a project

Make sure you can run `matomezu` and `bun` in a terminal. Choose a new or empty folder. If you plan to distribute the plugin, use your own npm package name from the start. The `@matomezu/` scope is reserved for built-ins.

```sh
matomezu new-plugin hello --id @you/hello
cd hello
bun install
bun run typecheck
bun test
```

When `adding a note adds one record` passes, the test library contains one note. Your own library is untouched. The project installs `@matomezu/plugin-sdk` under the name `matomezu`. You can also read this guide in `node_modules/matomezu/docs/`.

## 2. Check the saved text

In `index.ts`, `NOTE` defines the record shape. The `NOTE_ADD` action returns a record with a fresh ID and the supplied `text`. In `test/plugin.test.ts`, add these lines just after the final assertion that counts records.

```ts
const notes = Object.values(instance.state.getState().records[NOTE.id] ?? {})
expect(notes[0]).toMatchObject({ text: "hello" })
```

Run `bun test` again. Change just the text passed to `perform` to `"hello!"` and run the test to see the difference. Update the expectation to match and check that it passes.

Edit labels in `messages.ts`. For example, change the English text of `"add note"` to “Save note” while keeping the key used in the code. Each message needs an `en` entry.

## 3. Try it locally

```sh
matomezu install-plugin .
```

Turn on `@you/hello` in Settings → Plugins. The scaffold registers no views in `ui.ts`, so there is no new button. Ask an AI that has joined matomezu to “Save hello with @you/hello:note-add and read back the @you/hello:note records.” This writes to your actual library. To add a view, see [the memo list example](api.md#ui) or step 5 below.

Installation copies the folder. After edits, check the types, run the tests, install again and turn the plugin back on. The command replaces any installed copy with the same ID.

## 4. Distribute it

```sh
matomezu pack-plugin .
matomezu install-plugin ./you-hello-0.1.0.zip
```

The second command lets you test the exact archive you will share. Enable it again in Settings. Give others the ZIP to install and enable in Settings. For npm, run `matomezu pack-plugin . --dir ../hello-npm` to write a folder to publish. Its `package.json` has a mark that tells it is a matomezu plugin (`matomezu-plugin` in `keywords`) and the range of plugin API versions it works with (`matomezu-plugin-api` in `engines`, made from `pluginApi` in `matomezu.json`). Keep both, and check the name, version and files before you publish from that folder.

## 5. Show it only on the boards of chosen projects

Add a frame (a plugin frame) to the task board that lists the notes from step 1. The user chooses in the project settings which projects' boards show it. You change `index.ts`, `messages.ts`, `ui.ts` and `matomezu.json`.

A plugin frame is drawn on every board that shows its lanes (not on one that shows something else, such as the story map). Look at the values it is given, and return `null` on a board that should not show it.

| Slot | Where it shows | Values given |
| --- | --- | --- |
| `@matomezu/taskboard:plugin-frames` | To the right of the lanes of each board | `project` (the ID of the board's project), `top` (`true` on the top board) |
| `@matomezu/taskboard:lane-frames` | Above the tickets of each lane of each board | `project`, `lane` (the lane's ID), `top` |
| `@matomezu/taskboard:project-settings-general` | A row at the end of General in the project settings | `project` (the ID of the project whose settings are open) |

To show it once on the screen without letting the user choose projects, return `null` when `top` is `false`. In `lane-frames`, check `lane` too, to keep it to one lane.

Replace the `const PLUGIN = …` line of `index.ts` with this. A user setting keeps the IDs of the projects that show the notes.

```ts
export const NOTE_BOARDS = kit.defineSetting({
  id: "note-boards",
  title: "show notes on the board",
  schema: z.array(z.string()),
  default: [],
  userOnly: true,
})

const PLUGIN = definePlugin(kit.plugin({ subjects: [NOTE], actions: [NOTE_ADD], userSettings: [NOTE_BOARDS] }))
```

Add this inside the `declare module` at the end of `index.ts`.

```ts
interface UserSettingTable {
  "@you/hello:note-boards": typeof NOTE_BOARDS
}
```

Add this inside `defineMessages` in `messages.ts`.

```ts
"show notes on the board": { en: "Show notes on the board", ja: "ボードにメモを出す" },
```

Rename `ui.ts` to `ui.tsx`, and change `ui` in `matomezu.json` to `ui.tsx` too. Replace the contents of `ui.tsx` with this.

```tsx
import { definePluginUi, defineWidget, Field, Switch, useActions, useAllowed, useMessages, useRecords, useUserSetting } from "matomezu/ui"
import PLUGIN, { kit, NOTE, NOTE_BOARDS } from "."

// The frame on each board: project is the project of that board
function NotesFrame({ project }: { project: string }) {
  const boards = useUserSetting(NOTE_BOARDS.id) as string[]
  const notes = useRecords(NOTE.id, { where: [], limit: 20 })
  if (!boards.includes(project)) return null
  return (
    <ul>
      {notes.map(n => (
        <li key={n.id}>{n.text}</li>
      ))}
    </ul>
  )
}

// The row in the project settings. It is saved at once, whether the dialog is saved or cancelled
function NotesRow({ project }: { project: string }) {
  const t = useMessages(kit)
  const { perform } = useActions()
  const boards = useUserSetting(NOTE_BOARDS.id) as string[]
  const allowed = useAllowed("@matomezu/base:settings-set", { settings: [NOTE_BOARDS.id] }).ok
  const shown = boards.includes(project)
  const change = () =>
    perform("@matomezu/base:settings-set", {
      values: { [NOTE_BOARDS.id]: shown ? boards.filter(id => id !== project) : [...boards, project] },
    })
  return (
    <Field label={t("show notes on the board")}>
      {id => (
        <Switch
          id={id}
          label={t("show notes on the board")}
          checked={shown}
          disabled={!allowed}
          onChange={change}
        />
      )}
    </Field>
  )
}

const FRAME = defineWidget({
  id: kit.name("notes-frame"),
  slots: ["@matomezu/taskboard:plugin-frames"],
  place: "@matomezu/taskboard:plugin-frames",
  view: NotesFrame,
})
const ROW = defineWidget({
  id: kit.name("notes-row"),
  slots: ["@matomezu/taskboard:project-settings-general"],
  place: "@matomezu/taskboard:project-settings-general",
  view: NotesRow,
})
export default definePluginUi(PLUGIN, { widgets: [FRAME, ROW] })

declare module "matomezu/catalog" {
  interface WidgetTable {
    "@you/hello:notes-frame": typeof FRAME
    "@you/hello:notes-row": typeof ROW
  }
}
```

Install it again and turn it on as in step 3, and add a note. Turn on “Show notes on the board” in General in the project settings: only that project's board lists the notes.

### Keep something different for each project

To keep something for each project, such as a count or the state of a game, put it in a record whose ID is the project's ID, and read it in the frame with `useRecord(COUNTER.id, project)`. It returns `NO_RECORD` until the record is there. The action that makes the record uses the project's ID as `id`, not `ctx.newId()`. A variable outside the component gives every board the same state. With `boundRecords`, the record is deleted when the project is deleted. Add it to `subjects`, `SubjectTable` and `messages.ts` too, as `NOTE` is.

```ts
import { REMOVED } from "matomezu"

export const COUNTER = kit.defineSubject({
  id: "counter",
  title: "counter",
  aiDescription: "The counter of a project (its id is the project's id).",
  record: z.strictObject({ id: z.string(), count: z.number().int() }), // id: the project's id
  boundRecords: [{ subject: "@matomezu/taskboard:project", reads: gone => ({ id: gone }), without: () => REMOVED }],
})
```

## If something goes wrong

| Symptom | What to check |
| --- | --- |
| Tests pass but the folder fails to load | If you use additional npm libraries or rely on tsconfig settings, test with the ZIP during development too. Import Zod from `matomezu`. |
| The plugin turns itself off when you enable it | matomezu turns off a plugin that it cannot assemble, or that does not finish loading or checking the user's data in time. The row in the settings and the warning W037 tell which. Look for endless loops and long work in the entry file, `holds` and `check`. |
| Warning W049 names the plugin | A computation that the host runs by itself, such as `expiresAt` of an annotation kind, keeps taking too long. matomezu stops it each time and tries again later; the plugin stays on. What it tells (such as the instructions a notice carries) is missing meanwhile. Look for endless loops and long work in what the warning tells. |
| Version mismatch | In `matomezu.json`, `version` is your plugin version. The host API version must satisfy the range `^pluginApi`. |
| The plugin breaks the screen | As the user, run `matomezu list-plugins` in a terminal to find the ID, then `matomezu disable-plugin @you/hello`. |
