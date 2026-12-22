# AI Chatbot Implementation

`createChatProvider` creates an `OpenAIChatProvider` over `XRequest`, using
`CHAT_API_URL` when supplied and otherwise the demo GLM endpoint. `useXChat`
is keyed by the active conversation. The parser separates complete or partial
`<think>...</think>` content before rendering messages.

`Conversations` controls local conversation selection and deletion. `Sender`
submits a user message and exposes cancellation through `abort`. Assistant
responses render through `XMarkdown`, with streaming flags driven by message
status.

For production, provide a controlled server endpoint, auth, tenant isolation,
rate limiting, retention policy, and an explicit model error contract.
