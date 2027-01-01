# 最初の追加プラグインを作る

[English](README.md) · [目的別 API](api.ja.md) · [公開名一覧](index.md) · [名指してよい id](ids.md)

短いメモを 1 件保存するプラグインを作ります。まずテストで保存した内容を読み返し、次に手元の matomezu に入れ、続けてほかの人が入れられる ZIP にまとめます。最後に、決めたプロジェクトのボードにだけ出す枠を足します。

## 1. 開発者プロジェクトを作る

端末で `matomezu` と `bun` が使えることを確かめます。空のフォルダか、まだない名前を指定します。配るときは最初から自分の npm パッケージ名を使ってください。`@matomezu/` はビルトイン用です。

```sh
matomezu new-plugin hello --id @you/hello
cd hello
bun install
bun run typecheck
bun test
```

`adding a note adds one record` が通れば、テスト用の書庫にメモが 1 件あります。普段の書庫には書き込みません。SDK は `@matomezu/plugin-sdk` を `matomezu` という名前で入れています。この入門も `node_modules/matomezu/docs/` にあります。

## 2. 保存した本文を確かめる

`index.ts` で `NOTE` がメモの形を決め、`NOTE_ADD` が引数の `text` と新しい ID を持つレコードを返します。`test/plugin.test.ts` で最後の件数の確認の直後に、次の 2 行を足します。

```ts
const notes = Object.values(instance.state.getState().records[NOTE.id] ?? {})
expect(notes[0]).toMatchObject({ text: "hello" })
```

もう一度 `bun test` を実行します。今度は `perform` に渡す本文だけを `"hello!"` に変えると、期待した本文との違いが出ます。期待値も合わせてテストを通してください。

画面に出す言葉は `messages.ts` にまとめます。例えば `"add note"` の `ja` を「メモを追加」に変えても、コードが参照するキーは同じです。英語の `en` は必須です。

## 3. 手元で試す

```sh
matomezu install-plugin .
```

設定の「プラグイン」で `@you/hello` を有効にします。雛形の `ui.ts` は表示を登録していないので、ボタンは増えません。参加中の AI に「@you/hello:note-add で hello を保存し、@you/hello:note のレコードを読み返して」と頼むと、今度は実際の書庫に残ります。画面を作るなら [メモの一覧を表示する例](api.ja.md#ui) か、下の手順 5 に進みます。

フォルダはインストール時にコピーされます。直したら型とテストを確かめ、再度コマンドで入れて有効にします。同じ ID のものは置き換わります。

## 4. 配る

```sh
matomezu pack-plugin .
matomezu install-plugin ./you-hello-0.1.0.zip
```

2 行目で配布物そのものを試せます。設定で再び有効にしてください。相手には ZIP を渡し、設定から入れて有効にしてもらいます。npm 用には `matomezu pack-plugin . --dir ../hello-npm` で公開用フォルダを作れます。生成された `package.json` には、matomezu のプラグインだと分かる印（`keywords` の `matomezu-plugin`）と、使えるプラグイン API の版の範囲（`engines` の `matomezu-plugin-api`。`matomezu.json` の `pluginApi` から作ります）が入ります。この 2 つは消さずに、名前、版、同梱ファイルを確認してから公開します。

## 5. 決めたプロジェクトのボードにだけ出す

タスクボードに枠（プラグインフレーム）を足し、手順 1 のメモを並べます。どのプロジェクトのボードに出すかは、利用者がプロジェクト設定で選びます。直すのは `index.ts`、`messages.ts`、`ui.ts`、`matomezu.json` です。

プラグインフレームは、レーンを並べているボードの全部に描かれます（ストーリーマップなど、レーンの無い見せ方のボードには出ません）。渡される値を見て、出さないボードでは `null` を返します。

| スロット | 出る所 | 渡される値 |
| --- | --- | --- |
| `@matomezu/taskboard:plugin-frames` | 各ボードのレーンの右 | `project`（ボードのプロジェクトの ID）、`top`（一番上のボードなら `true`） |
| `@matomezu/taskboard:lane-frames` | 各ボードの、各レーンのチケットの上 | `project`、`lane`（レーンの ID）、`top` |
| `@matomezu/taskboard:project-settings-general` | プロジェクト設定の「全般」の末尾の行 | `project`（設定を開いたプロジェクトの ID） |

プロジェクトを選ばせず、画面に 1 つだけ出すなら、`top` が `false` のとき `null` を返します。`lane-frames` では、`lane` も見て 1 つのレーンに絞ります。

`index.ts` の `const PLUGIN = …` の行を、次に置き換えます。出すプロジェクトの ID の並びを、利用者の設定に持ちます。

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

`index.ts` の末尾の `declare module` の中に足します。

```ts
interface UserSettingTable {
  "@you/hello:note-boards": typeof NOTE_BOARDS
}
```

`messages.ts` の `defineMessages` の中に足します。

```ts
"show notes on the board": { en: "Show notes on the board", ja: "ボードにメモを出す" },
```

`ui.ts` を `ui.tsx` に改名し、`matomezu.json` の `ui` も `ui.tsx` に変えます。`ui.tsx` の中身は次にします。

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

手順 3 のとおりに入れ直して有効にし、メモを 1 件足しておきます。プロジェクト設定の「全般」で「ボードにメモを出す」をオンにすると、そのプロジェクトのボードにだけメモが並びます。

### プロジェクトごとに違う状態を持つ

数やゲームの盤面などをプロジェクトごとに持つときは、プロジェクトの ID を自分の ID にしたレコードに入れ、枠の中で `useRecord(COUNTER.id, project)` で読みます。レコードがまだ無い間は `NO_RECORD` が返ります。作るアクションでは、`ctx.newId()` でなくプロジェクトの ID を `id` にします。コンポーネントの外の変数に置くと、全部のボードが同じ状態になります。`boundRecords` を書くと、プロジェクトを消したときにレコードも消えます。`NOTE` と同じように、`subjects` と `SubjectTable` と `messages.ts` にも足します。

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

## 困ったとき

| 困ったとき | 確かめること |
| --- | --- |
| テストは通るのにフォルダから入らない | 独自の npm ライブラリや tsconfig の設定が必要なら、開発中も ZIP で試します。Zod は `matomezu` から読みます。 |
| 有効にしても、無効に戻ってしまう | 組めないプラグインと、読み込みやデータの確認が決まった時間で終わらないプラグインは、matomezu が無効に戻します。どちらかは、設定の行と warning W037 で分かります。入口のファイル・`holds`・`check` に、終わらない繰り返しや長い処理がないか確かめます。 |
| warning W049 にプラグインの名前が出る | アノテーションの種類の `expiresAt` など、常駐が自分で行う計算が、続けて決まった時間で終わっていません。matomezu はその計算だけを打ち切り、しばらくしてからまた計算します（プラグインは有効のままです）。その間は、計算の結果（知らせに添える指示など）が抜けます。warning が示す計算に、終わらない繰り返しや長い処理がないかを確認してください。 |
| 版が合わない | `matomezu.json` の `version` は自作プラグインの版です。ホストの API の版が `^pluginApi` の範囲にあるかを確認します。 |
| 画面を操作できなくなった | 利用者が端末で `matomezu list-plugins` で ID を確認し、`matomezu disable-plugin @you/hello` で無効にできます。 |
