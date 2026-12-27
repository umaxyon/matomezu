import type { DragEvent } from "react"

// 落とす物がファイルか（ドラッグの間に、受けるかを決める）
export const draggingFiles = (e: DragEvent): boolean => e.dataTransfer.types.includes("Files")
