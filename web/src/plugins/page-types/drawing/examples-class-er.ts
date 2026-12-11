// 図面の作例: クラスの関係（クラス図）と、テーブルとキーのつながり（ER 図）。
// 箱の中の名前（クラス名・属性・テーブル名・列）はコードの名前なので、どの言語でも英語のまま
import type { ExampleDef } from "../../base"
import { kit } from "./kit"

type Access = "public" | "private"
// 属性の行 1 つ
const attr = (id: string, name: string, type: string) => ({
  id,
  item: "class-er.attr",
  props: { name, type, access: "private" as Access },
})
// 操作の行 1 つ
const op = (id: string, name: string, type: string, params = "") => ({
  id,
  item: "class-er.op",
  props: { name, params, type, access: "public" as Access },
})
// クラスの箱 1 つ（w は行の字が収まる幅）
const klass = (
  id: string,
  x: number,
  y: number,
  w: number,
  name: string,
  rows: { attrs?: readonly object[]; ops?: readonly object[]; stereotype?: string },
) => ({
  id,
  item: "@matomezu/class-er:shape-class",
  x,
  y,
  w,
  h: 46,
  props: { name, ...(rows.stereotype === undefined ? {} : { stereotype: rows.stereotype }) },
  attrs: rows.attrs ?? [],
  ops: rows.ops ?? [],
})
const line = (id: string, from: string, to: string, props: object) => ({
  id,
  item: "@matomezu/line:connector-line",
  from,
  to,
  props,
})

// クラスの関係: 顧客が注文し、注文は注文明細を持ち（コンポジション）、明細は商品を指す。
// 注文は支払い方法（インターフェース）で払い、クレジットカードと銀行振込がそれを実装する
export const CLASS_EXAMPLE: ExampleDef = {
  id: kit.name("class-relations"),
  title: kit.message("How classes relate"),
  whenToUse: kit.message("To show the classes of a program, what each holds and does, and how they relate"),
  aiDescription:
    "A class diagram in full display: class boxes with attributes and operations, joined by an association with an open arrow and multiplicities in its caption, a composition (a filled diamond on the whole's end), and an interface (stereotype interface) that two classes implement (dashed lines with a hollow triangle on the interface's end). Names in the boxes are code names, kept in English.",
  content: t => ({
    paper: "@matomezu/base:a4",
    orientation: "landscape",
    items: [
      klass("customer", 60, 60, 257, "Customer", {
        attrs: [
          attr("customer-id", "id", "int"),
          attr("customer-name", "name", "String"),
          attr("customer-email", "email", "String"),
        ],
        ops: [op("customer-place", "placeOrder", "Order", "lines: List<OrderLine>")],
      }),
      klass("order", 420, 60, 120, "Order", {
        attrs: [
          attr("order-id", "id", "int"),
          attr("order-at", "orderedAt", "Date"),
          attr("order-status", "status", "String"),
        ],
        ops: [op("order-total", "total", "int"), op("order-cancel", "cancel", "")],
      }),
      klass("line", 800, 60, 120, "OrderLine", {
        attrs: [attr("line-quantity", "quantity", "int"), attr("line-price", "price", "int")],
        ops: [op("line-subtotal", "subtotal", "int")],
      }),
      klass("payment", 394, 320, 172, "PaymentMethod", {
        stereotype: "interface",
        ops: [op("payment-pay", "pay", "boolean", "amount: int")],
      }),
      klass("product", 800, 280, 120, "Product", {
        attrs: [
          attr("product-id", "id", "int"),
          attr("product-name", "name", "String"),
          attr("product-price", "price", "int"),
        ],
      }),
      klass("card", 230, 520, 172, "CreditCard", {
        attrs: [attr("card-number", "cardNumber", "String")],
        ops: [op("card-pay", "pay", "boolean", "amount: int")],
      }),
      klass("bank", 540, 520, 172, "BankTransfer", {
        attrs: [attr("bank-account", "accountNumber", "String")],
        ops: [op("bank-pay", "pay", "boolean", "amount: int")],
      }),
      line("places", "customer", "order", { endHead: "open", caption: t(kit.message("1  places  *")) }),
      line("has", "order", "line", { startHead: "diamond", caption: t(kit.message("1  has  1..*")) }),
      line("refers", "line", "product", { endHead: "open" }),
      line("pays", "order", "payment", { endHead: "open", caption: t(kit.message("pays with")) }),
      line("card-is", "card", "payment", { dash: "dashed", endHead: "hollow" }),
      line("bank-is", "bank", "payment", { dash: "dashed", endHead: "hollow" }),
    ],
  }),
}

type Key = "none" | "pk" | "fk" | "pkfk"
// 列の行 1 つ（どの列も NOT NULL）
const column = (id: string, name: string, type: string, key: Key = "none") => ({
  id,
  item: "class-er.column",
  props: { name, type, key, nullable: false },
})
// テーブルの箱 1 つ
const table = (id: string, x: number, y: number, w: number, name: string, columns: readonly object[]) => ({
  id,
  item: "@matomezu/class-er:shape-table",
  x,
  y,
  w,
  h: 37,
  props: { name },
  columns,
})
// 外部キーの列（from の行）から、指す主キーの列（to の行）への線。many は外部キーの側の端
const foreign = (id: string, from: [string, string], to: [string, string], many: "zeroMany" | "oneMany") =>
  line(id, from[0], to[0], { exitPart: from[1], enterPart: to[1], startHead: many, endHead: "one" })

// テーブルとキーのつながり: 横 1 列に並べ、つなぐ列の行の高さをそろえて線をまっすぐにする
// （行は 18 ずつ下がるので、2 行目の列とつなぐテーブルは 18 下げる）
export const ER_EXAMPLE: ExampleDef = {
  id: kit.name("er-keys"),
  title: kit.message("How tables link by keys"),
  whenToUse: kit.message("To show the tables of a database, their columns and keys, and which tables point at which"),
  aiDescription:
    "An ER diagram in full display: table boxes in one row, each with its columns (PK, FK or both, name, type, NOT NULL). Each foreign key column is joined to the primary key column it points at by a line that ends on those rows (exitPart, enterPart), with crow's feet: many on the foreign key's end, one on the primary key's end. The tables are placed so that the joined rows are level and the lines are straight. Names in the boxes are code names, kept in English.",
  content: () => ({
    paper: "@matomezu/base:a4",
    orientation: "landscape",
    items: [
      table("customers", 40, 318, 211, "customers", [
        column("customers-id", "id", "int", "pk"),
        column("customers-name", "name", "varchar(100)"),
        column("customers-email", "email", "varchar(255)"),
      ]),
      table("orders", 315, 300, 243, "orders", [
        column("orders-id", "id", "int", "pk"),
        column("orders-customer", "customer_id", "int", "fk"),
        column("orders-at", "ordered_at", "datetime"),
        column("orders-status", "status", "varchar(20)"),
      ]),
      table("items", 622, 300, 203, "order_items", [
        column("items-order", "order_id", "int", "pkfk"),
        column("items-product", "product_id", "int", "pkfk"),
        column("items-quantity", "quantity", "int"),
        column("items-price", "price", "int"),
      ]),
      table("products", 889, 318, 211, "products", [
        column("products-id", "id", "int", "pk"),
        column("products-name", "name", "varchar(100)"),
        column("products-price", "price", "int"),
      ]),
      foreign("orders-to-customers", ["orders", "orders-customer"], ["customers", "customers-id"], "zeroMany"),
      foreign("items-to-orders", ["items", "items-order"], ["orders", "orders-id"], "oneMany"),
      foreign("items-to-products", ["items", "items-product"], ["products", "products-id"], "zeroMany"),
    ],
  }),
}
