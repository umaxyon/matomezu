// AWS のアイコンのファイル: 許諾（CC BY-ND 2.0）の条件のとおり、出典の表に書いた元のバイト列のまま置く
import { expect, test } from "bun:test"
import { createHash } from "node:crypto"
import { readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { AWS_ICONS } from "../../../web/src/plugins/aws-icons/icons"
import { SERVICE_ICON } from "../../../web/src/plugins/base"

const ROOT = join(import.meta.dir, "../../..")
const FILES = join(ROOT, "web/src/plugins/aws-icons/files")

test("配るファイルは、出典の表の SHA-256 と合う", () => {
  const table = readFileSync(join(ROOT, "third_party/aws-icons/MATOMEZU.md"), "utf8")
  const listed = [...table.matchAll(/^\| `([^`]+)` \| `[^`]+` \| `([0-9a-f]{64})` \|$/gm)].map(m => `${m[1]} ${m[2]}`)
  const placed = readdirSync(FILES).map(
    f =>
      `${f} ${createHash("sha256")
        .update(readFileSync(join(FILES, f)))
        .digest("hex")}`,
  )
  expect(placed.sort()).toEqual(listed.sort())
})

test("値が名指す絵は、どれも配るファイルに在り、使わないファイルは無い", () => {
  const named = AWS_ICONS.flatMap(v => {
    const data = SERVICE_ICON.value.parse(v.data)
    return data.darkFile ? [data.file, data.darkFile] : [data.file]
  })
  expect(named.sort()).toEqual(readdirSync(FILES).sort())
})

test("枠線を合わせられるのは囲み用の6種類で、AWS Cloud は紙の明暗で色が違う", () => {
  const icons = AWS_ICONS.map(v => SERVICE_ICON.value.parse(v.data))
  expect(
    icons
      .filter(i => i.background || i.darkBackground)
      .map(i => [i.name, i.background, i.darkBackground ?? i.background]),
  ).toEqual([
    ["AWS Cloud", "#242f3e", "#ffffff"],
    ["VPC", "#8c4fff", "#8c4fff"],
    ["Public Subnet", "#7aa116", "#7aa116"],
    ["Private Subnet", "#00a4a6", "#00a4a6"],
    ["Region", "#00a4a6", "#00a4a6"],
    ["AWS Account", "#e7157b", "#e7157b"],
  ])
})
