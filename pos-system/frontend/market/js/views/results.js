// results.js
// One page for every list of listings: a search, a category, or both with
// filters. The address carries the state, so a filtered view can be shared.

import { browseListings, PAGE_SIZE } from '../api.js?v=34';
import { go } from '../nav.js?v=34';
import { listingGrid, loadingGrid, errorBox, emptyBox, safetyStrip } from './parts.js?v=34';
import { esc, NIGERIAN_STATES } from '../format.js?v=34';
import { setRegion } from '../prefs.js?v=34';
import { icon } from '../icons.js?v=34';

export async function renderResults(page, { categories, categorySlug, query }) {
    const term = query.get('q') || '';
    const kind = query.get('kind') || '';
    const state = query.get('state') || '';
    const max = query.get('max') || '';
    const sort = query.get('sort') || 'newest';
    const category = categories.find(cat => cat.slug === categorySlug);

    // The heading has to say what is actually on the page: a board scoped to one state is not
    // "everything", and a reader who arrived from a shared link needs to see why the list is short.
    const title = term ? `Results for "${term}"`
        : category ? category.name
        : state ? `Listings in ${state}`
        : 'Everything on the board';
    const scope = `${category ? category.name : term ? 'Live listings matching your words' : 'Every live listing'}${state ? ` in ${state}` : ''}`;

    page.innerHTML = `
        <div class="wrap">
            <div class="page-head">
                <h1>${esc(title)}</h1>
                <p class="muted">${esc(scope)} from every shop, newest first.</p>
            </div>
            <form class="filters" id="result-filters" autocomplete="off">
                <label class="field">Kind
                    <select class="input" name="kind">
                        <option value="">Goods and services</option>
                        <option value="goods"${kind === 'goods' ? ' selected' : ''}>Goods only</option>
                        <option value="service"${kind === 'service' ? ' selected' : ''}>Services only</option>
                    </select>
                </label>
                <label class="field">State
                    <select class="input" name="state">
                        <option value="">Anywhere</option>
                        ${NIGERIAN_STATES.map(s => `<option value="${esc(s)}"${s === state ? ' selected' : ''}>${esc(s)}</option>`).join('')}
                    </select>
                </label>
                <label class="field">Max price (₦)
                    <input class="input" type="number" min="0" step="500" name="max" value="${esc(max)}" placeholder="No limit">
                </label>
                <label class="field">Sort by
                    <select class="input" name="sort">
                        <option value="newest"${sort === 'newest' ? ' selected' : ''}>Newest</option>
                        <option value="price_low"${sort === 'price_low' ? ' selected' : ''}>Price: low to high</option>
                        <option value="price_high"${sort === 'price_high' ? ' selected' : ''}>Price: high to low</option>
                    </select>
                </label>
            </form>
            <div id="result-grid">${loadingGrid(9)}</div>
            <div class="center feed-more" id="result-more"></div>
        </div>`;

    const grid = document.getElementById('result-grid');
    const more = document.getElementById('result-more');
    const params = { term, categoryId: category?.id, kind, state, maxPrice: max, sort };

    let collected = [];
    let offset = 0;

    async function load(first) {
        if (first) grid.innerHTML = loadingGrid(9);
        try {
            const { items, hasMore } = await browseListings({ ...params, offset });
            collected = first ? items : collected.concat(items);
            grid.innerHTML = collected.length
                ? listingGrid(collected)
                : emptyBox('Nothing matches yet',
                    'Try a wider search: fewer filters, a different spelling, or the whole category.',
                    '<a class="btn" href="/search">Clear the filters</a>', 'search');
            more.innerHTML = (hasMore
                ? `<button class="btn" id="load-more" type="button">${icon('chevron-down', { class: 'mk-ico-sm' })}Show 24 more</button>`
                : (collected.length ? '<p class="small muted">That is everything for now.</p>' : ''))
                + (collected.length ? safetyStrip() : '');
            if (hasMore) {
                document.getElementById('load-more').addEventListener('click', () => {
                    offset += PAGE_SIZE;
                    load(false);
                });
            }
        } catch (error) {
            grid.innerHTML = errorBox(error.message || 'These listings could not be loaded.');
        }
    }

    await load(true);

    // A filter change rewrites the address, so the page stays shareable. The state is the one
    // filter the bar also carries, so it is saved as the buyer's area as well: the two
    // controls must never disagree about what "the board" means.
    document.getElementById('result-filters').addEventListener('change', event => {
        const next = new URLSearchParams();
        if (term) next.set('q', term);
        for (const [key, value] of new FormData(event.target.form)) {
            if (value) next.set(key, value);
        }
        setRegion(next.get('state') || '');
        const search = next.toString();
        const base = categorySlug ? `/c/${categorySlug}` : '/search';
        go(`${base}${search ? '?' + search : ''}`);
    });
}
