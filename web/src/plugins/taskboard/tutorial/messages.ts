// チュートリアル（index.ts）の文と、絵（TutorialPictures.tsx）の中の文。文言の規則は ui/i18n.ts
import { defineMessages } from "../../../plugin-api"

export const TUTORIAL_MESSAGES = defineMessages({
  "Basic tutorial": { en: "Basic tutorial", ja: "基本のチュートリアル" },
  "Tutorial: ask": { en: "Ask an AI", ja: "AI に頼む" },
  "Tutorial: ask title": { en: "Ask an AI for what you want", ja: "AI にやりたい事を頼む" },
  "Tutorial: ask text": {
    en: "When you ask for something, an AI turns it into a **ticket** (a card of work). There are two ways to ask.\n\nThis is practice: nothing goes to your real AI.",
    ja: "やりたい事を頼むと、AI が**チケット**（作業のカード）にします。頼み方は 2 つあります。\n\n練習なので、本物の AI には届きません。",
  },
  "Tutorial: press add": {
    en: "**Press [＋ Ticket].**\n\nA place to write to the AI opens.",
    ja: "**［＋ チケット］を押します。**\n\nAI への頼みを書く所が開きます。",
  },
  "Tutorial: press send": {
    en: "**Press [Send note].**\n\nThis example request goes to the practice AI.",
    ja: "**［伝言］を押します。**\n\nこの例文の頼みが、練習用の AI に届きます。",
  },
  "Tutorial: asked title": { en: "The ticket is made", ja: "チケットが出来ました" },
  "Tutorial: asked text": {
    en: "The AI reads your request and makes it. Next, choose who works on this ticket.",
    ja: "AI が頼みを読んで作ります。次は、このチケットの担当を決めます。",
  },
  "Tutorial: assign": { en: "Assign it", ja: "担当を付ける" },
  "Tutorial: assign title": { en: "Choose the AI in charge", ja: "担当の AI を決める" },
  "Tutorial: assign text": {
    en: "The AI you **assign** starts the work of the ticket.",
    ja: "**担当**にした AI が、そのチケットの作業を始めます。",
  },
  "Tutorial: press bird tool": {
    en: "**Press the bird tool.**\n\nWith it, you press a thing to tell an AI about it.",
    ja: "**鳥ツールを押します。**\n\n物を押して、AI に伝えるための道具です。",
  },
  "Tutorial: press card": {
    en: "**Press the ticket.**\n\nA place to hand the work opens.",
    ja: "**チケットを押します。**\n\n作業を渡す所が開きます。",
  },
  "Tutorial: press way": {
    en: "**Press either one.**\n\n[Please assign this ticket] leaves it to the administrator's AI. With [Direct orders], you choose the AI.",
    ja: "**どちらかを押します。**\n\n［振ってください］は、管理者の AI に任せます。［個別指示］は、自分で AI を選びます。",
  },
  "Tutorial: press recipient": { en: "**Choose the practice AI.**", ja: "**練習用の AI を選びます。**" },
  "Tutorial: press hand": {
    en: "**Press [Assign].**\n\nThe practice AI takes charge of the ticket.",
    ja: "**［担当にする］を押します。**\n\n練習用の AI が、このチケットの担当になります。",
  },
  "Tutorial: assigned title": { en: "The AI started the work", ja: "AI が作業を始めました" },
  "Tutorial: assigned text": {
    en: "The ticket moved to “Doing”, with the bird of the AI in charge.",
    ja: "チケットが「作業中」へ動き、担当の鳥が付きました。",
  },
  "Tutorial: answer": { en: "Answer a question", ja: "問いに答える" },
  "Tutorial: answer title": { en: "Answer the AI's question", ja: "AI の問いに答える" },
  "Tutorial: answer text": {
    en: "When there is something an AI cannot decide, it asks you by **mail**.",
    ja: "AI は決められない事があると、**郵便**で聞いてきます。",
  },
  "Tutorial: press mailbox": {
    en: "**Press the mailbox.**\n\nA mail has come from the AI.",
    ja: "**郵便箱を押します。**\n\nAI から郵便が届いています。",
  },
  "Tutorial: press question tab": { en: "**Press the [Questions] tab.**", ja: "**「質問」のタブを押します。**" },
  "Tutorial: press mail": { en: "**Press the mail that came.**", ja: "**届いた郵便を押します。**" },
  "Tutorial: press open": { en: "**Open the question.**", ja: "**問いを開きます。**" },
  "Tutorial: press choice": { en: "**Choose the answer you like.**", ja: "**好きな答えを選びます。**" },
  "Tutorial: press next": {
    en: "**Press [Next].**\n\nYou can check your answers.",
    ja: "**［次へ］を押します。**\n\n答えを確かめる所へ進みます。",
  },
  "Tutorial: press submit": {
    en: "**Press [Submit].**\n\nUntil you do, the AI does not see your answer.",
    ja: "**［サブミット］を押します。**\n\n押すまで、答えは AI に届きません。",
  },
  "Tutorial: answered title": { en: "Your answer reached the AI", ja: "答えが AI に届きました" },
  "Tutorial: answered text": {
    en: "The AI goes on with the work, following your answer.",
    ja: "AI は、答えのとおりに作業を続けます。",
  },
  "Tutorial: check": { en: "Check it is done", ja: "完了を確かめる" },
  "Tutorial: check title": { en: "Check that it is done", ja: "完了を確かめる" },
  "Tutorial: check text": {
    en: "When the work is finished, the AI asks whether it may be closed. **You decide** whether to close it.",
    ja: "作業が済むと、AI が閉じてよいかを聞きます。**閉じるかは、あなたが決めます**。",
  },
  "Tutorial: press AI tab": { en: "**Press the [AI] tab.**", ja: "**「AI」のタブを押します。**" },
  "Tutorial: press close": {
    en: "**Read it, and press [Close OK].**\n\nThe ticket is completed.",
    ja: "**中身を見て、［閉じてOK］を押します。**\n\nチケットが完了します。",
  },
  "Tutorial: checked title": { en: "The ticket is done", ja: "チケットが完了しました" },
  "Tutorial: checked text": {
    en: "The ticket is now in the “Done” lane.",
    ja: "チケットは「完了」のレーンにあります。",
  },
  "Tutorial: end title": { en: "You went through it all", ja: "ひと通りできました" },
  "Tutorial: end text": {
    en: "It goes the same way with a real AI. Everything made for practice is removed.",
    ja: "本物の AI でも、流れは同じです。練習で作った物は、すべて消えます。",
  },
  "Tutorial picture: ask": { en: "Two ways to ask an AI", ja: "AI への 2 つの頼み方" },
  "Tutorial picture: typed": {
    en: "I want to prepare for next week's study session. Make it a ticket",
    ja: "来週の勉強会の準備をしたい。チケットにして",
  },
  "Tutorial picture: by program": { en: "Type it in the AI program", ja: "AI のプログラムに打つ" },
  "Tutorial picture: by button": {
    en: "Write it with [＋ Ticket] (you practice this)",
    ja: "［＋ チケット］で書く（これを練習します）",
  },
  "Tutorial picture: send": { en: "Send note", ja: "伝言" },
  "Tutorial picture: assign": {
    en: "Press the ticket with the bird tool, and it goes to the AI in charge",
    ja: "鳥ツールでチケットを押し、担当の AI に渡す",
  },
  "Tutorial picture: choose AI": { en: "Hand it over", ja: "AI に渡す" },
  "Tutorial picture: by admin": { en: "Please assign this ticket", ja: "振ってください" },
  "Tutorial picture: or": { en: "or", ja: "または" },
  "Tutorial picture: practice AI": { en: "Practice AI", ja: "練習用の AI" },
  "Tutorial picture: answer": {
    en: "Open the mail, choose an answer and submit it",
    ja: "郵便を開き、答えを選んでサブミットする",
  },
  "Tutorial picture: mailbox": { en: "Mailbox", ja: "郵便箱" },
  "Tutorial picture: from AI": { en: "From the practice AI", ja: "練習用の AI から" },
  "Tutorial picture: question mail": { en: "How to meet", ja: "集まり方" },
  "Tutorial picture: question": { en: "How to hold it?", ja: "どの形で開きますか？" },
  "Tutorial picture: online": { en: "Online", ja: "オンライン" },
  "Tutorial picture: room": { en: "In a meeting room", ja: "会議室に集まる" },
  "Tutorial picture: check answer": { en: "Check the answer", ja: "答えを確かめる" },
  "Tutorial picture: submit": { en: "Submit", ja: "サブミット" },
  "Tutorial picture: check": {
    en: "Read the mail, and let the AI close the work",
    ja: "郵便を読み、作業を閉じてよいと答える",
  },
  "Tutorial picture: ready mail": { en: "It is ready", ja: "準備ができました" },
  "Tutorial picture: report": {
    en: "I put the plan together the way you answered.",
    ja: "答えてもらった集まり方で、予定をまとめました。",
  },
  "Tutorial picture: close OK": { en: "Close OK", ja: "閉じてOK" },
  "Tutorial picture: end": { en: "Ask, assign, then answer and check", ja: "頼む、担当を決める、答えて確かめる" },
  "Tutorial picture: end ask": { en: "Ask", ja: "頼む" },
  "Tutorial picture: end ask text": {
    en: "Write what you want with [＋ Ticket]",
    ja: "［＋ チケット］で、やりたい事を書く",
  },
  "Tutorial picture: end assign": { en: "Assign", ja: "担当を決める" },
  "Tutorial picture: end assign text": {
    en: "Press the ticket with the bird tool, and hand it to an AI",
    ja: "鳥ツールでチケットを押し、AI に渡す",
  },
  "Tutorial picture: end answer": { en: "Answer and check", ja: "答える・確かめる" },
  "Tutorial picture: end answer text": {
    en: "When a mail comes, open it and answer",
    ja: "郵便が届いたら、開いて答える",
  },
  "Start the tutorial": { en: "Start the tutorial", ja: "チュートリアルを始める" },
})
