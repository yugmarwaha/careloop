# 017: The embedding model gets its own Vertex AI location, us-central1 by default

- **Date:** 2026-11-30
- **Status:** Superseded by `ymarwaha/039` (the OpenAI API)
- **Checkpoint:** ST4CP7

## Context
Every reading with `MODEL_PROVIDER=vertex` failed in `chunks.add_chunks`, on the VM and in the evaluation: "The embedding model returned HTTP 404: Publisher model projects/qna-ymarwaha/locations/global/publishers/google/models/gemini-embedding-001 was not found". `VertexBackend` sent Gemini and the embedding model to the same `GOOGLE_CLOUD_LOCATION`. Gemini 3.5 Flash-Lite is served only at `global` (`ymarwaha/002`), and `gemini-embedding-001` is not served there; one embedding call on `qna-ymarwaha` worked at `us-central1`. So no document reached Done with the real model. 009's fallback, a regional `GOOGLE_CLOUD_LOCATION`, would have broken extraction instead.

## Decision
- **Each model has its own location.** `GOOGLE_CLOUD_EMBEDDING_LOCATION` (`Settings.google_cloud_embedding_location`) is used only by `VertexBackend.embed`; `GOOGLE_CLOUD_LOCATION` stays Gemini's. The name pairs it with `GOOGLE_CLOUD_LOCATION`.
- **`us-central1` by default**, in `config.py` and `docker-compose.yml`. Where a model is served is a fact about the model, not the deployment, so the default has to work. The VM gets it from the Compose file CI copies on every deploy, with no change to its hand-kept `.env`, and so does every evaluation run.
- **One SDK client per location.** A `genai.Client` is bound to one location, so `VertexBackend` keeps one per location, built on its first call and reused. When both locations are the same, there is one client.
- **`VertexBackend.from_settings` is the one place settings become a backend.** `get_model_client` and the response recorder (`tests/model_responses/record.py`) both use it. The recorder used to build its own, so this setting would have needed a second edit, and missing it would send recordings to the wrong location.
- **The tests replace `google.genai.Client`, not the backend's private client.** The fake records the location each client is built for and where each call went. The old stand-in set one client by hand, so it could not see which location a call used, which is this bug.

## Rejected
- **A regional `GOOGLE_CLOUD_LOCATION` for both models,** as 009 suggested. Gemini 3.5 Flash-Lite is not served in the regions we tried (`ymarwaha/002`).
- **Default the embedding location to `GOOGLE_CLOUD_LOCATION`.** It keeps today's behaviour, so the VM and a fresh clone fail again until someone finds the setting.
- **Another embedding model that `global` serves.** A new model makes every stored vector incomparable (009) and needs its own quality check. The location is the smaller change.
- **A separate embedding backend class.** It would copy the SDK setup, credentials and error sorting that 009 kept in one module.

## Consequences
- Chunk and search-query text is embedded in `us-central1`. The data is synthetic (T4), so the region does not matter for privacy.
- The VM's service account has `roles/aiplatform.user` on the project, which covers every location, so no permission changes.
- Documents that ended Failed at the embedding step stay Failed: after the deploy, use Retry on each to read it again.
- If `global` starts serving `gemini-embedding-001`, `GOOGLE_CLOUD_EMBEDDING_LOCATION=global` goes back to one client.
