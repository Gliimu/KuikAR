// router.js
import { renderLogin } from './views/login.js?v=179';
import { renderDashboard } from './views/dashboard.js?v=179';
import { renderPos } from './views/pos.js?v=179';
import { renderInventory } from './views/inventory.js?v=179';
import { renderTeam } from './views/team.js?v=179';
import { renderSettings } from './views/settings.js?v=179';
import { renderInfoPage } from './views/pages.js?v=179';
import { renderForum, resetUnreadCount } from './views/forum.js?v=179';
import { renderSignup } from './views/signup.js?v=179';
import { renderAdmin } from './views/admin.js?v=179';
import { renderProfile } from './views/profile.js?v=179';
import { renderPort } from './views/port.js?v=179';
import { renderDeviceLogin } from './views/device.js?v=179';
import { renderSetPassword } from './views/set-password.js?v=179';
import { renderThanks } from './views/thanks.js?v=179';
import { renderStores } from './views/stores.js?v=179';
import { renderRecords } from './views/records.js?v=179';
import { renderChoose } from './views/choose.js?v=179';
import { BACK_KEY } from './views/thanks.js?v=179';
import { state, setUser, setAccountIdentity, setOrganization, clearUser, setSubscription, setPlatformAdmin, setFooterLinks, setProductLinks, setProductAccess } from './state.js?v=179';
import { getProductAccess, getProductLinks } from './api.js?v=179';
import { applyBranding, brandingOf, DEFAULT_FOOTER_LINKS } from './utils/theme.js?v=179';
import { loadSignInProfile } from './utils/profile.js?v=179';
import { isAdminHost, adminAllowedHere } from './utils/env.js?v=179';
import { canOpen, isBackOffice, homePage } from './utils/access.js?v=179';
import { supabase } from './config/supabaseClient.js?v=179';
import { showModal } from './utils/modal.js?v=179';
import { pullAccountPrefs } from './utils/accountPrefs.js?v=179';
import { sessionReady, accountIdentity } from './utils/sessionBridge.js?v=179';
import { getSubscriptionStatus, isSubscriptionActive, isWithinWarningPeriod, getDaysUntilPaymentDue } from './utils/subscription.js?v=179';

const DEVICE_KEY = 'kuikar:deviceExp';

// The person's own look follows them to the till: one account, one theme.
// The session here is the business's own login, which the backend resolves to
// the person who owns it; a staff login resolves to nobody and keeps the
// device's choice. Read once per page load, after the first route's data.
let accountThemeChecked = false;
async function applyAccountTheme() {
    if (accountThemeChecked) return;
    accountThemeChecked = true;
    const preferences = await pullAccountPrefs();
    const theme = preferences?.theme;
    if (theme !== 'dark' && theme !== 'light') return;
    // The same choice every product reads: the head script writes this device's record, the
    // .kuikar.com cookie the sister hosts read, and the terminal's own 'darkMode' key.
    window.KuikarLights?.set(theme);
    document.body.classList.toggle('dark-mode', theme === 'dark');
}

const routes = {
    '/': renderLogin,
    '#login': renderLogin,
    '#dashboard': renderDashboard,
    '#pos': renderPos,
    '#inventory': renderInventory,
    '#team': renderTeam,
    '#settings': renderSettings,
    '#support': (app) => renderInfoPage(app, { slug: 'support', navKey: 'support', heading: 'Messages with KuikAR' }),
    '#training': (app) => renderInfoPage(app, { slug: 'training', navKey: 'training', heading: 'Training' }),
    '#forum': renderForum,
    '#signup': renderSignup,
    '#admin': renderAdmin,
    '#profile': renderProfile,
    '#port': renderPort,
    '#device': renderDeviceLogin,
    '#set-password': renderSetPassword,
    '#thanks': renderThanks,
    '#stores': renderStores,
    '#records': renderRecords,
    '#choose': renderChoose
};

// Written once, read everywhere: the rules are written once, at kuikar.com, and a bill is worked
// out once, on the money host, so every product points at one copy instead of maintaining six.
// These names still resolve — an old bookmark or a link in somebody's
// notes is followed to the current document rather than landing on a page this app no longer draws.
const CANONICAL_PAGES = {
    '#terms': 'https://kuikar.com/terms',
    '#privacy': 'https://kuikar.com/privacy',
    '#payments': 'https://pay.kuikar.com'
};

const FEATURE_ROUTES = {
    '#dashboard': 'analytics',
    '#pos': 'pos',
    '#inventory': 'inventory',
    '#team': 'management',
    '#forum': 'forum',
    '#port': 'port'
};

// A page opens at a clean one-segment path: /support, /about-kuikar. Deeper paths
// would resolve the app's relative asset URLs against the wrong folder, and the
// folder names below are real files, not page names.
const RESERVED_PATHS = ['assets', 'css', 'js', 'landing'];
const ROUTE_SLUGS = [
    ...Object.keys(routes).filter(key => key.startsWith('#')),
    ...Object.keys(CANONICAL_PAGES)
].map(key => key.slice(1));

function pathRoute() {
    if (window.location.hash) return null;
    const match = window.location.pathname.match(/^\/([a-z0-9][a-z0-9-]*)$/);
    const slug = match?.[1];
    if (!slug || RESERVED_PATHS.includes(slug)) return null;
    return ROUTE_SLUGS.includes(slug) ? `#${slug}` : `#page/${slug}`;
}

function isPublicPage(path) {
    return path === '#support' || path === '#stores' || path.startsWith('#page/');
}

// A redirect issued from a clean page path moves back to the root first, so
// the address never reads /terms#dashboard.
function navigate(hash) {
    if (window.location.pathname === '/' || window.location.pathname === '') {
        window.location.hash = hash;
        return;
    }
    history.replaceState(null, '', `/${hash}`);
    runRouter();
}

// True while the signed-in person is still sitting on a password someone else
// handed them.
function needsNewPassword(path) {
    if (path === '#set-password' || !state.user?.mustChangePassword) return false;
    try {
        if (localStorage.getItem(DEVICE_KEY)) return false;
    } catch { /* ignore */ }
    return true;
}

let warningShown = false;
let suspensionShown = false;

const FOOTER_CACHE_TTL = 10 * 60 * 1000;

function readCache(key, maxAge) {
    try {
        const raw = sessionStorage.getItem(key);
        if (!raw) return null;
        const { at, data } = JSON.parse(raw);
        if (Date.now() - at > maxAge) return null;
        return data;
    } catch {
        return null;
    }
}

function writeCache(key, data) {
    try {
        sessionStorage.setItem(key, JSON.stringify({ at: Date.now(), data }));
    } catch {
        /* storage unavailable */
    }
}

async function ensurePlatformAdmin(userId) {
    const key = `kuikar:pa:${userId}`;
    let cached = null;
    try { cached = sessionStorage.getItem(key); } catch { /* ignore */ }
    if (cached === '1') return true;
    if (cached === '0') return false;

    const { data } = await supabase
        .from('platform_admins')
        .select('user_id')
        .eq('user_id', userId)
        .maybeSingle();
    try { sessionStorage.setItem(key, data ? '1' : '0'); } catch { /* ignore */ }
    return !!data;
}

async function enforceDeviceSession() {
    let marker;
    try {
        const raw = localStorage.getItem(DEVICE_KEY);
        if (!raw) return false;
        marker = JSON.parse(raw);
    } catch {
        localStorage.removeItem(DEVICE_KEY);
        return false;
    }

    // When the device session was recorded, the Port page is the source of
    // truth for its expiry — managers may shorten or extend it there.
    if (marker.sessionId) {
        let checkedAt = 0;
        try { checkedAt = Number(sessionStorage.getItem('kuikar:deviceCheck') || 0); } catch { /* ignore */ }
        if (Date.now() - checkedAt > 60 * 1000) {
            const { data, error } = await supabase
                .from('device_sessions')
                .select('ended_at, expires_at')
                .eq('id', marker.sessionId)
                .maybeSingle();
            try { sessionStorage.setItem('kuikar:deviceCheck', String(Date.now())); } catch { /* ignore */ }
            if (!error) {
                if (!data || data.ended_at) {
                    return expireDevice('Access for this device was ended from the Port page. Scan a new code from the POS computer to continue.');
                }
                marker.expiresAt = data.expires_at ? new Date(data.expires_at).getTime() : 0;
                try { localStorage.setItem(DEVICE_KEY, JSON.stringify(marker)); } catch { /* ignore */ }
            }
        }
    }

    if (marker.expiresAt && Date.now() > marker.expiresAt) {
        return expireDevice('This device\'s sign-in code has expired. Scan a new code from the POS computer to continue.');
    }
    return false;
}

async function expireDevice(message) {
    localStorage.removeItem(DEVICE_KEY);
    try { sessionStorage.removeItem('kuikar:deviceCheck'); } catch { /* ignore */ }
    await supabase.auth.signOut();
    clearUser();
    await showModal(message);
    navigate('#login');
    return true;
}

async function router() {
    const app = document.getElementById('app');

    // Whichever product is being opened, the shared sign-in is settled before
    // a page is chosen: an account that arrived from another product must not
    // be shown the sign-in form for the second its session lands.
    await sessionReady();
    const { data: { session } } = await supabase.auth.getSession();
    const rawHash = pathRoute() || window.location.hash || '#login';
    const path = rawHash.split('?')[0];
    // Paystack cannot know which page a manager left from, so #thanks keeps a
    // trail: every real page is remembered here, and the card there sends the
    // payer back to it. Doors that would bounce them onward are not recorded.
    // The success card lives on kuikar.com, another origin, so the same page is
    // also left in a cookie on the shared domain — sessionStorage cannot cross.
    if (!['#thanks', '#set-password', '#login', '/', '#signup', '#device', '#payments'].includes(path)) {
        try { sessionStorage.setItem(BACK_KEY, rawHash); } catch { /* storage unavailable */ }
        const host = window.location.hostname;
        const domain = host === 'kuikar.com' || host.endsWith('.kuikar.com') ? '; domain=kuikar.com' : '';
        document.cookie = `kuikar_last_page=${encodeURIComponent(rawHash)}; path=/; max-age=21600; samesite=lax${domain}`;
    }
    // Written once, read everywhere: the rules live at kuikar.com, so this app never renders a
    // second copy that could disagree with the one a customer is bound by.
    if (CANONICAL_PAGES[path]) {
        window.location.replace(CANONICAL_PAGES[path]);
        return;
    }
    // The footer's install link is handled on click, so a stray #install-app
    // address (someone copied it) falls back to the normal landing behaviour.
    if (path === '#install-app') {
        window.location.replace('/#login');
        return;
    }
    // A hash link followed from a clean page path leaves that path behind so
    // the address never reads /terms#dashboard.
    if (rawHash === window.location.hash && window.location.pathname !== '/') {
        history.replaceState(null, '', `/${rawHash}`);
    }

    if (session) {
        // A phone signed in through a QR code is sent back to the sign-in
        // screen once that code's window closes or the Port page ends it.
        if (await enforceDeviceSession()) return;

        const userId = session.user.id;
        // A personal KuIKAR account (bare name@kuikar.com) has no till profile:
        // its row is hidden by row-level security and asking for it only paints
        // the console red. The business picker handles it instead.
        const personalSession = /^[^@.]+@kuikar\.com$/i.test(session.user.email || '');

        // Bootstrap everything in parallel; results are cached per session so
        // navigation only pays for the first load.
        const jobs = [];

        jobs.push((async () => {
            if (state.user) return;
            if (personalSession && !isAdminHost()) return;
            const profile = await loadSignInProfile(userId).catch(() => null);
            if (profile) {
                setUser(profile.full_name, profile.role, profile.category, profile.organization_id, profile.must_change_password, profile.avatar_url);
                // The owner's name and picture live on the personal account;
                // overlay them so the till bar agrees with every product.
                setAccountIdentity(await accountIdentity().catch(() => null));
            }
        })());

        // The shop and the company the same business runs elsewhere, so the
        // header can offer those doors without knowing the address scheme.
        if (!state.marketShop && !state.jobCompany) {
            jobs.push(getProductLinks().then(links => links && setProductLinks(links)));
        }

        // What this login itself belongs to, so the Products panel offers an attendant the till and the
        // boards their own name is on instead of every product the platform has.
        if (!state.products) {
            jobs.push(getProductAccess().then(access => access && setProductAccess(access)));
        }

        // Subscription only gates POS/Forum and the expiry notice, so the view
        // must not wait on it (it can hit a cold backend for seconds). The
        // platform console never gates on a bill.
        const subscriptionJob = (isAdminHost() || personalSession)
            ? Promise.resolve()
            : getSubscriptionStatus(userId).then(setSubscription);

        // Platform admins can reach every feature and page, and are exempt
        // from subscription gates.
        if (!state.isPlatformAdmin) {
            jobs.push(ensurePlatformAdmin(userId).then(setPlatformAdmin));
        }

        // Footer links mirror the pages flagged in the admin console.
        if (!state.footerLinks.length) {
            jobs.push((async () => {
                const cached = readCache('kuikar:footer', FOOTER_CACHE_TTL);
                if (cached) {
                    setFooterLinks(cached);
                    return;
                }
                const { data: pages, error: pagesError } = await supabase
                    .from('platform_pages')
                    .select('slug, title')
                    .eq('in_footer', true)
                    .order('sort_order')
                    .order('slug');
                const links = (pagesError ? DEFAULT_FOOTER_LINKS : (pages || []))
                    .filter(l => l.slug !== 'training');
                setFooterLinks(links);
                if (!pagesError) writeCache('kuikar:footer', links);
            })());
        }

        // Load the tenant's branding once per session
        if (state.organizationId && !state.organization) {
            jobs.push((async () => {
                const { data: org } = await supabase
                    .from('organizations')
                    .select('name, app_name, receipt_name, app_icon_url, slug, code, logo_url, business_id, primary_color, button_color, layout, receipt_design, address, phone, enabled_features')
                    .eq('id', state.organizationId)
                    .single();
                setOrganization(org);
            })());
        }

        await Promise.all(jobs);
        await applyAccountTheme();

        if (state.organizationId) applyBranding(state.organization);

        // A personal KuIKAR account that arrived from another product has no
        // till profile, and that is not a broken login. It is shown the
        // businesses it can open; the console still turns it away below.
        if (personalSession && !state.user && !isAdminHost() && path !== '#choose' && path !== '#stores') {
            navigate('#choose');
            return;
        }

        // Someone created with a handed-out password replaces it before the app
        // opens. A till signed in from a Port QR code is exempt: interrupting a
        // shift would strand the counter, and that device's access is already
        // ended from the Port page.
        if (needsNewPassword(path)) {
            navigate('#set-password');
            return;
        }

        // admin.<domain> is the KuikAR owner's console: only a platform admin
        // signs in there, and only to the console itself.
        if (isAdminHost()) {
            if (!state.isPlatformAdmin) {
                await supabase.auth.signOut();
                clearUser();
                await showModal('This console is for KuikAR owners. Use the business app to run your store.');
                navigate('#login');
                return;
            }
            if (path !== '#admin' && path !== '#set-password') {
                navigate('#admin');
                return;
            }
        } else if (path === '#admin' && !adminAllowedHere()) {
            // On a business host the console is reached at its own address.
            navigate('#dashboard');
            return;
        }

        // Hide pages whose feature is not enabled for this business
        const requiredFeature = FEATURE_ROUTES[path];
        if (requiredFeature && !state.isPlatformAdmin) {
            const features = brandingOf(state.organization).features;
            if (!features.includes(requiredFeature)) {
                navigate(features.includes('pos') ? '#pos' : '#settings');
                return;
            }
        }

        // Selling stops while a bill is unpaid (POS, Port and the Forum close). The
        // bill is the manager's, so an attendant is sent to their own profile with the
        // reason instead — the money host is a door a role that cannot pay is not shown.
        if (['#pos', '#port', '#forum'].includes(path) && !state.isPlatformAdmin) {
            await subscriptionJob;
            if (!isSubscriptionActive(state.subscriptionData)) {
                // A bill settled on the money host would otherwise keep the till shut for
                // the rest of the cache's life, because that payment happens in another
                // tab on another host. So the lock is confirmed against the server before
                // it binds, and a payer coming back walks straight into their till.
                const fresh = await getSubscriptionStatus(userId, { force: true });
                if (fresh) setSubscription(fresh);
            }
            if (!isSubscriptionActive(state.subscriptionData)) {
                if (isBackOffice()) {
                    navigate('#payments');
                } else {
                    if (!suspensionShown) {
                        suspensionShown = true;
                        await showModal('Selling is paused because this business has an unpaid bill. Ask the manager to settle it, then come back to the till.');
                    }
                    navigate('#profile');
                }
                return;
            }
        }

        // A page outside the role is refused here, not merely left out of the menu.
        // With no role resolved (the profile fetch failed) the gate stands down: the
        // views have their own fallbacks, and bouncing would only loop.
        if (state.user?.role && !canOpen(path)) {
            navigate(homePage());
            return;
        }

        if (path === '#login' || path === '/' || path === '#signup') {
            if (state.user && isBackOffice(state.user.role)) {
                navigate('#dashboard');
                return;
            }
            if (state.user) {
                navigate('#pos');
                return;
            }
            // A session with no business profile behind it is a business
            // login that resolved nothing (a stale handover, say). A personal
            // account is not one of these: it was sent to the picker above.
            if (!personalSession) {
                await supabase.auth.signOut();
                clearUser();
            }
        }

        // Remind whoever can pay about a bill that is closing
        if (!state.isPlatformAdmin && isBackOffice()) {
            subscriptionJob.then(() => {
                if (isWithinWarningPeriod(state.subscriptionData) && !warningShown) {
                    warningShown = true;
                    setTimeout(() => showBillDueModal(state.subscriptionData), 1500);
                }
            });
        }
    } else {
        clearUser();
        // Info pages are public: a signed-out visitor can read the terms or leave a support
        // message without an account. So is the business picker — a member sent to run a
        // counter is signed out of the till by definition, and #choose now signs them into it.
        // The console host keeps its single door.
        const openSignedOut = ['#login', '/', '#signup', '#device'].concat(isAdminHost() ? [] : ['#choose']);
        if (!openSignedOut.includes(path) && !isPublicPage(path)) {
            navigate('#login');
            return;
        }
    }

    let view = routes[path];
    // pos.kuikar.com's front door is the shops directory: a visitor who is not
    // signing in has come to see what businesses sell here. The console host
    // keeps its sign-in, and #login is always one step away.
    if (!session && path === '/' && !isAdminHost()) view = renderStores;
    if (!view && path.startsWith('#page/')) {
        const slug = path.slice(6).replace(/[^a-z0-9-]/g, '');
        const known = state.footerLinks.find(l => l.slug === slug);
        const heading = known?.title || slug.replace(/-/g, ' ');
        view = (app) => renderInfoPage(app, { slug, navKey: '', heading });
    }
    if (path === '#forum') {
        resetUnreadCount();
    }
    // A page that throws has to say so. Without this the spinner from the route
    // switch stays on screen, and the attendant's only move is to reload and lose
    // the basket they had just built.
    try {
        await (view || renderLogin)(app);
    } catch (error) {
        console.error('Page failed to render:', error);
        app.innerHTML = crashCard();
        const retry = app.querySelector('#crash-retry');
        if (retry) retry.addEventListener('click', runRouter);
    }
}

function crashCard() {
    return `
        <div class="app-layout">
            <main class="main-content">
                <div class="card" style="max-width:460px;margin:8vh auto;text-align:center;">
                    <h3>This page did not load</h3>
                    <p class="muted">Nothing was lost. Try again, or go back to the till.</p>
                    <div style="margin-top:18px;display:flex;gap:10px;justify-content:center;">
                        <button id="crash-retry" class="btn primary" type="button">Try again</button>
                        <a class="btn ghost" href="#pos">Back to the till</a>
                    </div>
                </div>
            </main>
        </div>`;
}

async function showBillDueModal(subscription) {
    const bill = subscription.bill;
    const daysLeft = getDaysUntilPaymentDue(subscription);
    const overdue = bill.state === 'overdue';
    const dueDate = new Date(bill.due_date).toLocaleDateString();
    const period = `${new Date(bill.window_start).toLocaleDateString()} – ${new Date(bill.coverage_end).toLocaleDateString()}`;
    const amount = `₦${Number(bill.amount_due || 0).toLocaleString()}`;

    const overlay = document.createElement('div');
    overlay.id = 'expiry-warning-modal';
    overlay.style.cssText = `
        position: fixed; top: 0; left: 0; width: 100%; height: 100%;
        background: rgba(0, 0, 0, 0.6); z-index: 10000;
        display: flex; justify-content: center; align-items: center;
    `;

    overlay.innerHTML = `
        <div style="background: var(--card-bg); padding: 30px; border-radius: 12px; width: 420px; max-width: 90%; position: relative; box-shadow: 0 20px 25px -5px rgba(0,0,0,0.3);">
            <button id="close-warning" class="dialog-close" style="position: absolute; top: 15px; right: 15px; background: transparent; border: none; cursor: pointer; padding: 5px;">
                <svg width="20" height="20" fill="none" stroke="var(--text-muted)" stroke-width="2" viewBox="0 0 24 24"><line x1="18" y1="6" x2="6" y2="18"></line><line x1="6" y1="6" x2="18" y2="18"></line></svg>
            </button>
            <div style="text-align: center;">
                <div style="width: 60px; height: 60px; background: ${overdue ? 'var(--danger)' : '#f59e0b'}; border-radius: 50%; display: flex; align-items: center; justify-content: center; margin: 0 auto 20px;">
                    <svg width="30" height="30" fill="none" stroke="white" stroke-width="2" viewBox="0 0 24 24"><path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"></path><line x1="12" y1="9" x2="12" y2="13"></line><line x1="12" y1="17" x2="12.01" y2="17"></line></svg>
                </div>
                <h3 style="color: var(--text); margin: 0 0 15px 0; font-size: 20px;">${overdue ? 'Bill unpaid' : 'Your bill is ready'}</h3>
                <p style="color: var(--text); font-size: 15px; line-height: 1.6; margin-bottom: 25px;">
                    <strong>${amount}</strong> for ${period}.<br><br>
                    ${overdue
                        ? `Payment was due on ${dueDate}. Selling stays paused until the bill is settled.`
                        : `Pay by <strong>${dueDate}</strong>${daysLeft >= 0 ? ` (${daysLeft} day${daysLeft === 1 ? '' : 's'} left)` : ''}.`}
                </p>
                <div style="display: flex; gap: 10px;">
                    <button id="renew-now-btn" class="dialog-btn" style="flex: 1; padding: 12px; background: var(--button-bg); color: white; border: none; border-radius: 8px; cursor: pointer; font-weight: bold; font-size: 15px;">Pay now</button>
                    <button id="later-btn" class="dialog-btn" style="flex: 1; padding: 12px; background: #6b7280; color: white; border: none; border-radius: 8px; cursor: pointer; font-weight: bold; font-size: 15px;">Later</button>
                </div>
            </div>
        </div>
    `;

    document.body.appendChild(overlay);

    document.getElementById('close-warning').addEventListener('click', () => overlay.remove());
    document.getElementById('later-btn').addEventListener('click', () => overlay.remove());
    document.getElementById('renew-now-btn').addEventListener('click', () => {
        overlay.remove();
        navigate('#payments');
    });
    overlay.addEventListener('click', (e) => {
        if (e.target === overlay) overlay.remove();
    });
}

window.addEventListener('hashchange', runRouter);
window.addEventListener('DOMContentLoaded', runRouter);

// The boot path can fail before a view is ever chosen (a cold backend during the
// subscription check), so the entry point needs the same guard as the dispatch.
function runRouter() {
    router().catch((error) => {
        console.error('Router failed:', error);
        const app = document.getElementById('app');
        if (app) app.innerHTML = crashCard();
    });
}

supabase.auth.onAuthStateChange((event, session) => {
    if (event === 'SIGNED_OUT') {
        localStorage.removeItem(DEVICE_KEY);
        try { sessionStorage.removeItem('kuikar:deviceCheck'); } catch { /* ignore */ }
        clearUser();
        navigate('#login');
    }
});
