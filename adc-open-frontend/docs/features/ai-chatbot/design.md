# AI Chatbot Design

> Technical implementation is documented in [README.md](README.md).

The page is a client-side demonstration of streaming chat rather than a managed
conversation service. Users can start, select, and remove visual conversations;
initial conversation labels provide suggested prompts. The interface can show a
`<think>` segment separately from the final answer when supplied by the model.

Conversation history and labels are held in memory, so a refresh loses them.
The default endpoint is a public Ant Design X demo endpoint and is not a
production credential or data-boundary solution.
