package server

// 窓が進めているレコード: 利用者の代わりに物事を進める窓が、そのレコードの id を名乗る（POST /api/view の tending）。
// 常駐は全部の窓の名乗りを合わせて窓に知らせ（tended-records）、窓が離れたらその窓の分を外す。進める窓が居なくなったレコードは、ほかの窓が片付ける

import "slices"

// tendedHeld は、どこかの窓が進めているレコードの id（重なりを除き、id の順。h.mu を持って呼ぶ）
func (h *Hub) tendedHeld() []string {
	all := []string{}
	for _, c := range h.clients {
		all = append(all, c.tending...)
	}
	slices.Sort(all)
	return slices.Compact(all)
}

// tellTendedHeld は、進めているレコードの並びが最後に知らせた物と違えば、窓に知らせる（h.mu を持って呼ぶ）
func (h *Hub) tellTendedHeld() {
	now := h.tendedHeld()
	if slices.Equal(now, h.tended) {
		return
	}
	h.tended = now
	h.broadcast("tended-records", map[string]any{"records": now})
}

// TendedRecords は、どこかの窓が進めているレコードの id（窓が読む）
func (h *Hub) TendedRecords() []string {
	h.mu.Lock()
	defer h.mu.Unlock()
	return h.tendedHeld()
}
