// ファイルを落とす枠の受け方（見た目は枠ごとに描く）: ファイルをドラッグしている間 over を立て、落とした物を take に渡す
import { type DragEvent, useState } from "react"
import { draggingFiles } from "../utils/dragging-files"

interface DropZone {
  over: boolean // ファイルが枠の上に在る
  on: { onDragOver(e: DragEvent): void; onDragLeave(): void; onDrop(e: DragEvent): void }
}

// take は落とした時に呼ぶ（dataTransfer の中身は、あとからは読めない）
export function useDropZone(take: (dropped: DataTransfer) => void): DropZone {
  const [over, setOver] = useState(false)
  return {
    over,
    on: {
      onDragOver: e => {
        if (!draggingFiles(e)) return
        e.preventDefault()
        e.stopPropagation() // 受けるので上へ伝えない（伝えると、WindowRoot が受けない物として止める）
        e.dataTransfer.dropEffect = "copy"
        setOver(true)
      },
      onDragLeave: () => setOver(false),
      onDrop: e => {
        e.preventDefault()
        e.stopPropagation()
        setOver(false)
        take(e.dataTransfer)
      },
    },
  }
}
