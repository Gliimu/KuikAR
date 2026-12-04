// footer.js
import { state } from '../state.js?v=46';
import { DEFAULT_FOOTER_LINKS } from '../utils/theme.js?v=46';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// Info pages live at clean one-segment paths (/terms, /about-kuikar): deeper
// paths would resolve the app's relative assets wrongly. The Worker serves
// index.html for them and the router maps the name back onto the page.
export function footerHref(slug) {
    return `/${String(slug || 'terms').replace(/[^a-z0-9-]/g, '') || 'terms'}`;
}

export function getFooter() {
    // Blog and training now live on each member's profile page.
    const links = (state.footerLinks.length ? state.footerLinks : DEFAULT_FOOTER_LINKS)
        .filter(l => l.slug !== 'blog' && l.slug !== 'training');
    const installed = window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;
    return `
        <footer class="app-footer">
            <nav class="app-footer-links">
                ${links.map(l => `<a href="${esc(footerHref(l.slug))}">${esc(l.title)}</a>`).join('')}
                ${installed ? '' : '<a href="#install-app" id="install-app">Get the app</a>'}
            </nav>
            <p class="app-footer-copy">&copy; ${new Date().getFullYear()} KuikAR. All rights reserved.</p>
        </footer>
    `;
}
