package plugin

// 依存先プラグイン: 追加プラグインが matomezu.json の dependencies に、使うほかの追加プラグインの id と版の範囲（npm と同じ書き方）を書く。
// 依存先が足りない物は、利用者が無効にした物と同じ形で組む（有効の設定は残し、依存先が整えば動く）。

import (
	"fmt"
	"slices"

	"github.com/Masterminds/semver/v3"
)

// UnmetKind は、依存先が足りない訳
type UnmetKind string

const (
	UnmetMissing UnmetKind = "missing" // 依存先が足されていない
	UnmetOff     UnmetKind = "off"     // 依存先が無効（利用者が無効にしたか、依存先も依存先が足りない）
	UnmetVersion UnmetKind = "version" // 依存先の版が範囲に合わない
	UnmetCycle   UnmetKind = "cycle"   // 依存が輪になっている（輪の全員）
)

// Unmet は、足りない依存先 1 つ
type Unmet struct {
	Kind       UnmetKind `json:"kind"`
	Dependency string    `json:"dependency,omitempty"` // 依存先の id（輪のときは空）
	Range      string    `json:"range,omitempty"`      // 書いた版の範囲（版が合わないときだけ）
	Version    string    `json:"version,omitempty"`    // 依存先の版（版が合わないときだけ）
	Causes     []Cause   `json:"causes,omitempty"`     // 依存先が動かない元（依存先も依存先が足りないときだけ）
}

// Cause は、依存先が動かない元 1 つ: 入っている Plugin の足りない依存先。依存先をたどった先の、それより先に元が無い物（だから Causes は空）
type Cause struct {
	Plugin string `json:"plugin"`
	Unmet
}

// checkDependencies は、matomezu.json の dependencies の形を確かめる: 依存先の id が示すのに使える形で自分でなく、版の範囲が読める
func checkDependencies(m Manifest) error {
	for id, r := range m.Dependencies {
		if !plausibleID(id) {
			return fmt.Errorf("dependencies: %q is not a plugin id", id)
		}
		if id == m.ID {
			return fmt.Errorf("dependencies: the plugin depends on itself")
		}
		if _, err := semver.NewConstraint(r); err != nil {
			return fmt.Errorf("dependencies: %q: %q is not a version range (such as ^1.2.0): %w", id, r, err)
		}
	}
	return nil
}

// BuiltinDependency は、ビルトインプラグインを依存先に書いた error（ビルトインプラグインは常駐と一緒に入るので書けない）。builtin はビルトインプラグインか
func BuiltinDependency(m Manifest, builtin func(id string) bool) error {
	for _, id := range sortedKeys(m.Dependencies) {
		if builtin(id) {
			return fmt.Errorf("plugin %s: dependencies: %q is a built-in plugin, which cannot be a dependency", m.ID, id)
		}
	}
	return nil
}

// Unsatisfied は、追加プラグイン manifests のうち依存先が足りない物と、それぞれの足りない依存先（依存先の id の順。輪は 1 つだけ）。
// off は利用者が無効にした物で、それ自身は答えない（理由はオンの物だけに要る）が、それを使う物は UnmetOff になる。足りない物を使う物も推移的に UnmetOff
func Unsatisfied(manifests []Manifest, off func(id string) bool) map[string][]Unmet {
	byID := map[string]Manifest{}
	for _, m := range manifests {
		byID[m.ID] = m
	}
	out := map[string][]Unmet{}
	stopped := map[string]bool{} // 動かない物（利用者が無効・依存先が足りない）
	for id := range byID {
		if off(id) {
			stopped[id] = true
		}
	}
	for _, id := range inCycles(byID) {
		stopped[id] = true
		if !off(id) {
			out[id] = []Unmet{{Kind: UnmetCycle}}
		}
	}
	// 動かない物が増えなくなるまで回す（依存先の依存先が足りない物も止める）
	for changed := true; changed; {
		changed = false
		for _, id := range sortedKeys(byID) {
			if stopped[id] {
				continue
			}
			if len(unmetOf(byID[id], byID, stopped)) > 0 {
				stopped[id] = true
				changed = true
			}
		}
	}
	// 止まる物が決まってから訳を集める（先に止めた物の訳に、あとで止まった依存先も載せる）
	for id := range stopped {
		if !off(id) && out[id] == nil {
			out[id] = unmetOf(byID[id], byID, stopped)
		}
	}
	withCauses(out)
	return out
}

// unmetOf は、m の足りない依存先（依存先の id の順）
func unmetOf(m Manifest, byID map[string]Manifest, stopped map[string]bool) []Unmet {
	var out []Unmet
	for _, dep := range sortedKeys(m.Dependencies) {
		d, ok := byID[dep]
		switch {
		case !ok:
			out = append(out, Unmet{Kind: UnmetMissing, Dependency: dep})
		case !fits(d.Version, m.Dependencies[dep]):
			out = append(out, Unmet{Kind: UnmetVersion, Dependency: dep, Range: m.Dependencies[dep], Version: d.Version})
		case stopped[dep]:
			out = append(out, Unmet{Kind: UnmetOff, Dependency: dep})
		}
	}
	return out
}

// withCauses は、足りない依存先 unmet に、依存先が動かない元を入れる（依存先の id の順。同じ元は 1 つ）。
// 輪の物の訳は輪だけなので、たどっても回り続けない
func withCauses(unmet map[string][]Unmet) {
	done := map[string]bool{}
	var fill func(id string)
	fill = func(id string) {
		if done[id] {
			return
		}
		done[id] = true
		for i, u := range unmet[id] {
			if u.Kind != UnmetOff {
				continue
			}
			fill(u.Dependency)
			var causes []Cause
			for _, d := range unmet[u.Dependency] {
				from := d.Causes
				if from == nil {
					from = []Cause{{Plugin: u.Dependency, Unmet: d}}
				}
				for _, c := range from {
					if !slices.ContainsFunc(causes, func(x Cause) bool { return x.Plugin == c.Plugin && x.Dependency == c.Dependency }) {
						causes = append(causes, c)
					}
				}
			}
			unmet[id][i].Causes = causes
		}
	}
	for id := range unmet {
		fill(id)
	}
}

// fits は、版 version が範囲 r に合うか（どちらかが読めなければ合わない）
func fits(version, r string) bool {
	v, err := semver.StrictNewVersion(version)
	if err != nil {
		return false
	}
	c, err := semver.NewConstraint(r)
	if err != nil {
		return false
	}
	return c.Check(v)
}

// inCycles は、依存が輪になっている物の id（足されている物どうしの輪。Tarjan の強連結成分で 2 つ以上の物）
func inCycles(byID map[string]Manifest) []string {
	index, low := map[string]int{}, map[string]int{}
	onStack := map[string]bool{}
	var stack, out []string
	next := 0
	var visit func(id string)
	visit = func(id string) {
		index[id], low[id] = next, next
		next++
		stack = append(stack, id)
		onStack[id] = true
		for _, dep := range sortedKeys(byID[id].Dependencies) {
			if _, ok := byID[dep]; !ok {
				continue
			}
			if _, seen := index[dep]; !seen {
				visit(dep)
				low[id] = min(low[id], low[dep])
			} else if onStack[dep] {
				low[id] = min(low[id], index[dep])
			}
		}
		if low[id] != index[id] {
			return
		}
		var group []string
		for {
			top := stack[len(stack)-1]
			stack = stack[:len(stack)-1]
			onStack[top] = false
			group = append(group, top)
			if top == id {
				break
			}
		}
		if len(group) > 1 {
			out = append(out, group...)
		}
	}
	for _, id := range sortedKeys(byID) {
		if _, seen := index[id]; !seen {
			visit(id)
		}
	}
	slices.Sort(out)
	return out
}

// Closures は、確かめる追加プラグインごとの依存先（推移的。足されている物だけ、id の順）: 追加プラグインを、ビルトインプラグインとこの依存先だけで組めるかを
// 確かめるのに使う（宣言していないほかの追加プラグインの定義を名指していれば組めない）。自分か依存先のどれかの依存先が、入っていない・版が合わない・輪になっている物は、
// その組では確かめられないので入れない（足りない事は Unsatisfied が知らせる）。利用者が無効にした物も入れる: 画面は無効の物の見た目も確かめる（有効にしたときに初めて組めない、にしない）。
// エンジンは、有効で組む物だけを確かめる（無効の物は名乗りだけで組むので、確かめても必ず通る）
func Closures(manifests []Manifest) map[string][]string {
	unmet := Unsatisfied(manifests, func(string) bool { return false })
	byID := map[string]Manifest{}
	for _, m := range manifests {
		if _, ok := byID[m.ID]; !ok {
			byID[m.ID] = m
		}
	}
	broken := func(id string) bool {
		return slices.ContainsFunc(unmet[id], func(u Unmet) bool { return u.Kind != UnmetOff })
	}
	out := map[string][]string{}
	for _, id := range sortedKeys(byID) {
		seen := map[string]bool{id: true}
		queue := []string{id}
		ok := true
		for len(queue) > 0 && ok {
			cur := queue[0]
			queue = queue[1:]
			if broken(cur) {
				ok = false
				break
			}
			for _, dep := range sortedKeys(byID[cur].Dependencies) {
				if _, present := byID[dep]; present && !seen[dep] {
					seen[dep] = true
					queue = append(queue, dep)
				}
			}
		}
		if !ok {
			continue
		}
		delete(seen, id)
		out[id] = sortedKeys(seen)
	}
	return out
}

// DependencyOrder は、bundles を依存先が先に来る順に並べ直す（依存の無い物どうしは元の順。輪の物は輪の中で元の順。同じ id が 2 つあれば、依存先として引くのは前の物）
func DependencyOrder(bundles []*Bundle) []*Bundle {
	first := map[string]*Bundle{}
	for _, b := range bundles {
		if _, ok := first[b.Manifest.ID]; !ok {
			first[b.Manifest.ID] = b
		}
	}
	placed := map[*Bundle]bool{}
	visiting := map[*Bundle]bool{}
	out := make([]*Bundle, 0, len(bundles))
	var place func(b *Bundle)
	place = func(b *Bundle) {
		if placed[b] || visiting[b] {
			return
		}
		visiting[b] = true
		for _, dep := range sortedKeys(b.Manifest.Dependencies) {
			if d, ok := first[dep]; ok {
				place(d)
			}
		}
		visiting[b] = false
		placed[b] = true
		out = append(out, b)
	}
	for _, b := range bundles {
		place(b)
	}
	return out
}

func sortedKeys[V any](m map[string]V) []string {
	keys := make([]string, 0, len(m))
	for k := range m {
		keys = append(keys, k)
	}
	slices.Sort(keys)
	return keys
}
