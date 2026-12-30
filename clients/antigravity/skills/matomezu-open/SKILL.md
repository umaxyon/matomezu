---
name: matomezu-open
description: Open the matomezu screen in the default browser only when the user explicitly asks to open matomezu, even before joining a workroom.
---

1. Treat the user invoking this skill by name alone (matomezu-open) as an explicit request to open matomezu. Proceed directly to step 2 without asking for clarification. Otherwise, only open matomezu when the user explicitly asks to open it. Do not open it for a mere mention, a question about matomezu, a join request, or a notification.
2. Run only `matomezu open` in the terminal. Do not append arguments or other commands. Follow the app's permission prompts. On Windows and macOS when sandboxed, use the app's permission flow to request a one-time run outside the sandbox from the start. On other platforms, request a one-time run outside the sandbox only if sandbox restrictions block the command. Never change permission settings. If permission is denied or cannot be requested, stop and explain why.
3. On success, say that matomezu asked the default browser to open. On failure, explain the reason in the user's language. Never show or retrieve a screen URL or access code.
