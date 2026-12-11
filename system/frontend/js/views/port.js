// port.js
// The Port add-on page. Staff scan a QR code here to sign a phone or tablet
// into the till; everyone can see which devices have connected, and managers
// can change or end each device's access.
import { state } from '../state.js?v=104';
import { getSidebar } from '../layouts/sidebar.js?v=104';
import { getTopbar } from '../layouts/topbar.js?v=104';
import { supabase } from '../config/supabaseClient.js?v=104';
import { getFooter } from '../layouts/footer.js?v=104';
import { showModal } from '../utils/modal.js?v=104';
import { cached } from '../utils/cache.js?v=104';
import { brandingOf } from '../utils/theme.js?v=104';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const HOUR = 60 * 60 * 1000;
const DEFAULT_DEVICE_MS = 3 * HOUR;

const MANAGER_CHOICES = [
    { label: 'Never expires (manager)', ms: 0 },
    { label: '3 hours', ms: 3 * HOUR },
    { label: '1 hour', ms: HOUR },
    { label: '12 hours', ms: 12 * HOUR },
    { label: '24 hours', ms: 24 * HOUR },
    { label: '7 days', ms: 7 * 24 * HOUR }
];

const EXPIRY_CHOICES = [
    { label: 'Change expiry…', ms: null },
    { label: '1 hour from now', ms: HOUR },
    { label: '3 hours from now', ms: 3 * HOUR },
    { label: '12 hours from now', ms: 12 * HOUR },
    { label: '24 hours from now', ms: 24 * HOUR },
    { label: '7 days from now', ms: 7 * 24 * HOUR },
    { label: 'Never expires', ms: 0 }
];

function deviceUrl(email, expiresAt) {
    const base = `${window.location.origin}${window.location.pathname}`;
    const params = new URLSearchParams({ u: email, x: String(expiresAt) });
    return `${base}#device?${params.toString()}`;
}

function statusOf(row) {
    if (row.ended_at) return { label: 'Ended', cls: 'off' };
    if (row.expires_at && Date.now() > new Date(row.expires_at).getTime()) return { label: 'Expired', cls: 'off' };
    return { label: 'Active', cls: 'ok' };
}

async function loadSessions(organizationId) {
    const { data, error } = await supabase
        .from('device_sessions')
        .select('id, profile_id, scanned_at, expires_at, ended_at')
        .eq('organization_id', organizationId)
        .order('scanned_at', { ascending: false })
        .limit(100);
    if (error) {
        return {
            rows: [],
            missing: error.code === '42P01'
                || error.code === 'PGRST205'
                || /does not exist|schema cache/i.test(error.message)
        };
    }
    return { rows: data || [], missing: false };
}

export async function renderPort(container) {
    const user = state.user || { name: 'Guest', role: 'pos_attendant' };
    const isManager = state.isPlatformAdmin || user.role === 'manager' || user.role === 'admin';
    const features = brandingOf(state.organization).features;

    if (!state.isPlatformAdmin && !features.includes('port')) {
        window.location.hash = features.includes('pos') ? '#pos' : '#settings';
        return;
    }

    const { data: { session } } = await supabase.auth.getSession();
    let email = session?.user?.email || '';
    if (session?.user?.id) {
        const { data: me } = await supabase
            .from('profiles')
            .select('email')
            .eq('id', session.user.id)
            .maybeSingle();
        email = me?.email || email;
    }

    container.innerHTML = `
        <div class="app-layout">
            <aside class="sidebar">
                ${getSidebar('port', user.role)}
            </aside>
            ${getTopbar('Port')}
            <main class="main-content">

                <div class="two-col-even">
                    <div class="card" style="text-align: center;">
                        <h3 style="margin-bottom: 6px;">Connect a phone or tablet</h3>
                        <p class="muted small" style="margin-bottom: 16px;">
                            Scan this code with the device you want to carry around. It opens a sign-in page
                            there — enter your password and that device lands on the POS.
                        </p>
                        <div id="qr-box" style="background: #fff; border-radius: 12px; padding: 14px; display: inline-block; line-height: 0;"></div>
                        <p id="qr-expiry" class="muted small" style="margin-top: 14px;"></p>
                        ${isManager ? `
                        <label style="display: block; margin-top: 12px; font-size: 13px; color: var(--text-muted);">
                            Code validity
                            <select id="qr-duration" style="margin-top: 6px;">
                                ${MANAGER_CHOICES.map((c, i) => `<option value="${c.ms}" ${i === 0 ? 'selected' : ''}>${c.label}</option>`).join('')}
                            </select>
                        </label>` : ''}
                        <div style="margin-top: 14px; display: flex; justify-content: center;">
                            <button type="button" class="btn ghost sm" id="qr-refresh">Make a new code</button>
                        </div>
                        <p id="qr-link" class="muted small" style="margin-top: 12px; word-break: break-all; display: none;"></p>
                    </div>

                    <div class="card">
                        <h3 style="margin-bottom: 8px;">How Port works</h3>
                        <p class="muted small" style="line-height: 1.7;">
                            When an attendant needs to show items to a customer away from the counter, they scan
                            their code with the portable device and enter their password. The device is signed in
                            as them and opens the POS, so every sale is still recorded under their name.
                            ${isManager
                                ? 'Your code can stay valid until you make a new one, or pick a timeframe. Below you can also shorten, extend or end any connected device.'
                                : 'A code stops working after 3 hours; ask a manager for a longer window if you need one.'}
                            The code never contains a password.
                        </p>
                    </div>
                </div>

                <div class="card" style="margin-top: 20px;">
                    <div style="display: flex; justify-content: space-between; align-items: center; gap: 12px; flex-wrap: wrap; margin-bottom: 12px;">
                        <div>
                            <h3 style="margin-bottom: 4px;">Connected devices</h3>
                            <p class="muted small">Everyone who has scanned in, when they did, and when their access ends.</p>
                        </div>
                        <button type="button" class="btn ghost sm" id="sessions-refresh">Refresh</button>
                    </div>
                    <div id="sessions-area">
                        <p class="muted small">Loading…</p>
                    </div>
                </div>

                ${getFooter()}
            </main>
        </div>
    `;

    const qrBox = document.getElementById('qr-box');
    const expiryLine = document.getElementById('qr-expiry');
    const linkLine = document.getElementById('qr-link');
    const durationSelect = document.getElementById('qr-duration');

    function paint() {
        const durationMs = isManager && durationSelect ? Number(durationSelect.value) : DEFAULT_DEVICE_MS;
        const expiresAt = durationMs === 0 ? 0 : Date.now() + durationMs;
        const url = deviceUrl(email, expiresAt);

        if (window.qrcode) {
            try {
                const qr = window.qrcode(0, 'M');
                qr.addData(url);
                qr.make();
                qrBox.innerHTML = qr.createSvgTag({ cellSize: 6, margin: 2 });
                qrBox.firstChild.setAttribute('width', '216');
                qrBox.firstChild.setAttribute('height', '216');
            } catch (error) {
                qrBox.textContent = 'Could not draw the code';
            }
        } else {
            qrBox.innerHTML = '<p class="muted small" style="line-height: 1.5; max-width: 200px;">The code generator could not load. Open the link below on the phone instead.</p>';
        }

        expiryLine.textContent = expiresAt
            ? `Valid until ${new Date(expiresAt).toLocaleString()} — after that, show a new code.`
            : 'Never expires — treat this code like a spare key.';

        linkLine.textContent = `If scanning fails, open this link on the phone: ${url}`;
        linkLine.style.display = 'block';
    }

    if (!email) {
        qrBox.innerHTML = '';
        expiryLine.textContent = 'We could not read your sign-in address. Sign out and back in, then try again.';
        linkLine.style.display = 'none';
    } else {
        if (durationSelect) durationSelect.addEventListener('change', paint);
        document.getElementById('qr-refresh').addEventListener('click', paint);
        paint();
    }

    const area = document.getElementById('sessions-area');
    if (!state.organizationId) {
        area.innerHTML = '<p class="muted small">No business is linked to this account.</p>';
        return;
    }

    const names = await cached(`kuikar:profiles-map:${state.organizationId}`, 5 * 60 * 1000, async () => {
        const { data } = await supabase.from('profiles').select('id, full_name');
        const map = {};
        (data || []).forEach(p => { map[p.id] = p.full_name; });
        return map;
    });

    async function refreshSessions() {
        const { rows, missing } = await loadSessions(state.organizationId);
        if (missing) {
            area.innerHTML = `
                <p class="muted small" style="line-height: 1.6;">
                    The list of connected devices needs migration <strong>011_device_sessions</strong>.
                    Scanning still works; run the migration in the Supabase SQL editor to record devices.
                </p>`;
            return;
        }
        if (!rows.length) {
            area.innerHTML = '<p class="muted small">No device has connected yet. Scan the code above on your phone to start.</p>';
            return;
        }
        area.innerHTML = `
            <div class="table-wrap">
                <table class="data-table">
                    <thead>
                        <tr>
                            <th>Member</th>
                            <th>Scanned</th>
                            <th>Access ends</th>
                            <th>Status</th>
                            ${isManager ? '<th></th>' : ''}
                        </tr>
                    </thead>
                    <tbody id="sessions-body"></tbody>
                </table>
            </div>`;
        const body = document.getElementById('sessions-body');
        body.innerHTML = rows.map(row => {
            const status = statusOf(row);
            const ends = row.expires_at ? new Date(row.expires_at).toLocaleString() : 'Never';
            const member = names[row.profile_id] || 'Former member';
            const controls = isManager && !row.ended_at && status.label !== 'Expired' ? `
                <td style="white-space: nowrap;">
                    <select class="session-expiry" data-id="${row.id}" style="padding: 6px 8px; font-size: 12.5px; max-width: 170px;">
                        ${EXPIRY_CHOICES.map((c, i) => `<option value="${i === 0 ? '' : c.ms}" ${i === 0 ? 'selected' : ''}>${c.label}</option>`).join('')}
                    </select>
                    <button type="button" class="btn ghost sm session-end" data-id="${row.id}" style="margin-left: 6px;">End now</button>
                </td>` : (isManager ? '<td></td>' : '');
            return `
                <tr>
                    <td>${esc(member)}</td>
                    <td>${new Date(row.scanned_at).toLocaleString()}</td>
                    <td>${esc(ends)}</td>
                    <td><span class="badge ${status.cls}">${status.label}</span></td>
                    ${controls}
                </tr>`;
        }).join('');

        body.querySelectorAll('.session-expiry').forEach(select => {
            select.addEventListener('change', async () => {
                if (select.value === '') return;
                const ms = Number(select.value);
                const expiresAt = ms === 0 ? null : new Date(Date.now() + ms).toISOString();
                select.disabled = true;
                const { error } = await supabase
                    .from('device_sessions')
                    .update({ expires_at: expiresAt })
                    .eq('id', select.dataset.id);
                if (error) {
                    await showModal('Could not change expiry: ' + error.message);
                    select.disabled = false;
                    return;
                }
                await refreshSessions();
            });
        });

        body.querySelectorAll('.session-end').forEach(btn => {
            btn.addEventListener('click', async () => {
                btn.disabled = true;
                const { error } = await supabase
                    .from('device_sessions')
                    .update({ ended_at: new Date().toISOString() })
                    .eq('id', btn.dataset.id);
                if (error) {
                    await showModal('Could not end that device: ' + error.message);
                    btn.disabled = false;
                    return;
                }
                await refreshSessions();
            });
        });
    }

    document.getElementById('sessions-refresh').addEventListener('click', refreshSessions);
    await refreshSessions();
}
