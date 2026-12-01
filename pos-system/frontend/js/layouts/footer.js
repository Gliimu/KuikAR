// footer.js
import { state } from '../state.js?v=13';
import { DEFAULT_FOOTER_LINKS } from '../utils/theme.js?v=13';

const FIXED_SLUGS = ['terms', 'privacy', 'support', 'blog', 'training'];

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export function footerHref(slug) {
    return FIXED_SLUGS.includes(slug) ? `#${slug}` : `#page/${slug}`;
}

export function getFooter() {
    // Blog and training now live on each member's profile page.
    const links = (state.footerLinks.length ? state.footerLinks : DEFAULT_FOOTER_LINKS)
        .filter(l => l.slug !== 'blog' && l.slug !== 'training');
    return `
        <footer class="app-footer">
            <nav class="app-footer-links">
                ${links.map(l => `<a href="${esc(footerHref(l.slug))}">${esc(l.title)}</a>`).join('')}
            </nav>
            <p class="app-footer-copy">&copy; ${new Date().getFullYear()} KuikAR. All rights reserved.</p>
        </footer>
    `;
}
