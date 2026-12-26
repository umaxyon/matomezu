// クラスの箱とテーブルの箱の中身: クラスの属性・クラスの操作・テーブルの列の項目と、行に出す文字（フル表示と簡略表示）。
// 行はどれも id を持ち（線の接点パートが指す）、箱の中身のフィールド（クラスは attrs と ops、テーブルは columns）に上から順に並ぶ
import { z } from "zod"

// 可視性（UML の記号 + - # ~）
export const ACCESSES = ["public", "private", "protected", "package"] as const
export type Access = (typeof ACCESSES)[number]
export const ACCESS_MARK: Record<Access, string> = { public: "+", private: "-", protected: "#", package: "~" }

// 簡略表示かフル表示か（箱の項目に無ければ、ページの設定に従う）
export const DISPLAYS = ["brief", "full"] as const
export type Display = (typeof DISPLAYS)[number]

const name = (what: string) => z.string().describe(what)

export const AttrPropsSchema = z.strictObject({
  name: name("The attribute's name."),
  type: z.string().default("").describe("The attribute's type, such as String. Empty for none."),
  access: z.enum(ACCESSES).default("private"),
  static: z.boolean().default(false).describe("Drawn underlined."),
})
export type AttrProps = z.infer<typeof AttrPropsSchema>

export const OpPropsSchema = z.strictObject({
  name: name("The operation's name."),
  params: z
    .string()
    .default("")
    .describe(
      'The parameters in one text, such as "email: String, n: int". The brief display shows only the names (the text before each ":").',
    ),
  type: z.string().default("").describe("The return type. Empty for none."),
  access: z.enum(ACCESSES).default("public"),
  static: z.boolean().default(false).describe("Drawn underlined."),
  abstract: z.boolean().default(false).describe("Drawn in italics."),
})
export type OpProps = z.infer<typeof OpPropsSchema>

// テーブルの列のキー
export const KEYS = ["none", "pk", "fk", "pkfk"] as const
export type Key = (typeof KEYS)[number]
export const KEY_MARK: Record<Key, string> = { none: "", pk: "PK", fk: "FK", pkfk: "PK FK" }

export const ColumnPropsSchema = z.strictObject({
  name: name("The column's name."),
  type: z.string().default("").describe("The column's type, such as varchar(255)."),
  key: z.enum(KEYS).default("none").describe("Primary key, foreign key, or both."),
  nullable: z.boolean().default(true).describe("Whether NULL is allowed; false is drawn as NOT NULL."),
})
export type ColumnProps = z.infer<typeof ColumnPropsSchema>

export const ATTR_ITEM = "class-er.attr" as const
export const OP_ITEM = "class-er.op" as const
export const COLUMN_ITEM = "class-er.column" as const
export const AttrRowSchema = z.strictObject({
  id: z.string().min(1),
  item: z.literal(ATTR_ITEM),
  props: AttrPropsSchema,
})
export const OpRowSchema = z.strictObject({ id: z.string().min(1), item: z.literal(OP_ITEM), props: OpPropsSchema })
export const ColumnRowSchema = z.strictObject({
  id: z.string().min(1),
  item: z.literal(COLUMN_ITEM),
  props: ColumnPropsSchema,
})
export type AttrRow = z.infer<typeof AttrRowSchema>
export type OpRow = z.infer<typeof OpRowSchema>
export type ColumnRow = z.infer<typeof ColumnRowSchema>

// 引数の文字の、引数ごとの切れ目（括弧 () [] {} <> の中の "," では切らない）
export function splitParams(params: string): string[] {
  const out: string[] = []
  let depth = 0
  let from = 0
  for (let i = 0; i < params.length; i++) {
    const c = params[i]
    if (c === "(" || c === "[" || c === "{" || c === "<") depth++
    else if ((c === ")" || c === "]" || c === "}" || c === ">") && depth > 0) depth--
    else if (c === "," && depth === 0) {
      out.push(params.slice(from, i))
      from = i + 1
    }
  }
  out.push(params.slice(from))
  return out.map(p => p.trim()).filter(p => p !== "")
}

// 引数の名前だけを "," でつないだ文字（":" の前。":" が無ければ引数の文字のまま）
export const paramNames = (params: string): string =>
  splitParams(params)
    .map(p => {
      const colon = p.indexOf(":")
      return (colon < 0 ? p : p.slice(0, colon)).trim()
    })
    .join(", ")

const typed = (text: string, type: string) => (type.trim() === "" ? text : `${text}: ${type.trim()}`)

// 属性の行の文字（フル: "- id: int"、簡略: "id"）
export const attrText = (a: AttrProps, display: Display): string =>
  display === "brief" ? a.name : typed(`${ACCESS_MARK[a.access]} ${a.name}`, a.type)

// 操作の行の文字（フル: "+ findByEmail(email: String): User"、簡略: "findByEmail(email)"）
export const opText = (o: OpProps, display: Display): string =>
  display === "brief"
    ? `${o.name}(${paramNames(o.params)})`
    : typed(`${ACCESS_MARK[o.access]} ${o.name}(${splitParams(o.params).join(", ")})`, o.type)

// 列の行の、キーの印・名前・型と NULL の 3 つの文字（簡略ではキーの印と名前だけ）
export function columnTexts(c: ColumnProps, display: Display): { key: string; name: string; type: string } {
  const type = display === "brief" ? "" : [c.type.trim(), c.nullable ? "" : "NOT NULL"].filter(Boolean).join(" ")
  return { key: KEY_MARK[c.key], name: c.name, type }
}

// ステレオタイプを見出しに出す文字（«abstract»。書いた «» や << >> は外して付け直す）
export function stereotypeText(stereotype: string): string {
  const bare = stereotype
    .trim()
    .replace(/^(«|<<)\s*/, "")
    .replace(/\s*(»|>>)$/, "")
  return bare === "" ? "" : `«${bare}»`
}
