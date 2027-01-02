# 追加プラグインの API リファレンス

[English](api.md) · [開発入門](README.ja.md) · [全入口の公開名一覧](index.md) · [名指してよい id の一覧](ids.md)

手元の SDK に対応する説明は `node_modules/matomezu/docs/` にあります。引数の正確な型はエディタの「定義へ移動」で確認できます。以下は入門の雛形と SDK の見本から、目的ごとに抜き出した例です。

| 目的 | 入口 | 見本の場所（SDK の examples/ 以下） |
| --- | --- | --- |
| レコードを作る | `matomezu` | `ex9/cards.ts` |
| ID と型を結び付ける | `matomezu/catalog` | `ex13/index.ts` の末尾 |
| 画面に一覧を出す | `matomezu/ui` | `ex13/ui.tsx` |
| 操作を試す | `matomezu/testing` | 雛形の `test/plugin.test.ts` |
| テストで DOM を使う | `matomezu/testing/preload` | `ex13/bunfig.toml` |

## matomezu

`index.ts` はホストのエンジンで動きます。React と画面のコードは `ui.ts` 側に置きます。

- `defineMessages` にキーごとの訳を渡します。`pluginKit(id, messages)` で自分の ID を補う関数一式を作ります。`kit.name("note")` は `@you/hello:note` を返します。
- `kit.defineSubject` の `record` はレコード全体の形、`keys` は検索に使う値です。例えば `text: { type: "text", of: note => note.text }` で本文を検索のキーにします。
- `kit.defineAction` の `target` は対象の ID、`args` は引数の形です。下の例は空の本文を実行前に断り、既存のメモを指定したときは理由を返します。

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

`next` が保存する内容、`result` が呼び出し元に返す値です。`ctx.newId()` で新しい ID を発行します。`kit.plugin` に定義を登録し、`definePlugin` の戻り値を公開します。

## matomezu/catalog

フォルダから入れるとき、ホストはこの入口の実行時の値（`PARTS` と `partsOf`）を提供しません。ここでは型の書き足しだけに使います。

型を使う側が ID から定義を引けるように、同じファイルで表に書き足します。実行時の登録は上の `kit.plugin` が受け持ちます。

```ts
declare module "matomezu/catalog" {
  interface MessageTable extends Readonly<typeof kit.messages> {}
  interface SubjectTable { "@you/hello:note": typeof NOTE }
  interface ActionTable { "@you/hello:note-add": typeof NOTE_ADD }
}
```

## UI

`matomezu/ui` のフックは React のコンポーネントで呼びます。JSX を使う場合は `ui.tsx` に改名し、`matomezu.json` の `ui` も合わせます。見本 ex13 では `kit.defineScreen` で宣言した画面に、ボードごとの未完了メモを出します。

```tsx
const me = useScreen(MEMO_SCREEN)
const { perform } = useActions()
const memos = useRecords(MEMO.id, {
  where: [{ key: "board", eq: me.props.board }, { key: "doneAt", is: "absent" }],
  order: { key: "order", dir: "desc" },
  limit: 50,
})
```

`useScreen` から開いた画面の引数を読み、`useRecords` で新しい順に最大 50 件を取得します。各行のボタンで `perform(MEMO_DONE.id, {}, { record: m.id })` を呼ぶと、そのメモが完了して一覧から外れます。

開いたときだけ要る重いフィールドは、`defineSubject` の `heldLater: { fields: ["body"] }` に名乗ると、窓には後から渡します。`useRecords`・`useRecord` の答えには入りません。開いた 1 件は `useWholeRecord(MEMO.id, id)` で読み、`RECORD_WAITING` の間は「読み込み中」と見せます。後読みフィールドだけが形に合わないレコードでは、`useRecord` は行を返し、`useWholeRecord` は `NO_RECORD` を返します。読めない事を見せてください。一部のレコードだけで後から渡すときは、そのレコードだけが持つ省略可能なフィールドの名前を `onlyWith` に書きます。

答えや郵便を送るボタンは、`useCanSend()` が false の間は押せなくします。AI の会話の中のブラウザ（内蔵ブラウザ）で開いた窓では、AI がそのブラウザを操作している間と、その窓から送れなくなったあとに false になります。

内蔵ブラウザの窓では、AI がそのブラウザに字を打てる間に変わった値は、利用者の書いた物とは限らないので、あとで元に戻します。そのため `useHoldUnfinished` の `restore` は、読み直す前の窓で預けた書きかけ（同じ窓のほかの所で書いている物は入りません）のほか、AI の操作の前の値（書いていなかったときは `saved`）でも呼ばれます。`useOnUnmount` で打ちかけの値を書くなら、2 つ目の引数 `undo` に、今の値 `value` と、値を戻す関数 `restore` を渡します。渡さないと、AI が打った字も、入力欄が閉じるときに書かれます。

```tsx
const view = defineWidget({
  id: kit.name("memo-screen-view"),
  slots: [MEMO_SCREEN.id],
  view: MemoScreenView,
})
export default definePluginUi(EX13, { widgets: [view] })
```

`defineWidget` で表示先とコンポーネントを指定し、`definePluginUi` で定義に結び付けます。`WidgetTable` の書き足しは `ex13/ui.tsx` の末尾にあります。

タスクボードに枠を出すスロットと、そこに渡される値、決めたプロジェクトにだけ出す書き方は[開発入門の 5](README.ja.md) にあります。

### 止まった鳥の絵

`@matomezu/base:bird-kind` に足した鳥は、鳥のシェイプのように止まって見せる所でも歩く絵のシートで描くので、大きくするとぼけます。ぼけないようにするには、`dir` のフォルダに `still.json` を置き、値に `still: true` を書きます。ファイルが読めないときと形が合わないときは、歩く絵のシートで描きます。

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

- 向きは `front`（正面）・`left`（左）・`right`（右）の 3 つとも要ります。
- `outline` は鳥の外形です。`faces` は並びの順に、外形の中だけに塗ります。
- 面には、`part`（`feather`・`inner`・`flag`）と `shade` の組か、決まった色 `fill`（小文字の `#rrggbb`）のどちらかを書きます。`part` は選んだ配色の色で塗り、`shade`（0〜2）はその明るさです。
- パスに使えるのは `M`・`C`・`Z` だけです。座標は 1 コマ 448 × 448 の px で、見せる範囲は x が 82〜410、y が 135〜383 です。

## matomezu/testing

`createMatomezu` はテスト用の書庫を作り、渡したプラグインを有効にして組み立てます。追加先のレコードを指定しないので、新規作成の `run` に `"none"` が届きます。

```ts
import { BUILTIN, BUILTIN_CONTROL_CENTER, createMatomezu } from "matomezu/testing"
import PLUGIN, { NOTE_ADD } from ".."

const instance = createMatomezu({
  plugins: [...BUILTIN, PLUGIN],
  controlCenter: BUILTIN_CONTROL_CENTER,
})
const done = instance.actions.perform(NOTE_ADD.id, { text: "hello" })
```

`done.ok` で成否を、`instance.state.getState()` で保存後の状態を確認します。空文字を渡したときは `done.ok` が false になります。

## matomezu/testing/preload

テストの前に DOM を用意し、描画が例外で止まったときにテストを失敗させます。雛形の `bunfig.toml` で読み込み済みです。テスト用の 2 入口はプラグイン本体で読み込みません。

```toml
[test]
preload = ["matomezu/testing/preload"]
```
