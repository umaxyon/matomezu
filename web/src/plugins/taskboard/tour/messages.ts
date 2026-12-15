// 使い方のツアー「タスクボード」「ストーリーマップ」「チケット」（index.ts）と、そのスポットが指すランドマーク、チュートリアルのツアー用データ（practice.ts）の文言
import { defineMessages } from "../../../plugin-api"

export const TOUR_MESSAGES = defineMessages({
  "Make the project of the task board tours": {
    en: "Make the project of the task board tours",
    ja: "タスクボードのツアーのプロジェクトを作る",
  },
  "Make the practice project": { en: "Make the practice project", ja: "練習用のプロジェクトを作る" },
  "Make the practice ticket": { en: "Make the practice ticket", ja: "練習用のチケットを作る" },
  "Start the practice ticket": { en: "Start the practice ticket", ja: "練習用のチケットに取りかかる" },
  "Practice request": {
    en: "I want to prepare for next week's study session",
    ja: "来週の勉強会の準備をしたい",
  },
  "Practice project": { en: "Practice project", ja: "練習用のプロジェクト" },
  "Practice ticket": { en: "Prepare the study session", ja: "勉強会の準備" },
  "Practice ticket body": {
    en: "A study session is held next week. Decide how to meet, and put the plan together.",
    ja: "来週、勉強会を開く。集まり方を決めて、予定をまとめる。",
  },
  "Tour project": { en: "Tour project", ja: "ツアーのプロジェクト" },
  "Tour story: login": { en: "Build the login screen", ja: "ログイン画面を作る" },
  "Tour story: settings": { en: "Build the settings screen", ja: "設定画面を作る" },
  "Tour ticket: screen": { en: "Draw the screen", ja: "画面の図を描く" },
  "Tour ticket: fields": { en: "Lay out the input fields", ja: "入力の枠を並べる" },
  "Tour ticket: errors": { en: "Write the error messages", ja: "エラーの文を決める" },
  "Tour ticket: settings": { en: "Lay out the settings", ja: "設定の項目を並べる" },
  "Tour ticket: save": { en: "Add the save button", ja: "保存のボタンを置く" },
  "Tour ticket body": { en: "Write here what you ask an AI to do.", ja: "AI に頼むことを、ここに書きます。" },
  "Projects screen": { en: "Projects screen", ja: "プロジェクトの画面" },
  "Board switch": { en: "Board switch", ja: "ボードの切り替え" },
  "Task board": { en: "Task board", ja: "タスクボード" },
  "Show a project": { en: "Show a project", ja: "プロジェクトを出すチェック" },
  "Project grip": { en: "Project grip", ja: "プロジェクトのつまみ" },
  "Make a project button": { en: "Make a project button", ja: "プロジェクトを作るボタン" },
  "Import a project button": { en: "Import a project button", ja: "プロジェクトのインポートのボタン" },
  "Project settings button": { en: "Project settings button", ja: "プロジェクト設定のボタン" },
  "Add ticket button": { en: "Add ticket button", ja: "チケットを足すボタン" },
  "Lane title": { en: "Lane title", ja: "レーンのタイトル" },
  "Sort button of a lane": { en: "Sort button of a lane", ja: "レーンの並べ替えのボタン" },
  "Maximize button of a lane": { en: "Maximize button of a lane", ja: "レーンの最大化のボタン" },
  "Ticket card": { en: "Ticket card", ja: "チケットカード" },
  "Taskboard tour: projects": {
    en: "The work you ask AIs to do is kept as **tickets**, by **project**.\n\nThis is a project made for the tour.",
    ja: "AI に頼む作業は**チケット**にして、**プロジェクト**ごとに並べます。\n\nこれは、ツアーのために作ったプロジェクトです。",
  },
  "Taskboard tour: list": {
    en: "The **project list**.\n\nPress the heading to open and close it.",
    ja: "**プロジェクトの一覧**です。\n\n見出しを押すと、開いたり閉じたりします。",
  },
  "Taskboard tour: check": {
    en: "Check a project to show its task board on the right.\n\nYou can show more than one.",
    ja: "チェックを付けると、そのプロジェクトのタスクボードが右に出ます。\n\nいくつも並べて出せます。",
  },
  "Taskboard tour: grip": {
    en: "Drag the grip to change the order of the projects.",
    ja: "つまみをドラッグすると、プロジェクトの並びを変えられます。",
  },
  "Taskboard tour: create": {
    en: 'Add a new **project** here.\n\nOr tell an AI "make a project", and it makes one for you.',
    ja: "新しい**プロジェクト**は、ここから追加します。\n\nAI に「プロジェクト作って」と言っても、作ってくれます。",
  },
  "Taskboard tour: import": {
    en: "Import a project from a file someone exported.",
    ja: "書き出したプロジェクトのファイルを、ここからインポートできます。",
  },
  "Taskboard tour: settings": {
    en: "**Project settings**.\n\nChange the:\n\n- lanes\n- tags\n- look of the cards",
    ja: "**プロジェクト設定**です。\n\n次の物を変えられます。\n\n- レーン\n- タグ\n- カードの見せ方",
  },
  "Taskboard tour: settings general": {
    en: "**General**.\n\nChange the project's name, the prefix of its ticket numbers, and other settings of its tickets.\n\nYou can also export the project to a file.",
    ja: "**全般**です。\n\nプロジェクト名や、チケット番号のプレフィクスなど、プロジェクトの中のチケットの設定を変えられます。\n\nプロジェクト単位で、情報をエクスポートすることもできます。",
  },
  "Taskboard tour: settings glossary": {
    en: "**Project glossary**.\n\nWhile working on tickets, the AI finds terms that should mean the same thing across the project, and proposes definitions by mail.\n\nSee them on the glossary page.\n\n(How often and how well it proposes depends on how capable the model is.)",
    ja: "**プロジェクト用語集**です。\n\nチケットの作業の中で、プロジェクト内で意味を統一した方がよさそうな用語の定義を、AI が郵便で提案してきます。\n\n用語集の画面で確認できます。\n\n（提案の頻度や精度は、モデルの賢さによります）",
  },
  "Taskboard tour: settings tags": {
    en: "**Ticket tags**.\n\nDefine the tags that sort your tickets.\n\nWrite in the **tag prompt** which tickets a tag is for, and the AI takes it into account when it makes a ticket.\n\n(How well depends on how capable the model is.)",
    ja: "**チケットタグ**です。\n\nチケットの分類に使うタグを定義できます。\n\n**タグプロンプト**に「どんなチケットに付けるタグか」を書いておくと、AI がチケットを作るときに考慮して付けてくれます。\n\n（モデルの賢さによります）",
  },
  "Taskboard tour: settings lanes": {
    en: "**Lanes**.\n\nAdd as many lanes as you like. Two roles are worth setting:\n\n- **Working lane**: a ticket moves here by itself when you assign it\n- **Done lane**: when the work is finished, the AI asks you by mail whether to close the ticket. Say OK, and it moves here\n\nA project can have one of each.",
    ja: "**レーン**です。\n\nレーンは自由に追加できます。次の 2 つの役割を持たせておくのがお勧めです。\n\n- **作業中レーン**: チケットに担当を付けると、チケットがこのレーンに自動で移ります\n- **完了レーン**: 作業が終わると、AI が完了の確認を郵便で送ってきます。OK すると、チケットがこのレーンに移ります\n\n作業中レーンと完了レーンにできるのは、プロジェクトに 1 つずつです。",
  },
  "Taskboard tour: add ticket": {
    en: "Ask an AI to make a **ticket**.\n\nThe button appears once an AI has joined.",
    ja: "AI に頼んで、**チケット**を作ってもらいます。\n\nAI が参加すると出るボタンです。",
  },
  "Taskboard tour: switch": {
    en: "Switch what the task board shows:\n\n- **Project board**: tickets by stage\n- **Story map**: groups of tickets",
    ja: "見せる物を切り替えます。\n\n- **プロジェクトボード**: 作業の段階ごとのチケット\n- **ストーリーマップ**: チケットのまとまり",
  },
  "Taskboard tour: lane": {
    en: "A **lane** is a stage of the work.\n\nIts name and number of tickets are shown here.",
    ja: "**レーン**は、作業の段階ごとの列です。\n\nここに名前とチケットの枚数が出ます。",
  },
  "Taskboard tour: lane tools": {
    en: "The left button **sorts** the cards.\n\nThe right one **maximizes** the lane.",
    ja: "左のボタンで、カードを**並べ替え**ます。\n\n右のボタンで、レーンを**最大化**します。",
  },
  "Taskboard tour: card": {
    en: "A **ticket** is shown as a card.\n\nPress it to open the ticket.",
    ja: "**チケット**は、カードで並びます。\n\n押すとチケットが開きます。",
  },
  "Tour story: sign up": { en: "Build the sign-up screen", ja: "登録画面を作る" },
  "Tour ticket: sign up form": { en: "Lay out the sign-up form", ja: "登録の項目を並べる" },
  "Tour ticket: sign up mail": { en: "Write the welcome mail", ja: "お礼のメールの文を決める" },
  "Story map tour": { en: "Story map", ja: "ストーリーマップ" },
  "Story map button": { en: "Story map button", ja: "ストーリーマップのボタン" },
  "Story card": { en: "Story card", ja: "ストーリーカード" },
  "Arrow between stories": { en: "Arrow between stories", ja: "ストーリーの矢印" },
  "Progress of a story": { en: "Progress of a story", ja: "ストーリーの進捗" },
  "Finish button of a story": { en: "Finish button of a story", ja: "ストーリーを終了させるボタン" },
  "Add story button": { en: "Add story button", ja: "ストーリーを足すボタン" },
  "Zoom of the story map": { en: "Zoom of the story map", ja: "ストーリーマップの拡大・縮小" },
  "Story map tour: switch": {
    en: "Switch to the **story map** here.\n\nA **story** is a group of tickets.",
    ja: "ここで**ストーリーマップ**に切り替えます。\n\n**ストーリー**は、チケットのまとまりです。",
  },
  "Story map tour: card": {
    en: "Each **story** is a card.\n\n- **Click**: see it on the right\n- **Double-click**: open a board with only its tickets\n- **Drag**: move it",
    ja: "**ストーリー**は、カードで並びます。\n\n- **クリック**: 右に中身を出す\n- **ダブルクリック**: そのストーリーのチケットだけのボードを開く\n- **ドラッグ**: 好きな所へ動かす",
  },
  "Story map tour: arrow": {
    en: "**Arrows** show the order of the work.\n\nSelect a card, then drag from the dot on its right edge to the next card.",
    ja: "**矢印**で、進める順をつなぎます。\n\nカードを選び、右の縁の点から次のカードまでドラッグします。",
  },
  "Story map tour: progress": {
    en: "The **progress** of the story.\n\nThe chart shows how many tickets are in each lane.",
    ja: "ストーリーの**進捗**です。\n\nレーンごとのチケットの枚数を、円グラフで見せます。",
  },
  "Story map tour: finish": {
    en: "When all its tickets are done, you can **finish** the story here.",
    ja: "チケットが全部済むと、ここでストーリーを**終了**できます。",
  },
  "Story map tour: add": {
    en: "Add a new **story** here.\n\nA card appears in an empty place. Write its name on the right.",
    ja: "新しい**ストーリー**は、ここから足します。\n\n空いた所にカードが出るので、右で名前を書きます。",
  },
  "Story map tour: zoom": {
    en: "**Zoom** the map in and out.\n\nThe button at the right end fits all the cards.",
    ja: "ストーリーマップを**拡大・縮小**します。\n\n右端のボタンは、全部のカードが収まる大きさにします。",
  },
  "Ticket tour": { en: "Ticket", ja: "チケット" },
  "Ticket screen of the tour": { en: "Ticket screen of the tour", ja: "ツアーのチケットの画面" },
  "Edit button of a ticket's name": { en: "Edit button of a ticket's name", ja: "チケットの名前を直すボタン" },
  "Assignees of a ticket": { en: "Assignees of a ticket", ja: "チケットの担当" },
  "Priority and volume of a ticket": { en: "Priority and volume of a ticket", ja: "チケットの優先度と規模" },
  "Tags of a ticket": { en: "Tags of a ticket", ja: "チケットのタグ" },
  "Story of a ticket": { en: "Story of a ticket", ja: "チケットのストーリー" },
  "Body of a ticket": { en: "Body of a ticket", ja: "チケットの本文" },
  "History of a ticket": { en: "History of a ticket", ja: "チケットの履歴" },
  "General tab of the project settings": {
    en: "General tab of the project settings",
    ja: "プロジェクト設定の「全般」",
  },
  "Rows other plugins add to the project settings": {
    en: "Rows other plugins add to the project settings",
    ja: "プロジェクト設定の、ほかのプラグインの行",
  },
  "Ticket tags tab of the project settings": {
    en: "Ticket tags tab of the project settings",
    ja: "プロジェクト設定の「チケットタグ」",
  },
  "Lanes tab of the project settings": { en: "Lanes tab of the project settings", ja: "プロジェクト設定の「レーン」" },
  "Lock button of a ticket": { en: "Lock button of a ticket", ja: "チケットのロックのボタン" },
  "Ticket tour: whole": {
    en: "The **ticket screen**.\n\nSee and edit one ticket here.",
    ja: "**チケットの画面**です。\n\nチケット 1 枚を、ここで見て直します。",
  },
  "Ticket tour: name": { en: "Edit the **name** with the pencil.", ja: "**名前**は、鉛筆で直します。" },
  "Ticket tour: assignees": {
    en: "The **assignees**: the AIs that take this ticket.\n\nPick the ticket with the **bird tool**, choose an AI, and press **Assign**.",
    ja: "**担当**は、このチケットを受け持つ AI です。\n\n**鳥ツール**でチケットを押し、AI を選んで［担当にする］を押します。",
  },
  "Ticket tour: steps": {
    en: "Set the **priority** and the **volume** with the sliders.\n\nThe volume is the size of the work.",
    ja: "**優先度**と**規模**は、つまみで決めます。\n\n規模は、作業の大きさです。",
  },
  "Ticket tour: tags": {
    en: "The **tags** of the ticket.\n\nAttach one with the **+** button.",
    ja: "チケットの**タグ**です。\n\n［＋］で付けます。",
  },
  "Ticket tour: story": {
    en: "Choose the **story** this ticket is in.",
    ja: "このチケットを入れる**ストーリー**を選びます。",
  },
  "Ticket tour: body": {
    en: "Write what you ask an AI to do in the **body**.",
    ja: "AI に頼むことは、**本文**に書きます。",
  },
  "Ticket tour: history": {
    en: "The **history** of the ticket, such as moves between lanes and what the AI reported.",
    ja: "チケットの**履歴**です。\n\nレーンの移動や、AI の報告が並びます。",
  },
  "Ticket tour: lock": {
    en: "**Lock** the ticket to keep it from being edited.\n\nWhen the ticket is done, a button to **delete** it appears on the left.",
    ja: "**ロック**すると、チケットを直せなくなります。\n\nチケットが完了すると、左に**削除**のボタンが出ます。",
  },
})
