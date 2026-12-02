package server

import "slices"

// recent は、上限があり、入れた順に古い物から忘れる覚え（鍵 → 値。メモリだけ）。鍵は文字列で、同じ鍵を入れ直したら新しい物にする
type recent[V any] struct {
	byKey map[string]V
	order []string // 入れた順
}

// keep は、鍵 k の値 v を覚える（max 件を超えたら古い物から忘れる）
func (r *recent[V]) keep(k string, v V, max int) {
	r.put(k, v)
	r.trim(max, nil)
}

// put は、鍵 k の値 v を、いちばん新しい物として覚える（数は絞らない。絞るのは trim）
func (r *recent[V]) put(k string, v V) {
	if r.byKey == nil {
		r.byKey = map[string]V{}
	}
	r.forget(k)
	r.byKey[k] = v
	r.order = append(r.order, k)
}

// trim は、spare に当たらない覚えが max 件を超えていたら、それを古い物から忘れる（spare が nil なら全部を数える）
func (r *recent[V]) trim(max int, spare func(k string, v V) bool) {
	spared := func(k string) bool { return spare != nil && spare(k, r.byKey[k]) }
	n := len(r.order)
	if spare != nil {
		n = 0
		for _, k := range r.order {
			if !spared(k) {
				n++
			}
		}
	}
	for i := 0; n > max && i < len(r.order); {
		k := r.order[i]
		if spared(k) {
			i++
			continue
		}
		delete(r.byKey, k)
		r.order = slices.Delete(r.order, i, i+1)
		n--
	}
}

// forget は、鍵 k の覚えを忘れる
func (r *recent[V]) forget(k string) {
	if _, ok := r.byKey[k]; !ok {
		return
	}
	delete(r.byKey, k)
	r.order = slices.DeleteFunc(r.order, func(o string) bool { return o == k })
}

// get は、鍵 k の値（無ければ ok が偽）
func (r *recent[V]) get(k string) (v V, ok bool) {
	v, ok = r.byKey[k]
	return v, ok
}

// forgetIf は、gone に当たる覚えを忘れる
func (r *recent[V]) forgetIf(gone func(k string, v V) bool) {
	for k, v := range r.byKey {
		if gone(k, v) {
			r.forget(k)
		}
	}
}
