# 009: Chunks of one page, embedded by gemini-embedding-001 at 768 numbers

- **Date:** 2026-11-28
- **Status:** Accepted; where the embedding model runs is superseded by `sbhargava24/017`, and which model embeds by `ymarwaha/039` (OpenAI `text-embedding-3-small` at 768 numbers)
- **Checkpoint:** ST4CP7

## Context
Retrieval (`docs/specs/search.md`, **Retrieval**) needs every page's text split into chunks and embedded, so the evidence search (`ST4CP9`) and the contradiction check (`YT4CP9`) can find related passages for one patient. The embedding model is a second Vertex AI model, so it needs credentials, retries and error handling like Gemini, and its vectors are model output that must be checked before they are stored.

## Decision
- **The model client embeds.** `ModelClient.embed(texts, purpose=)` sits beside `generate` in `app/model_client.py`, so the SDK, credentials, retries and error sorting stay in one module. Its embedder is a one-method protocol, separate from the generation `Backend`, so existing fakes that only generate still fit. `VertexBackend.embed` shares the SDK client and the error sorting (`_sorted_sdk_errors`) with generation.
- **`gemini-embedding-001`, cut to 768 numbers** (`output_dimensionality`). It is the embedding model Google's Vertex docs now point to. `embed` sends one request per chunk, because Vertex's docs say this model takes one text per request. Google Gen AI SDK 3.6 does send a list of texts for it to Vertex's batch endpoint, but that is not yet tried on Vertex. The model name is `EMBEDDING_MODEL`; the size, `EMBEDDING_DIMENSIONS`, is a constant, because the `document_chunks.embedding` column is declared with it.
- **Document and query purposes.** Chunks are embedded as `RETRIEVAL_DOCUMENT` and searches as `RETRIEVAL_QUERY`, which is how the model is meant to be used for search.
- **Every vector is checked.** One with the wrong length, a value that is not a finite number, or all zeros raises `ModelError`, so the reading fails with a reason instead of storing a vector a search cannot use.
- **Chunks of at most 250 words from one page.** `split_page` breaks at a paragraph end where it can, then at a line end, and between words only inside a line longer than a chunk. A chunk never spans two pages, so a search result names one page to open.
- **The database keeps chunks with their patient and page.** `document_chunks.patient_id` must be the patient of the chunk's document (a composite foreign key, as for `facts`), so a search can filter by `patient_id` in its SQL without a join, and a wrong `patient_id` cannot be stored. `(document_id, page)` must be a stored page, with `ON DELETE CASCADE`: a new reading replaces the pages, and the old chunks go with them.
- **An index on `patient_id`, no vector index.** A search compares the query with every chunk of one patient, which is exact and fast for a few hundred chunks.
- **An offline fake for mock mode.** `HashEmbedder` adds each word to one of 768 positions picked by its CRC-32 and scales the vector to length 1. Tests and `MODEL_PROVIDER=mock` need no credentials, and a search in the mock app still finds the chunk with the words searched for.

## Rejected
- **`text-embedding-005`.** It takes several texts per request, but the docs describe it as specialized in English and code, and describe `gemini-embedding-001` as unifying it with the multilingual model. Switching back is one `EMBEDDING_MODEL` change, as long as the model can give 768 numbers.
- **The full 3,072 numbers.** Four times the storage per chunk for a few hundred chunks per patient, with little gain in quality by Google's account. pgvector also indexes at most 2,000 numbers per vector, so 3,072 would rule out an index later.
- **Overlapping chunks.** Overlap helps when a fact is cut at a chunk edge. Every page of the synthetic PDFs is under 250 words (the longest is 152), so each is one chunk, and a break at a paragraph or line end rarely cuts one statement. Overlap would also return the same sentence twice.
- **Chunks by a fixed number of tokens.** That needs the model's tokenizer and cuts lines in two, so a result could start mid-dose.
- **An HNSW or IVFFlat index.** With the patient filter in the same query, an approximate index can return fewer results than asked for, unless pgvector's iterative scans are tuned. An exact scan per patient has no such gap. Add the index if one patient's chunks reach the thousands.
- **Chunks tied only to the document.** Nothing would stop a chunk pointing at a page that does not exist, and Retry would need its own delete of old chunks.
- **A separate embedding module.** It would need its own copy of the SDK setup, credentials, retries and error sorting, and the provider would leak into two modules.
- **A fake that returns random or constant vectors.** Random vectors make tests flaky; a constant one makes every search return everything, so the mock app could not show search working.

## Consequences
- Embedding a 10-chunk document is 10 requests. Each is small and fast, but a long document now takes longer to read than extraction alone. The read job's 10-minute timeout (`app/queue.py`) was sized for one model call: a document of hundreds of pages, or a run of rate limits, can pass it and end Failed. Sending chunks in batches is the fix once Vertex is shown to accept them.
- A PDF with no text layer (a scan saved as a PDF) has no page text, because only images are transcribed. It ends Done with facts and no chunks, so a search cannot find it. Transcribing such PDFs like images would fix this and give the evidence check text too.
- **Not yet tried on Vertex.** The tests stand in for the SDK client, and the live check on a real pgvector stack used the offline fake. The first deployed reading with `MODEL_PROVIDER=vertex` should be checked for a Done document with chunks; if the `global` location does not serve `gemini-embedding-001`, set a regional `GOOGLE_CLOUD_LOCATION`.
- Changing `EMBEDDING_DIMENSIONS` or the model makes old vectors incomparable with new ones: every document must be read again.
