// シーケンス図の作例: ログイン（分岐と、自分への呼び出し）、注文（くり返しと条件）、経費の申請（人の絵）、画像のアップロード（サービスアイコンと番号）、
// AI への仕事の頼み（くり返しの中の条件）、別のサービスでのログイン（番号）
import type { ExampleDef } from "../../base"
import { kit } from "./kit"
import { ICON_CLOUD, ICON_DATABASE, ICON_PERSON, ICON_SCREEN, ICON_SERVER } from "./lifeline-icon"
import type { Picture } from "./picture"
import { NUMBERS } from "./settings"
import type { Arrow, ArrowKind, Lifeline, Step } from "./steps"

type Text = (key: string) => string
const textOf =
  (t: (key: never) => string): Text =>
  key =>
    t(kit.message(key as never) as never)

const arrow =
  (kind: ArrowKind) =>
  (id: string, from: string, to: string, caption: string): Arrow => ({ kind, id, from, to, caption })
const call = arrow("call")
const reply = arrow("reply")

const art = (picture: string): Picture => ({ shape: `@matomezu/art:shape-${picture}` })
const aws = (icon: string): Picture => ({ serviceIcon: `@matomezu/aws-icons:${icon}` })

export const LOGIN_EXAMPLE: ExampleDef = {
  id: kit.name("login"),
  title: kit.message("Logging in"),
  whenToUse: kit.message("To show what is asked and answered, in order, where the result decides what comes next"),
  aiDescription:
    "Who asks whom for what when a user logs in: the person, the screen, the server and the database are lifelines from left to right, in the order the request travels, so the calls run right and the replies left. The server's own check is a call to itself. What differs by the result is an alt with one section for each condition. Every call that waits for an answer has its reply, so the bars show who is at work.",
  content: t => {
    const m = textOf(t)
    const lifelines: Lifeline[] = [
      { id: "user", caption: m("User"), icon: ICON_PERSON.id },
      { id: "screen", caption: m("Login screen"), icon: ICON_SCREEN.id },
      { id: "server", caption: m("Server"), icon: ICON_SERVER.id },
      { id: "db", caption: m("Database"), icon: ICON_DATABASE.id },
    ]
    const steps: Step[] = [
      call("enter", "user", "screen", m("Enter the name and password")),
      call("login", "screen", "server", m("Ask to log in")),
      call("find", "server", "db", m("Look up the user")),
      reply("found", "db", "server", m("User record")),
      call("check", "server", "server", m("Check the password")),
      {
        kind: "alt",
        id: "result",
        sections: [
          {
            id: "ok",
            caption: m("The password matches"),
            steps: [
              reply("token", "server", "screen", m("Session key")),
              reply("home", "screen", "user", m("Show the home screen")),
            ],
          },
          {
            id: "ng",
            caption: m("It does not match"),
            steps: [
              reply("error", "server", "screen", m("Error")),
              reply("retry", "screen", "user", m("Ask to enter it again")),
            ],
          },
        ],
      },
    ]
    return { paper: "@matomezu/base:a4", orientation: "portrait", settings: {}, lifelines, steps }
  },
}

export const ORDER_EXAMPLE: ExampleDef = {
  id: kit.name("order"),
  title: kit.message("Taking an order"),
  whenToUse: kit.message("To show work that repeats, or that happens only on a condition"),
  aiDescription:
    "An order from the shop to the payment company: what is done for each item is a loop whose caption says how often, and what is done only sometimes is an opt whose caption is the condition. A remark across two lifelines tells what the arrows do not. The outside company is the last lifeline, in another color.",
  content: t => {
    const m = textOf(t)
    const lifelines: Lifeline[] = [
      { id: "customer", caption: m("Customer"), icon: ICON_PERSON.id },
      { id: "shop", caption: m("Shop"), icon: ICON_SERVER.id },
      { id: "stock", caption: m("Stock"), icon: ICON_DATABASE.id },
      { id: "payment", caption: m("Payment company"), icon: ICON_CLOUD.id, color: "muted" },
    ]
    const steps: Step[] = [
      call("order", "customer", "shop", m("Place the order")),
      {
        kind: "loop",
        id: "each",
        caption: m("For each item"),
        steps: [
          call("reserve", "shop", "stock", m("Set it aside")),
          reply("reserved", "stock", "shop", m("Number left")),
        ],
      },
      {
        kind: "opt",
        id: "member",
        caption: m("The customer has a coupon"),
        steps: [call("discount", "shop", "shop", m("Take off the discount"))],
      },
      call("pay", "shop", "payment", m("Ask for the payment")),
      reply("paid", "payment", "shop", m("Payment number")),
      { kind: "remark", id: "note", from: "shop", to: "stock", caption: m("Items are shipped after the payment") },
      reply("thanks", "shop", "customer", m("Order number")),
    ]
    return { paper: "@matomezu/base:a4", orientation: "portrait", settings: {}, lifelines, steps }
  },
}

export const EXPENSE_EXAMPLE: ExampleDef = {
  id: kit.name("expense-claim"),
  title: kit.message("Claiming expenses"),
  whenToUse: kit.message("To show who hands work to whom, and whose answer they wait for"),
  aiDescription:
    "Work between people, not programs: who hands the claim to whom and whose answer they wait for (for the steps of one procedure and where they branch, use a flowchart). Each person is a lifeline drawn as a picture with the name under it, told apart by color. The papers that pass between them are in the captions of the arrows, not lifelines. What the manager decides is an alt with one section for each answer.",
  content: t => {
    const m = textOf(t)
    const lifelines: Lifeline[] = [
      { id: "employee", caption: m("Employee"), picture: art("person"), color: "primary" },
      { id: "manager", caption: m("Manager"), picture: art("person"), color: "secondary" },
      { id: "accounting", caption: m("Accounting"), picture: art("person"), color: "muted" },
    ]
    const steps: Step[] = [
      call("claim", "employee", "manager", m("Send the claim with the receipts")),
      call("check", "manager", "manager", m("Check the amount and the purpose")),
      {
        kind: "alt",
        id: "decision",
        sections: [
          {
            id: "approved",
            caption: m("Approve it"),
            steps: [
              reply("notice", "manager", "employee", m("Notice of approval")),
              call("ask", "manager", "accounting", m("Ask to pay the claim")),
              call("pay", "accounting", "employee", m("Pay the money back")),
            ],
          },
          {
            id: "returned",
            caption: m("Something must be fixed"),
            steps: [reply("return", "manager", "employee", m("Send it back with the reason"))],
          },
        ],
      },
    ]
    return { paper: "@matomezu/base:a4", orientation: "portrait", settings: {}, lifelines, steps }
  },
}

export const UPLOAD_EXAMPLE: ExampleDef = {
  id: kit.name("image-upload"),
  title: kit.message("Uploading an image"),
  whenToUse: kit.message("To show how data passes between cloud services"),
  aiDescription:
    "A straight run through cloud services, each lifeline drawn as its service icon with the name under it. The arrows are numbered (a page setting), so that a text can point at one by its number. The image does not pass through the function: the function only makes a URL that expires, the user sends the image straight to the storage, and the storage tells the function that it arrived.",
  content: t => {
    const m = textOf(t)
    const lifelines: Lifeline[] = [
      { id: "user", caption: m("User"), picture: art("person"), color: "primary" },
      { id: "api", caption: "API Gateway", picture: aws("api-gateway") },
      { id: "function", caption: "Lambda", picture: aws("lambda") },
      { id: "storage", caption: "S3", picture: aws("s3") },
      { id: "table", caption: "DynamoDB", picture: aws("dynamodb") },
    ]
    const steps: Step[] = [
      call("ask", "user", "api", m("Ask where to send it")),
      call("run", "api", "function", m("Run the function")),
      call("sign", "function", "function", m("Make a URL that expires")),
      reply("signed", "function", "api", "URL"),
      reply("place", "api", "user", "URL"),
      call("send", "user", "storage", m("Send the image to the URL")),
      reply("received", "storage", "user", m("Received")),
      call("arrived", "storage", "function", m("Tell that it arrived")),
      call("write", "function", "table", m("Write the image's details")),
      reply("written", "table", "function", m("Written")),
    ]
    return {
      paper: "@matomezu/base:a4",
      orientation: "portrait",
      settings: { [NUMBERS.id]: true },
      lifelines,
      steps,
    }
  },
}

export const ASK_AI_EXAMPLE: ExampleDef = {
  id: kit.name("ask-ai"),
  title: kit.message("Asking an AI for work"),
  whenToUse: kit.message(
    "To show an exchange that goes on until it is done, with something done only sometimes on the way",
  ),
  aiDescription:
    "A person and an AI go back and forth until the person says OK: the exchange that repeats is a loop whose caption says when it ends, and what the AI does only sometimes on the way is an opt inside the loop. What follows the OK is after the loop, not in it. The lifelines are pictures with the name under them.",
  content: t => {
    const m = textOf(t)
    const lifelines: Lifeline[] = [
      { id: "person", caption: m("Requester"), picture: art("person"), color: "primary" },
      { id: "ai", caption: "AI", picture: art("robot"), color: "secondary" },
      { id: "documents", caption: m("Documents"), picture: art("document") },
    ]
    const steps: Step[] = [
      call("ask", "person", "ai", m("Ask for a draft of the report")),
      call("read", "ai", "documents", m("Read the documents")),
      reply("contents", "documents", "ai", m("Contents")),
      reply("draft", "ai", "person", m("Draft")),
      {
        kind: "loop",
        id: "until-ok",
        caption: m("Until the requester says OK"),
        steps: [
          call("fix", "person", "ai", m("Tell what to fix")),
          {
            kind: "opt",
            id: "more",
            caption: m("More documents are needed"),
            steps: [
              call("read-more", "ai", "documents", m("Read other documents")),
              reply("more-contents", "documents", "ai", m("Contents")),
            ],
          },
          reply("fixed", "ai", "person", m("Fixed draft")),
        ],
      },
      call("ok", "person", "ai", m("Say OK")),
      reply("report", "ai", "person", m("Finished report")),
    ]
    return { paper: "@matomezu/base:a4", orientation: "portrait", settings: {}, lifelines, steps }
  },
}

export const EXTERNAL_LOGIN_EXAMPLE: ExampleDef = {
  id: kit.name("external-login"),
  title: kit.message("Logging in with another service"),
  whenToUse: kit.message("To show how a user logs in with an account of another company"),
  aiDescription:
    "Logging in to an app with an account of another service: the user logs in on that service's own screen, so the app never sees the password; the app gets a code that works once, and its server exchanges it for a token. The arrows are numbered (a page setting), so that a text can point at one by its number. The outside service is the last lifeline, in another color.",
  content: t => {
    const m = textOf(t)
    const lifelines: Lifeline[] = [
      { id: "user", caption: m("User"), icon: ICON_PERSON.id },
      { id: "app", caption: m("App screen"), icon: ICON_SCREEN.id },
      { id: "server", caption: m("App server"), icon: ICON_SERVER.id },
      { id: "service", caption: m("Login service"), icon: ICON_CLOUD.id, color: "muted" },
    ]
    const steps: Step[] = [
      call("choose", "user", "app", m("Choose how to log in")),
      call("open", "app", "service", m("Open the login screen")),
      call("allow", "user", "service", m("Log in and allow it")),
      reply("code", "service", "app", m("One-time code")),
      call("hand", "app", "server", m("Hand over the code")),
      call("exchange", "server", "service", m("Exchange the code for a token")),
      reply("token", "service", "server", m("User's token")),
      call("check", "server", "server", m("Check the token")),
      reply("session", "server", "app", m("Session key")),
      reply("home", "app", "user", m("Show the home screen")),
    ]
    return {
      paper: "@matomezu/base:a4",
      orientation: "portrait",
      settings: { [NUMBERS.id]: true },
      lifelines,
      steps,
    }
  },
}
