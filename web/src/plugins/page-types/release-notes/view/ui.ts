// リリースノートのビュー: 日付ごとの行を縦に並べる（ReleaseNotesView.tsx）。印刷はしない
import type { PresentationViewDef } from "../../../../plugin-api/ui"
import { ReleaseNotesView } from "./ReleaseNotesView"

export const RELEASE_NOTES_VIEW = { view: ReleaseNotesView } as const satisfies PresentationViewDef
