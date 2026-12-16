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
  "Panel of a story": { en: "Panel of a story", ja: "ストーリーの情報パネル" },
  "Number of a story": { en: "Number of a story", ja: "ストーリーの番号" },
  "Story prompt button": { en: "Story prompt button", ja: "ストーリープロンプトのボタン" },
  "Show board button of a story": { en: "Show board button of a story", ja: "ストーリーのボード表示のボタン" },
  "Progress of a story": { en: "Progress of a story", ja: "ストーリーの進捗" },
  "Finish button of a story": { en: "Finish button of a story", ja: "ストーリーを終了させるボタン" },
  "Add story button": { en: "Add story button", ja: "ストーリーを足すボタン" },
  "Zoom of the story map": { en: "Zoom of the story map", ja: "ストーリーマップの拡大・縮小" },
  "Story map tour: switch": {
    en: "The **story map**.\n\nGroup tickets into **stories** to manage them.",
    ja: "**ストーリーマップ**です。\n\nチケットを**ストーリー**という単位にまとめて、管理できます。",
  },
  "Story map tour: add": {
    en: 'Make a new **story** here.\n\nClicking it places a "New story" card. Name it in the panel on the right.',
    ja: "新しい**ストーリー**は、ここから作ります。\n\nクリックすると「新しいストーリー」のカードが置かれるので、右のパネルで名前を付けます。",
  },
  "Story map tour: card": {
    en: "Drag the **story cards** to arrange them as you like.\n\n**Arrows** can show how stories relate to each other.",
    ja: "**ストーリーカード**は、ドラッグして好きな配置に並べられます。\n\n**矢印**で、ストーリー同士の関係を表すこともできます。",
  },
  "Story map tour: side": {
    en: "Click a story card to open its **details panel** on the right.",
    ja: "ストーリーカードをクリックすると、右にストーリーの**情報パネル**が開きます。",
  },
  "Story map tour: number": {
    en: "Each story gets a 2-digit **number** automatically.\n\nSet the prefix letter in the project settings.",
    ja: "ストーリーには、2 桁の**連番**が自動で振られます。\n\nプレフィクスの文字は、プロジェクトの設定で指定します。",
  },
  "Story map tour: prompt": {
    en: "The **story prompt**.\n\nWrite what tickets belong to this story, and when an AI makes a ticket, it considers whether to put it in this story.",
    ja: "**ストーリープロンプト**です。\n\nどんなチケットがこのストーリーに属するのかを書いておくと、AI がチケットを作るときに、このストーリーに入れるかを考えます。",
  },
  "Story map tour: progress": {
    en: "The **progress** chart of the tickets in the story.\n\nIts legend is the lanes of the project board.",
    ja: "ストーリーに入っているチケットの**進捗**のグラフです。\n\n凡例は、プロジェクトボードのレーンです。",
  },
  "Story map tour: finish": {
    en: "The button that **finishes** the story.\n\nIt appears here once all its tickets are in the done lane.",
    ja: "ストーリーを**終了**させるボタンです。\n\n入っているチケットが全部、完了レーンに移ると、ここに出て押せます。",
  },
  "Story map tour: board": {
    en: "**Show board** opens a project board with only the tickets of this story.\n\nDouble-clicking the story card opens it too.",
    ja: "**ボード表示**を押すと、このストーリーのチケットだけのプロジェクトボードを見られます。\n\nストーリーカードのダブルクリックでも見られます。",
  },
  "Story map tour: zoom": {
    en: "**Zoom** the story map in and out.\n\nThe button at the right end fits all the cards on the screen.",
    ja: "ストーリーマップを**拡大・縮小**します。\n\n右端のボタンは、全部のカードが画面に収まる大きさにします。",
  },
  "Ticket tour": { en: "Ticket", ja: "チケット" },
  "Ticket screen of the tour": { en: "Ticket screen of the tour", ja: "ツアーのチケットの画面" },
  "Number of a ticket": { en: "Number of a ticket", ja: "チケットの番号" },
  "Work book of a ticket": { en: "Work book of a ticket", ja: "チケットの作業ブック" },
  "Ticket number picture": { en: "Picture of how to read a ticket number", ja: "チケット番号の読み方の絵" },
  "Ticket number picture: prefix": { en: "Prefix", ja: "プレフィクス" },
  "Ticket number picture: number": { en: "Ticket number", ja: "チケット番号" },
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
    en: "The **ticket screen**.\n\nA ticket has a **title** and a **body**. Write them by hand, or have an AI make the ticket.\n\nTelling an AI what you want done is the easy way, and the one we suggest.",
    ja: "**チケットの画面**です。\n\nチケットには**タイトル**と**本文**があります。手で書くことも、AI に言って作らせることもできます。\n\nAI にやりたいことを言って作らせるのが楽なので、お勧めです。",
  },
  "Ticket tour: number": {
    en: "A new ticket gets a 4-digit **ticket number** automatically.\n\nSet the prefix in the project settings.",
    ja: "チケットを作ると、4 桁の**チケット番号**が自動で振られます。\n\nプレフィクスは、プロジェクトの設定で指定してください。",
  },
  "Ticket tour: assignees": {
    en: 'A new ticket has no **assignee**. Give it to an AI to get the work going, in either way:\n\n- Tell an AI "assign the ticket … to an AI"\n- In the control center, click the ticket with the **bird tool** and assign it',
    ja: "チケットを作った時点では、**担当**はいません。AI に割り振って、作業を進めましょう。\n\n担当を付けるには、次のどちらかをします。\n\n- AI に「〇〇のチケットを AI に振って」と言う\n- コントロールセンターで**鳥ツール**を使い、チケットをクリックして割り振る",
  },
  "Ticket tour: steps": {
    en: "The **priority** and the **volume**.\n\nThey have no special meaning. Set them as you like, to keep tickets easy to manage.",
    ja: "**優先度**と**規模**です。\n\n特別な意味はありません。管理しやすいように、自由に設定してください。",
  },
  "Ticket tour: tags": {
    en: "The **tags**.\n\nDefine the ones you like in the project settings, and attach or remove them here.",
    ja: "**タグ**です。\n\nプロジェクトの設定画面で好きな物を作り、ここで付け外しします。",
  },
  "Ticket tour: story": {
    en: 'Choose the **story** this ticket belongs to.\n\nStories have no special meaning either: they let you sort tickets freely.\n\nSee the "Story map" tour for more.',
    ja: "このチケットが属する**ストーリー**を選びます。\n\nストーリーにも特別な意味はありません。チケットを自由に分類して整理するための機能です。\n\n詳しくは、「ストーリーマップ」のツアーを見てください。",
  },
  "Ticket tour: body": {
    en: "The **body**: what to do in this ticket, in Markdown.\n\nYou can write it by hand, but a good model drafts it when it makes the ticket.\n\nThe assigned AI starts working with this as its instructions.",
    ja: "**本文**です。このチケットですることを、マークダウンで書きます。\n\n手で書いてもかまいません。優秀なモデルなら、チケットを作った時点で AI がおおまかに書いてくれます。\n\n担当になった AI は、この内容を指示として作業を始めます。",
  },
  "Ticket tour: history": {
    en: "The **history** of the ticket.\n\nOnce it starts, the AI reads the body and asks you about what is unclear or needs a decision.\n\nIts questions and your answers gather here until the ticket is done.",
    ja: "チケットの**履歴**です。\n\n作業を始めた AI は、本文を読んで、分からないことや決めてほしいことを質問してきます。\n\nAI の質問とあなたの回答は、チケットが完了するまで、ここに溜まっていきます。",
  },
  "Ticket tour: work book": {
    en: "The **work book**. You can press it once the assigned AI starts working and writes a page.\n\nThe AI writes pages here, such as diagrams and Markdown, to ask or check things with you.\n\nIt stays as a record after the ticket is done.",
    ja: "**作業ブック**です。担当の AI が作業を始めてページを書くと、押せるようになります。\n\n作業中、AI は質問や確認のために、図やマークダウンのページをここに書いて知らせます。\n\nチケットが完了しても、作業の記録として残ります。",
  },
  "Ticket tour: lock": {
    en: "**Lock** the ticket to keep it from being edited.\n\nWhen the ticket is done, a button to **delete** it appears on the left.",
    ja: "**ロック**すると、チケットを直せなくなります。\n\nチケットが完了すると、左に**削除**のボタンが出ます。",
  },
})
