# UI event subscriptions

The `session-alerts` hook adds `subscribe(listener)` to the callable UI event broadcaster and exposes it as `events.subscribeUi` in the server plugin context. Subscriptions receive broadcast payloads before browser fanout, including when no clients are connected. Listeners run synchronously, must not block, and return an unsubscribe function. A failing listener cannot interrupt other listeners or wire delivery. The callable broadcaster and its SSE/WebSocket formats remain compatible.

MittrCraft uses this source for goal metadata changes and the existing engine subscription for forms, permissions and idle transitions. It retains the existing notifications runtime for hidden-window form and permission notifications, including its debounce, focus checks, user preferences and duplicate suppression.
