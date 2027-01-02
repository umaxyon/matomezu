# Plugin API reference

[日本語](api.ja.md) · [Getting started](README.md) · [Full SDK index](index.md) · [Ids you may name](ids.md)

For the documentation matching your installed SDK, open `node_modules/matomezu/docs/`. Use Go to Definition in your editor for exact parameter types. The examples below use the starter project and the SDK examples.

| Task | Entry | Example under the SDK’s examples/ directory |
| --- | --- | --- |
| Create records | `matomezu` | `ex9/cards.ts` |
| Associate IDs with types | `matomezu/catalog` | End of `ex13/index.ts` |
| Display a list | `matomezu/ui` | `ex13/ui.tsx` |
| Exercise an action | `matomezu/testing` | Starter project’s `test/plugin.test.ts` |
| Set up a DOM for tests | `matomezu/testing/preload` | `ex13/bunfig.toml` |

## matomezu

The host engine runs `index.ts`. Keep React and views in the UI entry.

- Pass the translations for each key to `defineMessages`. Use `pluginKit(id, messages)` to get helpers that qualify names with your ID. Here `kit.name("note")` returns `@you/hello:note`.
- In `kit.defineSubject`, `record` describes the complete record and `keys` defines searchable values. Here the text key extracts the note’s body.
- In `kit.defineAction`, `target` identifies the subject and `args` describes the input. An empty string fails validation before the action runs. Targeting an existing note returns a reason for declining the operation.

```ts
import { definePlugin, pluginKit, z } from "matomezu"
import { MESSAGES } from "./messages"

export const kit = pluginKit("@you/hello", MESSAGES)
export const NOTE = kit.defineSubject({
  id: "note",
  title: "note",
  aiDescription: "A short note. Add one with @you/hello:note-add.",
  record: z.strictObject({ id: z.string(), text: z.string().max(2000) }),
  keys: { text: { type: "text", of: note => note.text } },
  aiBrief: note => note.text,
})

export const NOTE_ADD = kit.defineAction({
  id: "note-add",
  title: "add note",
  aiDescription: "Add a note with the text.",
  target: NOTE.id,
  args: z.strictObject({ text: z.string().min(1).max(2000) }),
  run: (now, args, ctx) => {
    if (now !== "none") return { declined: "this adds a new note: leave on out" }
    return { next: { id: ctx.newId(), text: args.text }, result: {} }
  },
})
export default definePlugin(kit.plugin({ subjects: [NOTE], actions: [NOTE_ADD] }))
```

The host stores `next` and returns `result` to the caller. Use `ctx.newId()` for a fresh ID. Register the definitions with `kit.plugin` and export the result of `definePlugin`.

## matomezu/catalog

For folder installs, the host does not supply the runtime values `PARTS` and `partsOf` from this entry. Use it for type augmentation here.

Extend the tables in the same file so TypeScript can look up each definition by ID. The `kit.plugin` call above registers the definitions at runtime.

```ts
declare module "matomezu/catalog" {
  interface MessageTable extends Readonly<typeof kit.messages> {}
  interface SubjectTable { "@you/hello:note": typeof NOTE }
  interface ActionTable { "@you/hello:note-add": typeof NOTE_ADD }
}
```

## UI

Call hooks from `matomezu/ui` inside React components. For JSX, rename the file to `ui.tsx` and update `ui` in `matomezu.json`. In ex13, a screen declared with `kit.defineScreen` shows incomplete memos on a board.

```tsx
const me = useScreen(MEMO_SCREEN)
const { perform } = useActions()
const memos = useRecords(MEMO.id, {
  where: [{ key: "board", eq: me.props.board }, { key: "doneAt", is: "absent" }],
  order: { key: "order", dir: "desc" },
  limit: 50,
})
```

Read the screen arguments with `useScreen`. The `useRecords` query returns up to 50 memos, newest first. A button in each row calls `perform(MEMO_DONE.id, {}, { record: m.id })`. The completed memo drops out of the list.

Name heavy fields that only an opened record needs in `heldLater: { fields: ["body"] }` of `defineSubject`, and windows get them later. `useRecords` and `useRecord` do not return them. Read the one opened record with `useWholeRecord(MEMO.id, id)`, and show that it is loading while it returns `RECORD_WAITING`. When only the later fields do not fit the record, `useRecord` still returns the row and `useWholeRecord` returns `NO_RECORD`: say that they cannot be read. To leave the fields out only of some records, write in `onlyWith` the name of an optional field that only those records have.

Disable a button that sends an answer or mail while `useCanSend()` is false. In a window opened in the browser inside an AI's conversation (a pane browser), it is false while the AI operates that browser, and once that window can no longer send.

In a pane browser, a value that changes while the AI may be typing in the browser is not necessarily what the user wrote, so it is put back afterwards. For this, `restore` of `useHoldUnfinished` is called not only with a draft held before the window was reloaded (a draft being written elsewhere in the same window is not put in), but also with the value from before the AI's operation (`saved` when nothing was being written). If you use `useOnUnmount` to write a half-typed value, pass `{ value, restore }` as its second argument `undo`: the current value, and a function that puts a value back. Without it, text typed by the AI is also written when the input closes.

```tsx
const view = defineWidget({
  id: kit.name("memo-screen-view"),
  slots: [MEMO_SCREEN.id],
  view: MemoScreenView,
})
export default definePluginUi(EX13, { widgets: [view] })
```

Use `defineWidget` to specify the slot and component. Bind the widget to the plugin with `definePluginUi`. See the end of `ex13/ui.tsx` for the corresponding `WidgetTable` entry.

For the slots that put a frame on the task board, the values they give and how to show it only for chosen projects, see [step 5 of the tutorial](README.md).

### Still picture of a bird

A bird added to `@matomezu/base:bird-kind` is drawn from its walking sheet wherever it stands still, such as in the bird shape, so it blurs when enlarged. To keep it sharp, put `still.json` in the folder named by `dir` and write `still: true` in the value. If the file cannot be read or has another form, the walking sheet is drawn.

```json
{
  "front": {
    "outline": "M100 200C140 200 180 240 180 300Z",
    "faces": [
      { "part": "feather", "shade": 1, "d": "M100 200C140 200 180 240 180 300Z" },
      { "fill": "#1b1b1b", "d": "M120 220C124 220 124 226 120 226Z" }
    ]
  },
  "left": { "outline": "…", "faces": [] },
  "right": { "outline": "…", "faces": [] }
}
```

- All three facings, `front`, `left` and `right`, are required.
- `outline` is the outer edge of the bird. `faces` are painted in order, only inside it.
- A face takes either `part` (`feather`, `inner` or `flag`) with `shade`, or a fixed `fill` (`#rrggbb`, in lowercase). A `part` takes its color from the chosen palette, and `shade` (0 to 2) is its brightness.
- Paths use only `M`, `C` and `Z`. Coordinates are pixels of one 448 × 448 frame, and the part shown is x 82 to 410 and y 135 to 383.

## matomezu/testing

`createMatomezu` builds a test library with the supplied plugins enabled. Since this call targets no existing record, `run` receives `"none"` for the current record.

```ts
import { BUILTIN, BUILTIN_CONTROL_CENTER, createMatomezu } from "matomezu/testing"
import PLUGIN, { NOTE_ADD } from ".."

const instance = createMatomezu({
  plugins: [...BUILTIN, PLUGIN],
  controlCenter: BUILTIN_CONTROL_CENTER,
})
const done = instance.actions.perform(NOTE_ADD.id, { text: "hello" })
```

Check `done.ok` for success and `instance.state.getState()` for the resulting state. Passing an empty string for the text makes `done.ok` false.

## matomezu/testing/preload

This entry sets up the DOM before tests and fails a test if an exception stops rendering. The starter project already loads it in `bunfig.toml`. Keep both testing entries out of the plugin itself.

```toml
[test]
preload = ["matomezu/testing/preload"]
```
