package server

import "slices"

// recent は、上限があり、入れた順に古い物から忘れる覚え（鍵 → 値。メモリだけ。置き場所に残す物は recentKept で包む）。鍵は文字列で、同じ鍵を入れ直したら新しい物にする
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

// replace は、覚えている鍵 k の値を v に替える（順は変えない。覚えていなければ何もしない）
func (r *recent[V]) replace(k string, v V) {
	if _, ok := r.byKey[k]; ok {
		r.byKey[k] = v
	}
}

// recentKept は、置き場所に残す recent: 変えたら changed を呼ぶ（呼ぶ側が残す形を作って書く）。中の recent は、ここの口からだけ変える
type recentKept[V any] struct {
	r       recent[V]
	changed func()
}

func (k *recentKept[V]) keep(key string, v V, max int) {
	k.r.keep(key, v, max)
	k.tell()
}

func (k *recentKept[V]) forget(key string) {
	if _, ok := k.r.byKey[key]; ok {
		k.r.forget(key)
		k.tell()
	}
}

func (k *recentKept[V]) forgetIf(gone func(key string, v V) bool) {
	n := len(k.r.order)
	k.r.forgetIf(gone)
	if len(k.r.order) != n {
		k.tell()
	}
}

func (k *recentKept[V]) replace(key string, v V) {
	if _, ok := k.r.byKey[key]; ok {
		k.r.replace(key, v)
		k.tell()
	}
}

func (k *recentKept[V]) get(key string) (V, bool) { return k.r.get(key) }

// len は、覚えている数
func (k *recentKept[V]) len() int { return len(k.r.order) }

// each は、覚えを入れた順に f に渡す
func (k *recentKept[V]) each(f func(key string, v V)) {
	for _, key := range k.r.order {
		f(key, k.r.byKey[key])
	}
}

// load は、置き場所から読んだ覚えを入れた順に入れる（changed は呼ばない）
func (k *recentKept[V]) load(key string, v V) { k.r.put(key, v) }

func (k *recentKept[V]) tell() {
	if k.changed != nil {
		k.changed()
	}
}
