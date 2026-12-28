# AI architecture

The Python service has no database and no state. The API decides who may ask, finds the data and stores the result;
the AI service reads files and talks to Gemini. Reasons are in [architecture.md](architecture.md), decisions 5, 6 and 18 to 31.

## From a document to an answer

```mermaid
sequenceDiagram
  participant M as Manager
  participant A as API
  participant P as PostgreSQL
  participant S as AI service
  participant G as Gemini
  participant V as Visitor
  M->>A: upload a file
  A->>P: store it, status "processing"
  A->>S: job: read the file
  S-->>A: chunks with heading and page
  A->>S: embed the chunks
  S->>G: embeddings
  A->>P: replace all chunks, status "ready"
  V->>A: ask a question in the chat
  A->>S: embed the question
  A->>P: the 8 nearest chunks of shared documents
  A->>S: question, summary, last messages, passages
  S->>G: answer as JSON in a fixed shape
  S-->>A: checked answer with its sources
  A-->>V: answer, sources, next questions
```

| Step | How |
|---|---|
| Reading | PDF, Word, Markdown and text, up to 10 MB, in a separate process with limits on memory and time |
| Chunks | At most `CHUNK_SIZE` characters (1,200), never across a heading, with `CHUNK_OVERLAP` (200) repeated |
| Embeddings | `GEMINI_EMBEDDING_MODEL`, 768 dimensions, stored with pgvector |
| Search | Cosine similarity over all chunks of the organization; below `KNOWLEDGE_MIN_SCORE` (0.6) nothing counts |
| Memory | A summary that each answer renews, plus the last six messages |

## Endpoints of the AI service

All are under `/internal/v1` and need the internal key. The service is not published.

| Endpoint | Used for |
|---|---|
| `POST /documents/chunks` | Reading a file |
| `POST /embeddings` | Documents and questions |
| `POST /answers` | The customer chat |
| `POST /classifications` | Category, priority and a team for a new ticket |
| `POST /suggestions` | Summary, draft and next step for an agent |

## What keeps it safe

- **No made-up answers:** the model may use only the passages, and an answer that names no source counts as not answered.
  The visitor is then offered a person.
- **Prompt injection** cannot be ruled out, so its effect is limited: passages and questions are passed as data, replies must
  fit a schema, unknown values are dropped, and the model has no tools. It cannot read other data, send or change anything.
- **People decide:** drafts are never sent by themselves, and a person's choice of category or priority always wins.
- **Costs are capped:** 60 questions an hour per visitor and 1,000 a day per organization.
- **Without a key** nothing is simulated. The API gets a clear error, and tickets, live chat and email go on working.

## Changing a model

Set `GEMINI_CHAT_MODEL` freely, and run the live tests with a key: `uv run pytest tests/test_live.py`. After changing
`GEMINI_EMBEDDING_MODEL`, reindex every document in the app, and measure `KNOWLEDGE_MIN_SCORE` again.
