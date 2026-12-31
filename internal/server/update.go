package server

// 新しい版の確かめ: 常駐は、立ったときと 1 日ごとに（利用者の設定が許せば）、利用者が頼めばいつでも、matomezu の新しい版があるかを確かめ、
// 結果（UpdateStatus）を持って、全部の窓に知らせる（update-status）。聞く口は SetUpdateCheck で渡す（開発の版は渡さない）。
// 利用者は、画面から版を上げられる（RunUpdate）。流す口は SetUpdateRun で渡し（入れた道具を見分けられないときは渡さない）、できれば常駐は新しい版に立て直される

import (
	"context"
	"fmt"
	"os"
	"slices"
	"time"

	"github.com/umaxyon/matomezu/internal/aiwire"
	"github.com/umaxyon/matomezu/internal/storage"
)

// 新しい版の確かめの様子
const (
	UpdateUnchecked = "unchecked" // まだ確かめていない
	UpdateCurrent   = "current"   // 確かめた。今の版が一番新しい
	UpdateNewer     = "newer"     // 確かめた。新しい版がある（Latest）
	UpdateDev       = "dev"       // 開発の版なので確かめない
)

// 画面から版を上げる様子（空は、流す口が無いので画面から上げられない）
const (
	UpdateRunReady   = "ready"   // 上げられる
	UpdateRunRunning = "running" // 上げている
	UpdateRunFailed  = "failed"  // 上げられなかったか、上げる途中でできなかった事がある（もう一度上げられる）
)

// UpdateStatus は、新しい版の確かめの結果。CheckedAt は最後に聞けた時刻（無ければ空）、Run は画面から版を上げる様子
type UpdateStatus struct {
	State     string `json:"state"`
	Version   string `json:"version"`
	Latest    string `json:"latest,omitempty"`
	CheckedAt string `json:"checkedAt,omitempty"`
	Run       string `json:"run,omitempty"`
	// HooksStopped は、更新した matomezu のフックを、利用者が承認し直すまで止めている AI のプログラム（AIProgram の ID）
	HooksStopped []string `json:"hooksStopped,omitempty"`
}

// LatestFunc は、一番新しい版を聞き、今の版より新しいかを答える
type LatestFunc func(ctx context.Context) (latest string, newer bool, err error)

// SetUpdateCheck は、今の版 version と、新しい版を聞く口 latest を渡す。latest が nil なら（開発の版）確かめない
func (h *Hub) SetUpdateCheck(version string, latest LatestFunc) {
	h.updateMu.Lock()
	defer h.updateMu.Unlock()
	h.latest = latest
	h.update = UpdateStatus{State: UpdateUnchecked, Version: version, Run: h.update.Run, HooksStopped: h.update.HooksStopped}
	if latest == nil {
		h.update.State = UpdateDev
	}
}

// UpdateStatus は、今の新しい版の確かめの結果
func (h *Hub) UpdateStatus() UpdateStatus {
	h.updateMu.Lock()
	defer h.updateMu.Unlock()
	return h.update
}

// CheckUpdate は、利用者が頼んだ確かめ: 新しい版を聞き、結果を覚えて知らせる。聞けなければ誤りを返し、前の結果のまま（知らせない）
func (h *Hub) CheckUpdate(ctx context.Context) (UpdateStatus, error) {
	return h.checkUpdate(ctx)
}

// CheckUpdateIfOn は、常駐が自分で行う確かめ: 利用者の設定が許せば聞く。聞けなければ前の結果のまま
func (h *Hub) CheckUpdateIfOn(ctx context.Context) {
	settings, _ := h.Data()
	if on, err := h.engine.UpdateCheck(settings); err != nil || !on {
		return
	}
	h.checkUpdate(ctx)
}

func (h *Hub) checkUpdate(ctx context.Context) (UpdateStatus, error) {
	h.updateMu.Lock()
	latest := h.latest
	h.updateMu.Unlock()
	if latest == nil {
		return h.UpdateStatus(), nil
	}
	v, newer, err := latest(ctx)
	if err != nil {
		return h.UpdateStatus(), err
	}
	h.updateMu.Lock()
	h.update.State, h.update.Latest = UpdateCurrent, v
	if newer {
		h.update.State = UpdateNewer
	}
	h.update.CheckedAt = storage.Stamp(time.Now())
	s := h.update
	h.updateMu.Unlock()
	h.tellUpdateStatus()
	return s, nil
}

// UpdateRun は、版を上げる口。Run は上げ終わるまで待ち、上げられなければ誤りを返す。Log は最後に上げたときの出力
type UpdateRun struct {
	Run func() error
	Log func() (string, error)
}

// SetUpdateRun は、版を上げる口を渡す
func (h *Hub) SetUpdateRun(run UpdateRun) {
	h.updateMu.Lock()
	defer h.updateMu.Unlock()
	h.updateRun = &run
	h.update.Run = UpdateRunReady
}

// RunUpdate は、利用者が画面で押した更新: 新しい版があるか、前に上げたときにできなかった事があれば、裏で版を上げ始め、様子を全部の窓に知らせる。口が無い・上げる物が無い・もう上げているときは偽。
// 上がれば、終わる前にこの常駐が止められて新しい版で立つ。終わってもまだこの常駐が動いていて、確かめ直しても新しい版があるなら、上げられなかったと見る
func (h *Hub) RunUpdate() bool {
	h.updateMu.Lock()
	run := h.updateRun
	if run == nil || h.update.Run == UpdateRunRunning || h.update.State != UpdateNewer && h.update.Run != UpdateRunFailed {
		h.updateMu.Unlock()
		return false
	}
	h.update.Run = UpdateRunRunning
	h.updateMu.Unlock()
	h.tellUpdateStatus()
	go func() {
		err := run.Run()
		if err != nil {
			fmt.Fprintln(os.Stderr, "update:", err)
		} else {
			_, err = h.checkUpdate(context.Background())
		}
		h.updateMu.Lock()
		h.update.Run = UpdateRunReady
		if err != nil || h.update.State == UpdateNewer {
			h.update.Run = UpdateRunFailed
		}
		h.updateMu.Unlock()
		h.tellUpdateStatus()
	}()
	return true
}

// NoteUpdateEnded は、この常駐の外で終わった matomezu update の結果を覚えて、全部の窓に知らせる（版を上げた常駐は途中で止められるので、新しい版で立った常駐が受ける）。
// 口が無いときと、この常駐が上げている間（終わりは RunUpdate が見る）は何もしない
func (h *Hub) NoteUpdateEnded(failed bool) {
	run := UpdateRunReady
	if failed {
		run = UpdateRunFailed
	}
	h.updateMu.Lock()
	if h.updateRun == nil || h.update.Run == UpdateRunRunning || h.update.Run == run {
		h.updateMu.Unlock()
		return
	}
	h.update.Run = run
	h.updateMu.Unlock()
	h.tellUpdateStatus()
}

// NoteHooks は、AI のプログラムが更新した matomezu のフックを止めているか（s）を覚えて、変わっていれば全部の窓に知らせる。
// 止まったと知らせるのは matomezu のコマンド、動いたと知らせるのはそれとフック自身（AI のプログラムの画面で承認したとき）
func (h *Hub) NoteHooks(s aiwire.HooksState) {
	h.updateMu.Lock()
	if _, was := h.stoppedHooks[s.HooksOf]; was == s.Stopped {
		h.updateMu.Unlock()
		return
	}
	if s.Stopped {
		if h.stoppedHooks == nil {
			h.stoppedHooks = map[aiwire.HooksOf]struct{}{}
		}
		h.stoppedHooks[s.HooksOf] = struct{}{}
	} else {
		delete(h.stoppedHooks, s.HooksOf)
	}
	var programs []string
	for of := range h.stoppedHooks {
		programs = append(programs, of.Program)
	}
	slices.Sort(programs)
	h.update.HooksStopped = slices.Compact(programs)
	h.updateMu.Unlock()
	h.tellUpdateStatus()
}

// UpdateLog は、最後に版を上げたときの出力（口が無ければ空）
func (h *Hub) UpdateLog() (string, error) {
	h.updateMu.Lock()
	run := h.updateRun
	h.updateMu.Unlock()
	if run == nil {
		return "", nil
	}
	return run.Log()
}

// tellUpdateStatus は、今の更新の様子を全部の窓に知らせる（h.mu も h.updateMu も持たずに呼ぶ）。様子は h.mu を取ってから読む（重なった知らせで、古い様子があとから届かない）
func (h *Hub) tellUpdateStatus() {
	h.mu.Lock()
	defer h.mu.Unlock()
	h.broadcast("update-status", h.UpdateStatus())
}
