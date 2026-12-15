// clients.js
// Fills the landing's "Served — N clients" badge with the live count of KuikAR
// accounts (one per person using KuikAR), read from GET /api/stats.

const API = location.hostname.endsWith('kuikar.com') ? '' : 'https://kuikar.com';

(async () => {
    const slot = document.getElementById('clients-served');
    if (!slot) return;
    try {
        const response = await fetch(`${API}/api/stats`, { cache: 'no-store' });
        if (!response.ok) return;
        const body = await response.json().catch(() => ({}));
        if (!body || typeof body.clients !== 'number' || !Number.isFinite(body.clients)) return;
        const count = body.clients;
        slot.textContent = `${count.toLocaleString('en-US')} ${count === 1 ? 'client' : 'clients'}`;
    } catch {
        /* offline or blocked: the badge keeps its quiet dash */
    }
})();
