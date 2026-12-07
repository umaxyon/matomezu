// 画面の入口 web/index.html の favicon は、base の matomezu の印の絵を指す。絵を動かしたら黙って切れるので見張る
import { expect, test } from "bun:test"
import { existsSync, readFileSync } from "node:fs"
import { join, resolve } from "node:path"
import mark from "../../../web/src/plugins/base/mail/matomezu-mark.svg" with { type: "file" }

const WEB = resolve(import.meta.dir, "../../../web")

test("web/index.html の favicon は matomezu の印の絵を指し、指す手元のファイルはどれも在る", () => {
  const html = readFileSync(join(WEB, "index.html"), "utf8")
  const paths = [...html.matchAll(/\s(?:href|src)="(\.\/[^"]+)"/g)].map(m => m[1] as string)
  const icon = html.match(/<link rel="icon"[^>]*\shref="(\.\/[^"]+)"/)?.[1]
  expect(icon && resolve(WEB, icon)).toBe(resolve(mark))
  expect(paths.filter(p => !existsSync(join(WEB, p)))).toEqual([])
})
