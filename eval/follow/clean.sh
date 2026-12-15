#!/bin/sh
# 追従を比べる道具が残した端末と常駐を片付ける（run.ts が途中で落ちたとき）。止めるのは、回のフォルダ（runs/）の中の物だけ
state="${EVAL_FOLLOW_STATE:-$HOME/.local/state/matomezu-follow}"
for dir in "$state"/runs/*/; do
  [ -d "$dir" ] || continue
  tmux -L "matomezu-follow-$(basename "$dir")" kill-server 2>/dev/null
  for proc in /proc/[0-9]*; do
    [ -r "$proc/environ" ] || continue
    home=$(cat "$proc/environ" 2>/dev/null | tr "\0" "\n" | sed -n 's/^MATOMEZU_HOME=//p')
    [ "$home" = "${dir}.home" ] && kill "${proc#/proc/}" && echo "stopped ${proc#/proc/}"
  done
done
exit 0
