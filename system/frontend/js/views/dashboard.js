// dashboard.js
import { state } from '../state.js?v=175';
import { getSidebar } from '../layouts/sidebar.js?v=175';
import { getTopbar } from '../layouts/topbar.js?v=175';
import { supabase } from '../config/supabaseClient.js?v=175';
import { getFooter } from '../layouts/footer.js?v=175';
import { cached } from '../utils/cache.js?v=175';
import { showModal } from '../utils/modal.js?v=175';
import { mayCorrect, openCorrection, openCorrectionRow, readCorrections } from '../utils/corrections.js?v=175';

let lastSales = [];
let membersCache = [];
let correctionsCache = [];

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// A sign-in handle is <business>.<user>@pos.kuikar.com, so the member's own name
// is the last part before the sign. Shown next to a display name it is what tells
// two "Ibrahim Musa"s apart.
const handleOf = (email) => String(email || '').split('@')[0].split('.').pop();

// A line the POS sold counts `qty`; a line that arrived from a Market order counts
// `quantity`. Both have to read as the same receipt.
const lineQty = (item) => Number(item.qty ?? item.quantity) || 0;

// An online order arrives in the same ledger, filed under the board that sent it.
// It is not a person, so it gets no profile card and no claim that someone left.
function attendantCell(sale) {
    const name = sale.attendant_name || '—';
    if (name === 'KuikAR Market') {
        return '<span class="muted" title="Sold on shop.kuikar.com">Market order</span>';
    }
    return `<span class="attendant-link" data-name="${esc(name)}" data-id="${esc(sale.attendant_id || '')}">${esc(name)}</span>`;
}

function memberCard(member, name) {
    if (!member) {
        return showModal(`${esc(name)} is no longer on the team, so their profile cannot be shown. Their sales are still counted here.`);
    }
    const initials = String(member.full_name || name || '?').trim().split(/\s+/).map(w => w[0]).slice(0, 2).join('').toUpperCase();
    const face = member.avatar_url
        ? `<img src="${esc(member.avatar_url)}" alt="" style="width:56px;height:56px;border-radius:50%;object-fit:cover;">`
        : `<div style="width:56px;height:56px;border-radius:50%;background:var(--primary);color:#fff;display:flex;align-items:center;justify-content:center;font-weight:700;">${esc(initials)}</div>`;
    const line = (label, value) => value
        ? `<div style="display:flex;justify-content:space-between;gap:14px;padding:7px 0;border-top:1px solid var(--border);">
               <span style="color:var(--text-muted);">${label}</span><strong style="color:var(--text);">${esc(value)}</strong>
           </div>` : '';
    return showModal(`
        <div style="text-align:center;margin-bottom:14px;">${face}</div>
        <div style="font-weight:700;color:var(--text);font-size:16px;">${esc(member.full_name || name)}</div>
        <div style="color:var(--text-muted);font-size:13px;margin-bottom:12px;">@${esc(handleOf(member.email))}</div>
        ${line('Role', member.role)}
        ${line('Department', member.department)}
        ${line('Job title', member.job_title)}
        <div style="color:var(--text-muted);font-size:12px;margin-top:12px;">Sales taken on this device are grouped by the name the member signs in with.</div>
    `, 'Team member');
}
let allSalesCache = null;

export async function renderDashboard(container) {
    const user = state.user || { name: 'Guest', role: 'admin' };
    const orgKey = state.organizationId || 'none';
    const [profiles, sales, corrections] = await Promise.all([
        cached(`kuikar:profiles:${orgKey}`, 5 * 60 * 1000, async () => {
            const { data } = await supabase.from('profiles')
                .select('id, full_name, email, role, department, job_title, avatar_url')
                .order('full_name', { ascending: true });
            membersCache = data || [];
            return data || [];
        }),
        cached(`kuikar:sales:${orgKey}`, 45 * 1000, async () => {
            const { data, error } = await supabase.from('sales').select('*').order('created_at', { ascending: false });
            if (error) { console.error('Error fetching sales:', error); return []; }
            return data || [];
        }),
        cached(`kuikar:corrections:${orgKey}`, 45 * 1000, async () => readCorrections())
    ]);
    allSalesCache = sales;
    correctionsCache = corrections || [];
    
    container.innerHTML = `
        <div class="app-layout">
            <aside class="sidebar">${getSidebar('dashboard', user.role, state.subscriptionActive)}</aside>
            ${getTopbar('Analytics', { adminLink: true })}
            <main class="main-content">
                
                <div id="stats-container" class="card stat-strip">                    
                    <div class="stat">
                        <h3>Revenue</h3>
                        <p id="stat-revenue" class="stat-value">₦0</p>
                    </div>
                    <div class="stat-divider"></div>
                    <div class="stat">
                        <h3>Transactions</h3>
                        <p id="stat-transactions" class="stat-value">0</p>
                    </div>
                </div>

                <div class="filter-row">
                    <select id="time-filter" class="filter-btn">
                        <option value="today">Today</option>
                        <option value="week">This Week</option>
                        <option value="month">This Month</option>
                        <option value="year">This Year</option>
                    </select>
                    <input type="date" id="date-filter" class="filter-btn" />
                    <select id="attendant-filter" class="filter-btn">
                        <option value="all">All Members</option>
                        ${profiles ? profiles.map(p => `<option value="${esc(p.id)}">${esc(p.full_name)} · ${esc(handleOf(p.email) || 'no sign-in name')}</option>`).join('') : ''}
                    </select>
                    <button id="export-csv" class="btn primary">Export CSV</button>
                </div>
                
                <div class="card">
                    <h3>Transaction History</h3>
                    <div id="recent-sales" style="margin-top: 15px; max-height: 500px; overflow-y: auto;">
                        <p style="color: var(--text-muted);">Loading...</p>
                    </div>
                </div>
                ${getFooter()}
            </main>
        </div>

        <div id="items-modal" style="display:none; position:fixed; top:0; left:0; width:100%; height:100%; background:rgba(0,0,0,0.5); z-index:50; justify-content:center; align-items:center;">
            <div style="background:var(--card-bg); padding:30px; border-radius:12px; width:400px; max-height: 80vh; overflow-y: auto;">
                <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:20px;">
                    <h3 style="color:var(--primary);">Items Sold</h3>
                    <button id="close-modal" class="icon-btn">
                        <svg width="24" height="24" fill="none" stroke="var(--text-muted)" stroke-width="2" viewBox="0 0 24 24"><line x1="18" y1="6" x2="6" y2="18"></line><line x1="6" y1="6" x2="18" y2="18"></line></svg>
                    </button>
                </div>
                <div id="modal-items-list"></div>
            </div>
        </div>
    `;


    if (state.isPlatformAdmin) {
        document.getElementById('platform-admin-link').style.display = 'inline';
    }

    document.getElementById('time-filter').addEventListener('change', applyFilters);
    document.getElementById('date-filter').addEventListener('change', applyFilters);
    document.getElementById('attendant-filter').addEventListener('change', applyFilters);
    document.getElementById('close-modal').addEventListener('click', () => {
        document.getElementById('items-modal').style.display = 'none';
    });

    document.getElementById('export-csv').addEventListener('click', exportSalesCsv);

    await loadAnalytics('today', 'all', null);

    function applyFilters() {
        const time = document.getElementById('time-filter').value;
        const date = document.getElementById('date-filter').value;
        const attendant = document.getElementById('attendant-filter').value;
        loadAnalytics(time, attendant, date);
    }
}

// `attendant` is the id of the chosen member once migration 035 has run, so two
// people who share a display name are no longer the same figure. Sales recorded
// before that column existed carry only a name, so they are matched on it — and a
// Market order has no attendant at a till, so it answers to nobody.
async function loadAnalytics(range, attendant, specificDate) {
    if (!allSalesCache) {
        const { data, error } = await supabase.from('sales').select('*').order('created_at', { ascending: false });
        if (error) { console.error('Error fetching sales:', error); return; }
        allSalesCache = data || [];
    }
    const allSales = allSalesCache;

    let filteredSales = allSales;
    const now = new Date();
    const todayStr = now.toISOString().split('T')[0];
    const weekAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
    const monthStr = now.toISOString().substring(0, 7);
    const yearStr = now.getFullYear().toString();

    // One rule for "is this day inside the chosen window", because a sale the business took back
    // has to be placed in the same window as the sale it answers.
    const inRange = (when) => {
        if (!when) return false;
        if (specificDate) return when.startsWith(specificDate);
        if (range === 'today') return when.startsWith(todayStr);
        if (range === 'week') return new Date(when) >= weekAgo;
        if (range === 'month') return when.startsWith(monthStr);
        if (range === 'year') return when.startsWith(yearStr);
        return true;
    };

    filteredSales = allSales.filter(sale => inRange(sale.created_at));

    if (attendant !== 'all') {
        const chosen = membersCache.find(p => String(p.id) === String(attendant));
        filteredSales = filteredSales.filter(sale => sale.attendant_id
            ? sale.attendant_id === attendant
            : (chosen && sale.attendant_name === chosen.full_name));
    }

    lastSales = filteredSales;

    const revenue = filteredSales.reduce((sum, sale) => sum + sale.total_amount, 0);
    document.getElementById('stat-revenue').innerText = `₦${revenue.toLocaleString()}`;
    document.getElementById('stat-transactions').innerText = filteredSales.length;

    /* A sale that was taken back has no row any more — 066 deletes it and 061 lifts its money out
       of the day — so the ledger below is drawn from what the till kept *and* what it gave back.
       The two figures above stay the money the business kept: a taken-back line never joins them,
       and the re-ring that answered it is already counted as its own sale. */
    const liveIds = new Set(filteredSales.map(sale => sale.id));
    const reRung = {};
    correctionsCache.forEach(c => { if (c.replacement_id) reRung[c.replacement_id] = c; });
    const givenBack = correctionsCache.filter(c => !liveIds.has(c.sale_id) && inRange(c.sale_at)
        && (attendant === 'all' || String((c.receipt || {}).attendant_id || '') === String(attendant)
            || (c.receipt || {}).attendant_name === (membersCache.find(p => String(p.id) === String(attendant)) || {}).full_name));

    const atOf = (row) => new Date(row.sale ? row.sale.created_at : row.corr.sale_at).getTime();
    const ledger = [...filteredSales.map(sale => ({ sale })), ...givenBack.map(corr => ({ corr }))]
        .sort((a, b) => atOf(b) - atOf(a));

    const recentSalesContainer = document.getElementById('recent-sales');
    if (!ledger.length) {
        recentSalesContainer.innerHTML = '<p style="color: var(--text-muted); text-align: center; padding: 20px;">No sales recorded for this period/attendant.</p>';
        return;
    }

    const money = (value) => `₦${(Number(value) || 0).toLocaleString()}`;
    const may = mayCorrect();

    recentSalesContainer.innerHTML = `
        <table style="width: 100%; border-collapse: collapse;">
            <thead style="position: sticky; top: 0; background: var(--card-bg); z-index: 10;">
                <tr style="text-align: left; border-bottom: 2px solid var(--border);">
                    <th style="padding: 10px; color: var(--text);">Date/Time</th>
                    <th style="padding: 10px; color: var(--text);">Attendant</th>
                    <th style="padding: 10px; color: var(--text); text-align: right;">Total</th>
                    <th style="padding: 10px; color: var(--text); text-align: right;">Record</th>
                </tr>
            </thead>
            <tbody>
                ${ledger.map(row => row.sale ? `
                    <tr class="tx-row" style="border-bottom: 1px solid var(--border);" data-sale="${esc(row.sale.id)}" data-items='${JSON.stringify(row.sale.items)}'>
                        <td style="padding: 12px 10px; color: var(--text);">${new Date(row.sale.created_at).toLocaleString()}</td>
                        <td style="padding: 12px 10px; color: var(--text);">${attendantCell(row.sale)}</td>
                        <td style="padding: 12px 10px; font-weight: bold; color: var(--text); text-align: right;">${money(row.sale.total_amount)}</td>
                        <td style="padding: 12px 10px; text-align: right; white-space: nowrap;">
                            ${reRung[row.sale.id] ? `<span class="cx-mark" data-corr="${esc(reRung[row.sale.id].id)}" title="This sale re-rung ${money(reRung[row.sale.id].sale_total)} that was taken back">Re-rung</span>` : ''}
                            ${row.sale.proof_code ? `<span class="cx-ref" title="Sealed reference for this slip">${esc(row.sale.proof_code)}</span>` : ''}
                            ${may && !reRung[row.sale.id] ? `<button type="button" class="cx-btn" data-sale="${esc(row.sale.id)}">Correct</button>` : ''}
                        </td>
                    </tr>` : `
                    <tr class="cx-taken" style="border-bottom: 1px solid var(--border);" data-corr="${esc(row.corr.id)}">
                        <td style="padding: 12px 10px;color:var(--text-muted);">${new Date(row.corr.sale_at).toLocaleString()}<br>
                            <span style="font-size:12px;">taken back ${new Date(row.corr.created_at).toLocaleDateString()}</span></td>
                        <td style="padding: 12px 10px;color:var(--text-muted);">${esc((row.corr.receipt || {}).attendant_name || '—')}<br>
                            <span style="font-size:12px;">by ${esc(row.corr.corrector_name)}</span></td>
                        <td class="cx-naira" style="padding: 12px 10px;text-align:right;">${money(row.corr.sale_total)}</td>
                        <td style="padding: 12px 10px;text-align:right;white-space:nowrap;">
                            <span class="cx-mark" data-corr="${esc(row.corr.id)}" title="${esc(row.corr.reason)}">${row.corr.action === 'replace' ? 'Re-rung below' : 'Taken back'}</span>
                            ${row.corr.proof_code ? `<span class="cx-ref" title="Sealed reference for this correction">${esc(row.corr.proof_code)}</span>` : ''}
                        </td>
                    </tr>`).join('')}
            </tbody>
        </table>
    `;

    // A name in the ledger is a person, so it opens that person: an owner can see
    // whose figure is whose without leaving analytics.
    document.querySelectorAll('.attendant-link').forEach(el => {
        el.addEventListener('click', (e) => {
            e.stopPropagation();
            const name = el.dataset.name;
            // The id opened the right person even when two share a name; the name is
            // only what a sale made before migration 035 has to go on.
            const id = el.dataset.id;
            memberCard(membersCache.find(p => id ? String(p.id) === id : p.full_name === name), name);
        });
    });

    document.querySelectorAll('.tx-row').forEach(row => {
        row.addEventListener('click', (e) => {
            let items = [];
            try { items = JSON.parse(e.currentTarget.dataset.items); } catch (err) { console.error("Error parsing items", err); }
            
            const modalList = document.getElementById('modal-items-list');
            modalList.innerHTML = items.map(item => `
                <div style="display: flex; justify-content: space-between; padding: 12px 0; border-bottom: 1px solid var(--border);">
                    <span style="color: var(--text);">${lineQty(item)}x ${esc(item.name)}</span>
                    <span style="color: var(--text); font-weight: bold;">₦${(item.price * lineQty(item)).toLocaleString()}</span>
                </div>
            `).join('');
            
            document.getElementById('items-modal').style.display = 'flex';
        });
    });

    // The door itself. A row's own figure is what is shown to the person who is about to change
    // it, so the sale object is taken from the ledger that was just drawn rather than re-fetched.
    document.querySelectorAll('.cx-btn').forEach((btn) => {
        btn.addEventListener('click', async (e) => {
            e.stopPropagation();
            const sale = filteredSales.find(row => String(row.id) === btn.dataset.sale);
            if (!sale) return;
            btn.disabled = true;
            const made = await openCorrection(sale);
            if (made) await reloadLedger();
            else btn.disabled = false;
        });
    });

    document.querySelectorAll('.cx-taken, .cx-mark').forEach((el) => {
        el.addEventListener('click', (e) => {
            e.stopPropagation();
            correctionCard(el.dataset.corr);
        });
    });
}

// A taken-back figure is a claim about money, so it opens into the whole sentence: what was rung,
// what was done about it, who did it, and the two references that hold it. The reader lives in
// corrections.js beside the door that writes one, so the same words serve both.
function correctionCard(id) {
    const row = correctionsCache.find(c => String(c.id) === String(id));
    if (!row) return showModal('This correction is no longer on this device’s copy of the ledger. Reload the page to read it again.', 'Correction');
    return openCorrectionRow(row, allSalesCache.find(s => String(s.id) === String(row.replacement_id)) || null);
}

// Reading the ledger again after a write: the sale row a correction deletes is gone, the re-ring is
// new, and the day's figures moved underneath the page that is open.
async function reloadLedger() {
    const [sales, corrections] = await Promise.all([
        supabase.from('sales').select('*').order('created_at', { ascending: false }),
        readCorrections()
    ]);
    // A read that failed leaves the page showing what it already had rather than an empty ledger,
    // which after a write would look like the correction had swallowed the day.
    if (sales.error) { console.error('Error reloading sales:', sales.error); return; }
    allSalesCache = sales.data || [];
    correctionsCache = corrections || [];
    const picker = document.getElementById('time-filter');
    if (picker) picker.dispatchEvent(new Event('change'));
}

function csvCell(value) {
    const s = String(value ?? '');
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

function exportSalesCsv() {
    if (!lastSales.length) return;
    const header = ['Date/Time', 'Attendant', 'Total (NGN)', 'Items'];
    const rows = lastSales.map(sale => {
        let items = [];
        try { items = Array.isArray(sale.items) ? sale.items : JSON.parse(sale.items || '[]'); } catch (err) { items = []; }
        const itemsText = items.map(item => `${lineQty(item)}x ${item.name}`).join('; ');
        return [new Date(sale.created_at).toLocaleString(), sale.attendant_name, sale.total_amount, itemsText];
    });
    const csv = [header, ...rows].map(row => row.map(csvCell).join(',')).join('\r\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = `sales-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(link.href);
}
