# API client

[`client.ts`](client.ts) owns the frontend's typed calls under `/api`. Add endpoint functions here. Use `errorMessage` for safe failure text. A 401 notifies [authentication](../auth/README.md).

- `api.portal` uses the signed-in patient's session. Its URLs take no patient ID. Use `portalFileUrl` for originals.
- Staff upload multipart files and open originals or cited pages with `documentFileUrl` and `documentPageUrl`.
- Administrator methods cover users, patient assignments and audit pages. `recentAudit(limit, beforeId)` loads older events.

See the [feature specs](../../../docs/specs/README.md) for request contracts and permissions and [route tests](../routes.test.tsx) for shared client behavior.
