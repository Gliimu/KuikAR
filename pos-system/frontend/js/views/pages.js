// pages.js
// Renders the admin-editable content pages (terms, privacy, support, blog, training).
import { state, clearUser } from '../state.js';
import { getSidebar } from '../layouts/sidebar.js';
import { getFooter } from '../layouts/footer.js';
import { supabase } from '../config/supabaseClient.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export function renderInfoPage(container, { slug, navKey, heading }) {
    return renderPage(container, slug, navKey, heading);
}

async function renderPage(container, slug, navKey, heading) {
    const user = state.user || { name: 'Guest', role: 'manager' };

    let title = heading;
    let content = 'This page has not been written yet.';
    const { data } = await supabase
        .from('platform_pages')
        .select('title, content')
        .eq('slug', slug)
        .maybeSingle();
    if (data) {
        title = data.title || heading;
        content = data.content || content;
    }

    container.innerHTML = `
        <div class="app-layout">
            <aside class="sidebar">
                ${getSidebar(navKey, user.role, state.subscriptionActive)}
            </aside>
            <header class="topbar">
                <h2>${esc(heading)}</h2>
                <div style="display: flex; align-items: center; gap: 15px;">
                    <span>${user.name}</span>
                    <button id="logout-btn" class="icon-btn" title="Logout">
                        <svg width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"></path><polyline points="16 17 21 12 16 7"></polyline><line x1="21" y1="12" x2="9" y2="12"></line></svg>
                    </button>
                </div>
            </header>
            <main class="main-content">
                <div style="background: var(--card-bg); padding: 40px; border-radius: 8px; max-width: 800px; margin: 0 auto;">
                    <h1 style="color: var(--text); margin-bottom: 25px;">${esc(title)}</h1>
                    <div style="color: var(--text); line-height: 1.8; white-space: pre-wrap;">${esc(content)}</div>
                    ${getFooter()}
                </div>
            </main>
        </div>
    `;

    document.getElementById('logout-btn').addEventListener('click', async () => {
        await supabase.auth.signOut();
        clearUser();
        window.location.hash = '#login';
    });
}