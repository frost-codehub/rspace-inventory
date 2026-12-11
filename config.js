// Deployment settings - the only file that differs between local testing and
// the published app.

// The Cloudflare Worker that forwards requests to RSpace and the Roth catalogue.
// For local testing switch to "http://localhost:8787" (`npx wrangler dev --port 8787` in worker/)
// and set ALLOWED_ORIGIN in wrangler.toml to http://localhost:8000.
export const WORKER_URL = "https://chemical-importer-proxy.frost-codehub-lab.workers.dev";

// ELN document holding the chemical list (its numeric id, the digits of SD12345).
// null = list updates are skipped with a notice.
export const LIST_DOCUMENT_ID = null;
