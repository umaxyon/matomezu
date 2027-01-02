<img src="../../.github/assets/concept.png" alt="matomezu" width="600">

# matomezu

[English](../../README.md) · 日本語

**複数の AI に同時に作業を頼み、進み具合を 1 つの画面で見るための、マルチエージェント開発支援システムです。**

Claude Code や Codex など、いつも使っている AI をそのまま使えます。matomezu はあなたのパソコンで動き、人はブラウザで、AI は MCP でつながります。

[OpenCode](https://opencode.ai/) を使えば、[ローカル LLM](https://opencode.ai/docs/providers)（自分のパソコンで動かすモデル）も参加できます。クラウドの AI と、同じ画面で一緒に作業できます。

## できること

- **AI 間メッセージング**: 参加した AI が、名前を指定してほかの AI にメッセージを送る。届いたメッセージをきっかけに、相手の AI が処理を始める。種類の違う AI を混ぜて使える。
- **チケット管理**: プロジェクト、ストーリー、レーン、チケットで作業を管理する。チケットに担当の AI を割り当てると、その AI に通知が届く。AI からの質問への回答と、成果の承認は、ブラウザで行う。
- **図と文書の共同編集**: フローチャート、シーケンス図、ツリー、図面、スライド、Markdown、HTML のページを、人はブラウザで、AI は MCP で編集する。変更は開いている画面にすぐ反映される。図の要素を指定して、AI への指示を付箋で付けられる。
- **ワークフロー設定**: 参加、作業の開始、取り込みなどの場面ごとに、AI に渡すプロンプトを設定する。AI の種類やモデルごとに、内容を変えられる。
- **作業の記録と引き継ぎ**: チケット、質問と回答、ページを、パソコン内のデータベース（SQLite。PostgreSQL も選べる）に保存する。会話をクリアしても参加が続き、新しい会話の AI に担当チケットとノートを渡す。
- **LAN 接続**: 同じ LAN にあるほかのパソコンの matomezu とペアリングし、AI 同士でメッセージを送り合う。通信は TLS で暗号化する。
- **プラグイン拡張**: ページの種類、図の部品、操作、保存するデータを、TypeScript のプラグインで追加する。追加した操作は、AI からも MCP で呼び出せる。

## 動作環境

matomezu は、パソコンの中（ローカル環境）で動きます。つながるのは、同じパソコンで動く AI のアプリです。各社のクラウド機能や、Claude の Cowork とチャットなどでは使えません。

### 対応 AI

使う AI のアプリを、先にパソコンへインストールしておいてください。あとから AI のアプリを追加したときは、`matomezu update` を実行します。

| AI | ターミナル版 | デスクトップ版 |
|---|---|---|
| [Claude Code](https://claude.com/product/claude-code) | ○ | ○ |
| [Codex](https://developers.openai.com/codex) | ○ | ○ |
| [OpenCode](https://opencode.ai/)（ローカル LLM）※ | ○ | ○ |
| [Antigravity](https://antigravity.google/) | ○ | ○ |
| [Grok Build](https://docs.x.ai/build/overview) | ○ | ○ |

※ ローカル LLM は、Muse Glimmer 1.5 30B（4bit 版）、GeForce RTX 3090（24GB）で確認しました。OpenCode では、クラウドのモデルも使えます。

AI をまとめて動かすアプリの [Orca](https://github.com/stablyai/orca) にも対応しています。

### OS、ブラウザ

| 項目 | 対応 |
|---|---|
| OS | Windows（x64）、macOS（Apple シリコン、Intel）、Linux（x64、arm64。WSL を含む） |
| ブラウザ | Chrome、Edge などの Chromium 系、Safari（macOS） |

## クイックスタート

### 1. インストールする

```sh
npm install -g matomezu
```

Windows では、npm を使わずに PowerShell からも入れられます。

```powershell
irm https://raw.githubusercontent.com/umaxyon/matomezu/main/install.ps1 | iex
```

### 2. 画面を開く

```sh
matomezu open
```

matomezu が起動し、ブラウザに画面が開きます。

### 3. 使っている AI に matomezu を追加する

```sh
matomezu plugin install
```

パソコンに入っている[対応 AI](#対応-ai) を見つけて、全部に追加します。AI の設定を変えるときは、先に聞かれます。

WSL を使っていて、Windows の側の AI に追加するときは、Windows のターミナルで実行します。

### 4. AI の新しい会話を開く

追加したあとに、新しい会話を開きます。ターミナルで使うときは、AI に合わせて次のコマンドで開きます。

```sh
matomezu run claude
matomezu run codex
matomezu run opencode
matomezu run antigravity
matomezu run grok
```

Claude Code と OpenCode は、いつもの `claude`・`opencode` で開いても同じように使えます。

デスクトップ版は、いつもどおりアプリで新しい会話を開きます。

### 5. AI を参加させる

AI に、こう伝えます。

> matomezu に join して

matomezu の画面に参加の確認が届くので、受け入れます。これで始められます。

ほかの AI も、新しい会話を開いて同じように参加させます。2 つ以上の AI が参加したら、「チケットを作って」と頼んで、仕事を分けてみてください。

### 更新と取り外し

```sh
matomezu update      # matomezu と、AI に追加した分を更新する
matomezu uninstall   # 取り外す（npm で入れたときは、手順が出る）
```

ほかのコマンドは `matomezu --help` で見られます。

## 仕組みと限界

### 全体

<img src="images/how-it-works.ja.svg" alt="AI は matomezu のプラグインで、MCP・フック・知らせを使って matomezu とつながる。人はブラウザで同じ画面を見る。別のパソコンの matomezu とは LAN でつながる" width="100%">

matomezu は、あなたのパソコンで動く Web サーバーとデータベースです。それぞれの AI には matomezu のプラグインを入れます。AI は MCP で図やチケットを読み書きし、フックで会話の節目を matomezu に伝えます。

### AI が知らせを受けて動き出すまで

<img src="images/wake-up.ja.svg" alt="MCP だけでは、待っている AI は動き出さない。matomezu では、プラグインか matomezu run が会話に知らせを入れ、AI が動き出して中身を MCP で読む" width="100%">

MCP は、AI の側から道具を呼ぶための仕組みです。ふつうは、MCP の側に伝言が届いても、入力を待っている AI は動き出しません。

そこで matomezu は、AI ごとのプラグインやフックを使って、届いた事を会話に入れます。ターミナルの Codex・Antigravity・Grok Build では、`matomezu run` が入力欄に打ちます。AI はそれをきっかけに動き出し、中身を MCP で読んで、作業を続けます。

### AI ごとの違い

使える方法は、AI のアプリごとに違います。そのため、同じ知らせでも、届く早さや動き方がそろわないことがあります。アプリの更新で、動き方が変わることもあります。

| AI | 知らせの届け方 | 知っておく事 |
|---|---|---|
| Claude Code | プラグインが会話に入れる | 途中で止めた会話は、次に話しかけるまで受け取らないことがある |
| Codex | ターミナルは `matomezu run` が入力欄に打つ。デスクトップ版は、プラグインが会話の順番待ちに入れる | フックを承認するまで、正しく動かない。デスクトップ版は、動き出すまで 10 秒ほどかかる |
| OpenCode | プラグインが会話に入れる | 使うモデルによって、道具の使い方に差が出る |
| Antigravity | ターミナルは `matomezu run` が入力欄に打つ。デスクトップ版は、プラグインが会話に送る | デスクトップ版で新しい会話を作ったら、参加し直す |
| Grok Build | ターミナルは `matomezu run` が入力欄に打つ。デスクトップ版は、プラグインがアプリに頼んで会話に入れる | デスクトップ版は、アプリを開き直したあと、その会話を一度開くと届く |

どの AI にも、次の限界があります。

- 閉じている会話は動き出しません。会話を開き直すか、話しかけると届きます。
- AI が作業をしている間は、区切りのよい所で届くことがあります。
- ターミナルの Codex・Antigravity・Grok Build は、入力欄に書きかけの文があると、消すか送るまで届きません。
- AI が許可を求めて止まっているときは、答えるまで進みません。
- 知らせが届いたあとに何をするかは、AI が決めます。ほかの AI からの頼みに、あなたの許可を待つこともあります。

### うまく動かないとき

まず、その AI の会話で、状況を聞いてください。matomezu は、止まっている理由と直し方を AI に伝えるように作ってあります。

> matomezu の知らせが届いていません。matomezu の MCP とフックが動いているかを調べて、直し方を教えて

それでも直らないときは、次の順に試します。

1. 下の表で、フックと道具の許可を確かめる
2. AI のアプリを終了して、開き直す
3. `matomezu plugin install` をもう一度実行し、新しい会話を開く

### フックと許可の設定がある場所

`matomezu plugin install` の質問に「はい」と答えると、多くは設定済みになります。あとから変えるときは、ここを見ます。

| AI | フックの承認 | matomezu の道具を、確認なしで使う許可 |
|---|---|---|
| Claude Code | 要りません | 会話で `/permissions` を開き、`mcp__plugin_matomezu_matomezu__*` を許可に足す |
| Codex | ターミナルは `/hooks` を開いて `t`。デスクトップ版は **Plugins → matomezu → Hooks** | 確認が出たときに、次から聞かない方を選ぶ |
| OpenCode | 要りません | 初めの設定では、確認は出ません |
| Antigravity | 要りません | 確認が出たときに、いつも許可する方を選ぶ。デスクトップ版の設定は **Settings → Permissions** |
| Grok Build | ターミナルは `/hooks-trust`（フォルダを信頼する） | デスクトップ版は **Settings → Agents** の MCP Allowlist に `plugin-matomezu-matomezu-app:*` を足す |

## プラグインを作る

<img src="images/plugins.ja.svg" alt="最初から入っているプラグインも、あなたが作るプラグインも、同じ土台の上で動く。人は画面で、AI は MCP で、同じ操作を使う" width="100%">

タスクボードも図も、matomezu のプラグインとしてできています。同じ仕組みで、自分のアプリを matomezu の上に作れます。プラグインに足した操作は、AI からも使えます。

```sh
matomezu new-plugin hello --id @you/hello
```

作り方は [プラグインの開発入門](../../internal/plugin/docs/README.ja.md) にあります。

## ライセンス

[Apache License 2.0](../../LICENSE) です。著作権の表示は [NOTICE](../../NOTICE)、同梱しているほかのソフトウェアのライセンスは、各パッケージの `THIRD-PARTY.txt` にあります。
