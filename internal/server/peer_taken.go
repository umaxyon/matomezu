package server

// ペアリングしたホストから取った、まだ置き場に入れていないアセットと運搬ファイル（takenFiles）。書き込みが断られたら置き場には何も残らず、
// 断りが全部済んで書く直前に、performHeld が、書き込みの指す物だけを置き場に入れる（keep）。動いている間に置き場から消す事はしない

import (
	"bytes"
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"slices"
	"sync"

	"github.com/umaxyon/matomezu/internal/engine"
	"github.com/umaxyon/matomezu/internal/storage"
)

// takenFiles は、書き込み 1 つのために取った物。中身は、dir が在ればその下の一時ファイルに、無ければメモリに持つ
type takenFiles struct {
	dir    string
	order  []string // 取った順のアセットの id
	assets map[string]storage.Asset
	carry  *storage.CarryFile
}

// newTakenFiles は、中身を一時ファイルに持つ takenFiles と、それを消す関数（落ちて残った物は、次の起動で一時ファイルごと消える）
func (h *Hub) newTakenFiles() (*takenFiles, func(), error) {
	root, err := h.tempRoot()
	if err != nil {
		return nil, nil, err
	}
	dir, err := os.MkdirTemp(root, "taken-")
	if err != nil {
		return nil, nil, err
	}
	drop := func() {
		if err := os.RemoveAll(dir); err != nil {
			fmt.Fprintln(os.Stderr, "hosts: could not remove the temp files of a payload:", err)
		}
	}
	return &takenFiles{dir: dir}, drop, nil
}

func (t *takenFiles) hasAsset(id string) bool {
	if t == nil {
		return false
	}
	_, ok := t.assets[id]
	return ok
}

func (t *takenFiles) addAsset(a storage.Asset) error {
	if t.dir != "" {
		if err := os.WriteFile(filepath.Join(t.dir, a.ID), a.Bytes, 0o600); err != nil {
			return err
		}
		a.Bytes = nil
	}
	if t.assets == nil {
		t.assets = map[string]storage.Asset{}
	}
	t.assets[a.ID] = a
	t.order = append(t.order, a.ID)
	return nil
}

func (t *takenFiles) setCarryFile(f storage.CarryFile) error {
	if t.dir != "" {
		if err := os.WriteFile(t.carryPath(), f.Bytes, 0o600); err != nil {
			return err
		}
		f.Bytes = nil
	}
	t.carry = &f
	return nil
}

func (t *takenFiles) carryPath() string { return filepath.Join(t.dir, "carry-file") }

func (t *takenFiles) carryBytes() ([]byte, error) {
	if t.dir == "" {
		return t.carry.Bytes, nil
	}
	return os.ReadFile(t.carryPath())
}

// takenUse は、取った物 t のうち、書き込み plan が置く物か、その書き込みが返した matomezu ペイロード payloads が指す物を答える関数（運搬ファイルの id も答える）。
// 指す物を答えきれなければ、起動のときの掃除（dropUnusedAssets）と同じく、どれも指されるとする（h.mu を持って呼ぶ）
func (h *Hub) takenUse(t *takenFiles, plan *writePlan, payloads []engine.Payload) func(id string) bool {
	if t == nil {
		return nil
	}
	p := pointing{records: map[string]map[string]json.RawMessage{}}
	for _, r := range plan.batch.Pages {
		if !r.Removed {
			p.pages = append(p.pages, r.Body)
		}
	}
	for _, r := range plan.batch.Records {
		if r.Removed {
			continue
		}
		if p.records[r.Subject] == nil {
			p.records[r.Subject] = map[string]json.RawMessage{}
		}
		p.records[r.Subject][r.ID] = r.Body
	}
	for _, lists := range [][]storage.PageBody{plan.batch.Annotations, plan.batch.BookAnnotations} {
		for _, l := range lists {
			p.notes = append(p.notes, l.Body)
		}
	}
	for _, l := range plan.batch.RecordAnnotations {
		p.notes = append(p.notes, l.Body)
	}
	var settings json.RawMessage
	if plan.batch.Settings != nil {
		settings = plan.batch.Settings.Body
	}
	used, err := h.assetsInUse(p, settings)
	if err != nil {
		fmt.Fprintln(os.Stderr, "hosts: could not tell which of the taken files are used, so all are kept:", err)
	}
	return func(id string) bool {
		return err != nil || !used.Sure || slices.Contains(used.IDs, id) || slices.Contains(used.CarryFiles, id) ||
			slices.ContainsFunc(payloads, func(m engine.Payload) bool {
				// 同じホストの中の 1 通は、引数で名指すだけで Assets に書かないことがある（受けた先が指さなければ、次の起動まで残る）
				return slices.Contains(m.Assets, id) || m.CarryFile == id || bytes.Contains(m.Args, []byte(id))
			})
	}
}

// keep は、取った物のうち used が指すと答えた物を置き場に入れる（1 つずつ読む。運搬ファイルは、中の物が指すアセットと一緒に、それがそろってから）
func (t *takenFiles) keep(s storage.Storage, used func(id string) bool) error {
	if t == nil {
		return nil
	}
	carries := t.carry != nil && used(t.carry.ID)
	for _, id := range t.order {
		if !used(id) && !(carries && slices.Contains(t.carry.Assets, id)) {
			continue
		}
		a := t.assets[id]
		if t.dir != "" {
			b, err := os.ReadFile(filepath.Join(t.dir, id))
			if err != nil {
				return err
			}
			a.Bytes = b
		}
		if err := s.PutAsset(a); err != nil {
			return err
		}
	}
	if !carries {
		return nil
	}
	f := *t.carry
	b, err := t.carryBytes()
	if err != nil {
		return err
	}
	f.Bytes = b
	return s.PutCarryFile(f)
}

// takenSource は、取った物も、このホストに在ると答える引く口
type takenSource struct {
	hubSource
	taken *takenFiles
}

func (s takenSource) HasAsset(id string) bool {
	return s.taken.hasAsset(id) || s.hubSource.HasAsset(id)
}

func (s takenSource) HasCarryFile(id string) bool {
	return s.takes(id) || s.hubSource.HasCarryFile(id)
}

func (s takenSource) CarryFile(id string) string {
	if !s.takes(id) {
		return s.hubSource.CarryFile(id)
	}
	b, err := s.taken.carryBytes()
	if err != nil {
		return ""
	}
	return string(b)
}

func (s takenSource) takes(carryFile string) bool {
	return s.taken.carry != nil && s.taken.carry.ID == carryFile
}

// takingFrom は、ホスト host からの、アセットか運搬ファイルを添えた封筒を 1 通ずつにする鍵を取り、外す関数を返す
// （並べて送られても、一時ファイルが封筒の数だけ増えない。送るホストも 1 通ずつ運ぶので、普段は待たない）
func (q *hostQueues) takingFrom(host string) func() {
	q.mu.Lock()
	if q.taking == nil {
		q.taking = map[string]*sync.Mutex{}
	}
	m := q.taking[host]
	if m == nil {
		m = &sync.Mutex{}
		q.taking[host] = m
	}
	q.mu.Unlock()
	m.Lock()
	return m.Unlock
}
