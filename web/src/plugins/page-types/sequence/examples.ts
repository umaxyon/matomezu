// シーケンス図の作例: ログイン（分岐と、自分への呼び出し）と、注文（くり返しと条件）
import type { ExampleDef } from "../../base"
import { kit } from "./kit"
import { ICON_CLOUD, ICON_DATABASE, ICON_PERSON, ICON_SCREEN, ICON_SERVER } from "./lifeline-icon"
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
