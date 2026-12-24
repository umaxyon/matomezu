---
name: matomezu-join
description: Request to join a matomezu workroom from the current Grok Build conversation when the user asks to join or continue a workroom.
---

1. Call the `join_rules` tool of the MCP server `matomezu-app`. If it is unavailable or the call fails, report the failure and stop. If matomezu was just updated, tell the user to close the Grok Build app and open it again.
2. Follow the returned rules to submit one `join` request from this conversation (not from a subagent).
3. When a hook note asks you to start the matomezu watch command, start it as it says, before you end the turn.
4. When approval is pending, tell the user how to approve the request on the matomezu screen, then end the turn.
