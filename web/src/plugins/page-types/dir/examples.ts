// ディレクトリ構成図の作例: プロジェクトの構成
import type { ExampleDef } from "../../base"
import { kit } from "./kit"

// プロジェクトの構成
export const PROJECT_EXAMPLE: ExampleDef = {
  id: kit.name("project"),
  title: kit.message("Project layout"),
  whenToUse: kit.message("To show how the folders and files of a project are laid out, with what each is for"),
  aiDescription: "The folders and files of a project, nested, each with a one-line description of what it is for.",
  content: t => {
    const m = (key: string) => t(kit.message(key as never))
    return {
      paper: "@matomezu/base:a4",
      orientation: "portrait",
      root: {
        id: "root",
        kind: "folder",
        name: "my-app",
        children: [
          {
            id: "src",
            kind: "folder",
            name: "src",
            description: m("The source code"),
            children: [
              { id: "main", kind: "file", name: "main.ts", description: m("Starts the app") },
              { id: "api", kind: "file", name: "api.ts", description: m("Talks to the server") },
            ],
          },
          {
            id: "docs",
            kind: "folder",
            name: "docs",
            description: m("Documents"),
            children: [{ id: "manual", kind: "file", name: "manual.md", description: m("How to use it") }],
          },
          { id: "readme", kind: "file", name: "README.md", description: m("How to start") },
        ],
      },
    }
  },
}
