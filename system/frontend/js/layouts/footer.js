// footer.js
import { state } from '../state.js?v=176';
import { DEFAULT_FOOTER_LINKS } from '../utils/theme.js?v=176';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// Terms and privacy are the company's, written once at kuikar.com so all nine products can quote
// the same sentence. A page an admin wrote in the console — support, or anything added later —
// stays here, at a clean one-segment path: deeper paths would resolve the app's relative assets
// wrongly, and the Worker serves this shell for anything the folder names do not cover.
const CANONICAL_PAGES = {
    terms: 'https://kuikar.com/terms',
    privacy: 'https://kuikar.com/privacy',
    blog: 'https://blog.kuikar.com'
};

export function footerHref(slug) {
    const key = String(slug || 'terms').replace(/[^a-z0-9-]/g, '') || 'terms';
    return CANONICAL_PAGES[key] || `/${key}`;
}

// These three are not console content — the words are in the repo and every product quotes them — so they are
// painted whatever the Pages table holds. The console adds what an owner wrote: support, or a page made later.
const ALWAYS = [
    { slug: 'terms', title: 'Terms of Usage' },
    { slug: 'privacy', title: 'Privacy Policy' },
    { slug: 'blog', title: 'Blog' }
];

export function getFooter() {
    // Training lives on each member's profile page and the blog is KuikAR's own news at
    // blog.kuikar.com, so neither is printed a second time from whatever the Pages table holds.
    const links = (state.footerLinks.length ? state.footerLinks : DEFAULT_FOOTER_LINKS)
        .filter(l => l.slug !== 'training' && !CANONICAL_PAGES[l.slug]);
    const installed = window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;
    return `
        <footer class="app-footer">
            <nav class="app-footer-links">
                ${[...ALWAYS, ...links].map(l => `<a href="${esc(footerHref(l.slug))}">${esc(l.title)}</a>`).join('')}
                ${installed ? '' : '<a href="#install-app" id="install-app">Get the app</a>'}
            </nav>
            <p class="app-footer-copy">&copy; ${new Date().getFullYear()} KuikAR. All rights reserved.</p>
        </footer>
    `;
}
