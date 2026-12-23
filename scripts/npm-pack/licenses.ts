// 配る物ごとに、ビルドに入った依存の名前・版と著作権表示を原文のまま集める。
import { execFileSync } from "node:child_process"
import { copyFileSync, readdirSync, readFileSync, writeFileSync } from "node:fs"
import { dirname, join, resolve } from "node:path"
import { FONTS } from "../fonts"
import { LICENSE_FILES, type Target } from "./manifest"

const root = resolve(import.meta.dir, "../..")
const read = (path: string) => readFileSync(resolve(root, path), "utf8")

// モジュールの根に無い物は、使っている Go パッケージの中も調べる。
function documents(dir: string) {
  return readdirSync(dir)
    .filter(name => /^(licen[cs]e|copying|notice|copyright)([._-]|$)/i.test(name))
    .sort()
}

function section(name: string, dir: string, extra: string[] = []) {
  const files = documents(dir).filter(f => !["LICENSE-LOGO", "LICENSE-SQLITE_VEC"].includes(f))
  if (!files.some(f => /^(licen[cs]e|copying)(\.|$)/i.test(f))) throw new Error(`Missing license for ${name}`)
  const texts = [...files, ...extra].map(file => {
    const body = read(join(dir, file))
    if (!body.trim()) throw new Error(`Empty ${file} for ${name}`)
    return `${file}\n\n${body}`
  })
  return [name, texts.join("\n")] as const
}

type Metafile = { outputs: Record<string, { inputs: Record<string, { bytesInOutput: number }> }> }

// Bun が出力に残したファイルだけ。入れ子になった node_modules では一番内側の版を使う。
export function bundledPackages(paths: string[]) {
  const dirs = new Set<string>()
  for (const path of paths) {
    const meta: Metafile = JSON.parse(read(path))
    for (const out of Object.values(meta.outputs)) {
      for (const [file, input] of Object.entries(out.inputs)) {
        const match = /^(.*\bnode_modules\/(?:@[^/]+\/)?[^/]+)\//.exec(file.replaceAll("\\", "/"))
        if (input.bytesInOutput && match?.[1]) dirs.add(match[1])
      }
    }
  }
  return dirs
}

function npmSection(dir: string) {
  const { name, version, license } = JSON.parse(read(join(dir, "package.json")))
  if (!name || !version || typeof license !== "string") throw new Error(`Check license in ${dir}`)
  const patch = name === "zod" ? " (modified by matomezu to enumerate own keys with Object.keys)" : ""
  return section(`${name} ${version} — ${license}${patch}`, resolve(root, dir))
}

function goSections(t: Target) {
  const go = (...args: string[]) =>
    execFileSync("go", args, {
      cwd: root,
      encoding: "utf8",
      env: { ...process.env, CGO_ENABLED: "0", GOOS: t.goos, GOARCH: t.goarch },
    }).trim()
  const format =
    "{{if .Module}}{{if not .Module.Main}}{{.Module.Path}} {{.Module.Version}}\t{{.Module.Dir}}\t{{.Dir}}{{end}}{{end}}"
  const lines = go("list", "-deps", "-tags", "embed", "-f", format, "./cmd/matomezu")
  const modules = new Map<string, { dir: string; extra: Set<string> }>()
  for (const line of lines.split("\n").filter(Boolean)) {
    const [name, dir, pkg] = line.split("\t")
    if (!name || !dir || !pkg) throw new Error(`Unknown Go dependency: ${line}`)
    const mod = modules.get(name) ?? { dir, extra: new Set<string>() }
    if (pkg !== dir) for (const file of documents(pkg)) mod.extra.add(join(pkg.slice(dir.length + 1), file))
    if (name.startsWith("github.com/dlclark/regexp2/")) {
      mod.extra.add("MATOMEZU.md")
    }
    modules.set(name, mod)
  }
  // Homebrew の Go は GOROOT が libexec で、LICENSE はその 1 つ上に在る
  const goroot = go("env", "GOROOT")
  const goLicenseDir = documents(goroot).length ? goroot : dirname(goroot)
  return [
    section(`${go("env", "GOVERSION")} — BSD-3-Clause`, goLicenseDir),
    ...Array.from(modules, ([name, m]) => section(name, m.dir, [...m.extra].sort())),
  ]
}

export function writeLicenses(out: string, packages?: Set<string>, target?: Target) {
  for (const file of LICENSE_FILES) copyFileSync(join(root, file), join(out, file))
  if (!packages) return
  const deps = new Set(packages)
  // 画面と別に写す物、データの表の生成元は Bun の記録に出ない。
  const entries = target
    ? [
        ...goSections(target),
        section("github/gemoji — MIT", join(root, "third_party/gemoji"), ["MATOMEZU.md"]),
        section("Noto Emoji (excluding region flags) — Apache-2.0", join(root, "third_party/noto-emoji"), [
          "MATOMEZU.md",
        ]),
        section("AWS icons — CC-BY-ND-2.0", join(root, "third_party/aws-icons"), ["MATOMEZU.md"]),
        section("Region flags", join(root, "third_party/noto-emoji/flags")),
      ]
    : []
  // SDK も字幅・絵文字の表を含む。Unicode の表示は regexp2 の表と CLDR 由来のデータに共通。
  for (const font of FONTS) deps.add(`node_modules/@fontsource/${font}`)
  deps.add("node_modules/emojibase-data")
  entries.push(["Unicode data — Unicode-3.0", read("third_party/regexp2/internal/unicodegen/UNICODE-LICENSE.txt")])
  entries.push(...Array.from(deps, npmSection))
  entries.sort(([a], [b]) => a.localeCompare(b, "en"))
  const list = entries.map(([name]) => name).join("\n")
  const texts = entries.map(([name, body]) => `====== ${name} ======\n\n${body}`).join("\n")
  writeFileSync(
    join(out, "THIRD-PARTY.txt"),
    `Third-party components\nUpstream notices below may also describe optional or build-only dependencies.\n\n${list}\n\n${texts}`,
  )
}
