// 言語パックの表を重ねる前に、鍵ごとのファイルと重なった鍵を集める
import { readdirSync } from "node:fs"
import { join } from "node:path"

const NOT_TABLES = new Set(["index.ts", "kit.ts", "messages.ts", "plugin.ts", "texts.ts", "ui.ts"])

export async function languageKeys(dir: string) {
  const seen = new Map<string, string>()
  const twice: string[] = []
  for (const file of readdirSync(dir).filter(f => f.endsWith(".ts") && !NOT_TABLES.has(f))) {
    const mod = (await import(join(dir, file))) as Record<string, Record<string, string>>
    for (const table of Object.values(mod))
      for (const key of Object.keys(table)) {
        const before = seen.get(key)
        if (before !== undefined) twice.push(`${key}: ${before} ${file}`)
        seen.set(key, file)
      }
  }
  return { seen, twice }
}
