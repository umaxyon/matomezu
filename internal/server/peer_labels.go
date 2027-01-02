package server

// ペアリングしたホストの名付け: 画面と AI に見せるホストエイリアスを組み、ホストエイリアスからホストを引く

import (
	"slices"
	"strings"
)

// labelsLocked は、ペアリングしたホストのホストエイリアス（ホスト id → ホストエイリアス）: 今の利用者名とホスト名（つながったときに聞いた組。無ければレコードが持つ最後に聞いた組）に、
// ホスト id の頭をいつも添える（4 字から、組んだ名前の同じホストの間でどれも違うまで伸ばす。例 alice@desk 7F3A）。届く行・send_message の host・画面の詳しい所に、同じホストエイリアスを使う（ps.mu を持って呼ぶ）
func (ps *peerState) labelsLocked() map[string]string {
	return withKeyHeads(ps.namesLocked(aliasName), true)
}

// userLabelsLocked は、参加者リストのほかのホストの行に出す名前（ホスト id → 名前）: 今の利用者名（無ければホスト名）。同じ名前の行が 2 つ以上あるときだけ、
// ホスト id の頭を添える（例 alice・alice 7F3A）。画面だけの名前で、AI には見せない（ps.mu を持って呼ぶ）
func (ps *peerState) userLabelsLocked() map[string]string {
	return withKeyHeads(ps.namesLocked(func(name, userName string) string {
		if userName != "" {
			return userName
		}
		return name
	}), false)
}

// namesLocked は、ペアリングしたホストごとに、今のホスト名と利用者名の組（つながって聞いた組。無ければレコードが持つ最後に聞いた組）から compose で組んだ名前（ps.mu を持って呼ぶ）
func (ps *peerState) namesLocked(compose func(name, userName string) string) map[string]string {
	names := map[string]string{}
	for id, r := range ps.known {
		name, userName := r.Name, r.UserName
		if l := ps.live[id]; l != nil && l.Name != "" {
			name, userName = l.Name, l.UserName
		}
		names[id] = compose(name, userName)
	}
	return names
}

// aliasName は、ホストエイリアスの、ホスト id の頭の前: 利用者名@ホスト名（利用者名を名乗らない相手はホスト名だけ）
func aliasName(name, userName string) string {
	if userName == "" {
		return name
	}
	return userName + "@" + name
}

// hostLabel は、ペアリングの前のホスト（見つけた・頼んでいる・頼まれた）に出す名前: ホストエイリアスと同じ形で、ホスト id の頭は 4 字（ペアリングしたホストとの重なりは見ない）。
// ホスト名 name かホスト id hostID が分からなければ空
func hostLabel(name, userName, hostID string) string {
	if name == "" || hostID == "" {
		return ""
	}
	return withKeyHeads(map[string]string{hostID: aliasName(name, userName)}, true)[hostID]
}

// withKeyHeads は、ホスト id → 名前 names に、空白とホスト id の頭を添える（always なら全部に、でなければ同じ名前が 2 つ以上の物だけ）。頭は 4 字から、同じ名前の間でどれも違うまで伸ばす
func withKeyHeads(names map[string]string, always bool) map[string]string {
	same := map[string][]string{} // 名前 → その名前のホスト id
	for id, name := range names {
		same[name] = append(same[name], id)
	}
	out := make(map[string]string, len(names))
	for name, ids := range same {
		if !always && len(ids) < 2 {
			out[ids[0]] = name
			continue
		}
		n := keyHeadLen(ids)
		for _, id := range ids {
			out[id] = name + " " + strings.ToUpper(id[:n])
		}
	}
	return out
}

// keyHeadLen は、ホスト id の並び ids の頭を、どれも違うまで伸ばした長さ（4 字から）
func keyHeadLen(ids []string) int {
	for n := 4; ; n++ {
		seen := map[string]bool{}
		unique := true
		for _, id := range ids {
			if n >= len(id) {
				return len(id)
			}
			if seen[id[:n]] {
				unique = false
				break
			}
			seen[id[:n]] = true
		}
		if unique {
			return n
		}
	}
}

// byLabel は、ホストエイリアス label のペアリングしたホスト（無ければ nil）と、全部のホストエイリアス（並べた物）
func (ps *peerState) byLabel(label string) (*pairedHostRecord, []string) {
	ps.mu.Lock()
	defer ps.mu.Unlock()
	var found *pairedHostRecord
	all := []string{}
	for id, l := range ps.labelsLocked() {
		all = append(all, l)
		if l == label {
			r := ps.known[id]
			found = &r
		}
	}
	slices.Sort(all)
	return found, all
}

// labelOf は、ペアリングしたホスト hostID のホストエイリアスと、requests が as-user かと、そのホストから届く AI ラリーの上限
func (ps *peerState) labelOf(hostID string) (label string, asUser bool, rallyLimit int) {
	ps.mu.Lock()
	defer ps.mu.Unlock()
	r := ps.known[hostID]
	return ps.labelsLocked()[hostID], r.Requests == requestsAsUser, rallyLimitOf(r)
}
