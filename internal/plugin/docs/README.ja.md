# 最初の追加プラグインを作る

[English](README.md) · [目的別 API](api.ja.md) · [公開名一覧](index.md) · [名指してよい id](ids.md)

短いメモを 1 件保存するプラグインを作ります。まずテストで保存した内容を読み返し、次に手元の matomezu に入れ、最後にほかの人が入れられる ZIP にまとめます。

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

設定の「プラグイン」で `@you/hello` を有効にします。雛形の `ui.ts` は表示を登録していないので、ボタンは増えません。参加中の AI に「@you/hello:note-add で hello を保存し、@you/hello:note のレコードを読み返して」と頼むと、今度は実際の書庫に残ります。画面を作るなら [メモの一覧を表示する例](api.ja.md#ui) に進みます。

フォルダはインストール時にコピーされます。直したら型とテストを確かめ、再度コマンドで入れて有効にします。同じ ID のものは置き換わります。

## 4. 配る

```sh
matomezu pack-plugin .
matomezu install-plugin ./you-hello-0.1.0.zip
```

2 行目で配布物そのものを試せます。設定で再び有効にしてください。相手には ZIP を渡し、設定から入れて有効にしてもらいます。npm 用には `matomezu pack-plugin . --dir ../hello-npm` で公開用フォルダを作れます。生成された `package.json` には、matomezu のプラグインだと分かる印（`keywords` の `matomezu-plugin`）と、使えるプラグイン API の版の範囲（`engines` の `matomezu-plugin-api`。`matomezu.json` の `pluginApi` から作ります）が入ります。この 2 つは消さずに、名前、版、同梱ファイルを確認してから公開します。

| 困ったとき | 確かめること |
| --- | --- |
| テストは通るのにフォルダから入らない | 独自の npm ライブラリや tsconfig の設定が必要なら、開発中も ZIP で試します。Zod は `matomezu` から読みます。 |
| 版が合わない | `matomezu.json` の `version` は自作プラグインの版です。ホストの API の版が `^pluginApi` の範囲にあるかを確認します。 |
| 画面を操作できなくなった | 利用者が端末で `matomezu list-plugins` で ID を確認し、`matomezu disable-plugin @you/hello` で無効にできます。 |
