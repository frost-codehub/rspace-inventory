// Deployment settings - the only file that differs between local testing and
// the published app.

// The Cloudflare Worker that forwards requests to RSpace and the Roth catalogue.
// Local: `npx wrangler dev --port 8787` in worker/.
export const WORKER_URL = "http://localhost:8787";

// ELN document holding the chemical list (its numeric id, the digits of SD12345).
// null = list updates are skipped with a notice.
export const LIST_DOCUMENT_ID = null;
