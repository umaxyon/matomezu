---
name: matomezu-open
description: Open the matomezu screen in the default browser only when the user explicitly asks to open matomezu, even before joining a workroom.
---

1. Only act on the user's explicit request to open matomezu. Do not open it automatically for a join request, a notification, or a question about how to open it.
2. Run only `matomezu open` in the terminal. Do not append arguments or other commands. Follow the app's permission prompts. When sandboxed, request permission to run this command outside the sandbox from the start so the server can keep running and launch the browser. Stop if permission is denied.
3. On success, say that matomezu asked the default browser to open. On failure, explain the reason in the user's language. Never show or retrieve a screen URL or access code.
