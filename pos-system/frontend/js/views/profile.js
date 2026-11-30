// profile.js
// The signed-in user's profile page. Its main job is the sign-in QR code that
// moves a POS session onto a phone or tablet carried around the shop.
import { state, clearUser } from '../state.js';
import { getSidebar } from '../layouts/sidebar.js';
import { supabase } from '../config/supabaseClient.js';
import { getFooter } from '../layouts/footer.js';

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

function deviceUrl(email, expiresAt) {
    const base = `${window.location.origin}${window.location.pathname}`;
    const params = new URLSearchParams({ u: email, x: String(expiresAt) });
    return `${base}#device?${params.toString()}`;
}

export async function renderProfile(container) {
    const user = state.user || { name: 'Guest', role: 'pos_attendant' };
    const isManager = state.isPlatformAdmin || user.role === 'manager' || user.role === 'admin';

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
    const username = email ? email.split('@')[0].split('.').pop() : user.name;

    container.innerHTML = `
        <div class="app-layout">
            <aside class="sidebar">
                ${getSidebar('profile', user.role, state.subscriptionActive)}
            </aside>
            <header class="topbar">
                <h2>My Profile</h2>
                <div class="topbar-user">
                    <span>${esc(user.name)}</span>
                    <button id="logout-btn" class="icon-btn" title="Logout">
                        <svg width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"></path><polyline points="16 17 21 12 16 7"></polyline><line x1="21" y1="12" x2="9" y2="12"></line></svg>
                    </button>
                </div>
            </header>
            <main class="main-content">
                <div class="two-col-even">
                    <div class="card">
                        <h3 style="margin-bottom: 6px;">${esc(user.name)}</h3>
                        <p class="muted small" style="margin-bottom: 14px;">
                            Signed in as <strong>${esc(username)}</strong>${email ? ` · ${esc(email)}` : ''}
                        </p>
                        <p class="muted small">
                            Change your name, picture or password in <a href="#settings" style="color: var(--primary); font-weight: 600;">Settings</a>.
                        </p>
                    </div>

                    <div class="card" style="text-align: center;">
                        <h3 style="margin-bottom: 6px;">Sign in on a phone or tablet</h3>
                        <p class="muted small" style="margin-bottom: 16px;">
                            Scan this code with the phone or tablet you want to carry around the shop.
                            It opens a sign-in page there — enter your password and you land on your POS.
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
                </div>

                <div class="card" style="margin-top: 20px;">
                    <h3 style="margin-bottom: 8px;">How it works</h3>
                    <p class="muted small" style="line-height: 1.7;">
                        When an attendant needs to show items to a customer away from the counter, they scan
                        their own code with the portable device and enter their password. The device is signed
                        in as them and opens the POS, so every sale is still recorded under their name.
                        ${isManager
                            ? 'As a manager your code can stay valid until you make a new one, or you can pick a timeframe above.'
                            : 'A code stops working after 3 hours; make a new one whenever you need it again.'}
                        The code never contains your password.
                    </p>
                </div>
                ${getFooter()}
            </main>
        </div>
    `;

    document.getElementById('logout-btn').addEventListener('click', async () => {
        await supabase.auth.signOut();
        clearUser();
        window.location.hash = '#login';
    });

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

    if (durationSelect) durationSelect.addEventListener('change', paint);
    document.getElementById('qr-refresh').addEventListener('click', paint);

    if (!email) {
        qrBox.innerHTML = '';
        expiryLine.textContent = 'We could not read your sign-in address. Sign out and back in, then try again.';
        linkLine.style.display = 'none';
        return;
    }

    paint();
}
