package main

// watch-ack が受ける知らせの結果が、フック（clients/claude-code/hooks/wakes.ts の RESULTS）の返す物と同じであること。フックの値が常駐の値にあることは test/clients/claude-code/wake-results.test.ts が見る

import (
	"os"
	"reflect"
	"regexp"
	"slices"
	"strings"
	"testing"
)

func TestWatchAckTakesTheResultsTheHookSends(t *testing.T) {
	t.Parallel()
	b, err := os.ReadFile("../../clients/claude-code/hooks/wakes.ts")
	if err != nil {
		t.Fatal(err)
	}
	m := regexp.MustCompile(`RESULTS = \[([^\]]+)\]`).FindStringSubmatch(string(b))
	if m == nil {
		t.Fatal("RESULTS is not found")
	}
	var sent []string
	for _, r := range regexp.MustCompile(`"([^"]+)"`).FindAllStringSubmatch(m[1], -1) {
		sent = append(sent, r[1])
	}
	field, _ := reflect.TypeFor[claudeWatchAckCmd]().FieldByName("Result")
	taken := strings.Split(field.Tag.Get("enum"), ",")
	slices.Sort(sent)
	slices.Sort(taken)
	if !slices.Equal(sent, taken) {
		t.Fatalf("RESULTS = %v, watch-ack takes %v", sent, taken)
	}
}
