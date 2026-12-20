// 停滞とマージ催促と続行催促の判定（stall.ts）。郵便の種類を読むので、participant の入口と輪にならないよう、機能のフォルダを分ける
export {
  type BranchFacts,
  type StallFacts,
  type WorktreeSide,
  workroomGoOnNudgeFrom,
  workroomMergeNudgeFrom,
  workroomStallFrom,
  worktreeNudgeFrom,
} from "./stall"
