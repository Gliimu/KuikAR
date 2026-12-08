// backend.js
// Every product calls the API at the apex. The Worker hands /api/* to the
// Render service (worker.js, API_ORIGIN), so the Render hostname lives in one
// place, a move is one edit, and a browser never has to reach Render directly —
// which matters on networks that refuse TLS to Render's edge.
export const BACKEND_URL = 'https://kuikar.com';
