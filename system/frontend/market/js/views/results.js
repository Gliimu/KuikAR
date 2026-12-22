// results.js
// One page for every list of listings: a search, a category, or both with
// filters. The address carries the state, so a filtered view can be shared.

import { browseListings, PAGE_SIZE } from '../api.js?v=160';
import { listingGrid, loadingGrid, errorBox, readError, emptyBox, safetyStrip, noteBoardResults } from './parts.js?v=160';
import { esc, naira } from '../format.js?v=160';
import { icon } from '../icons.js?v=160';

// What the bar's Filter sheet can set, in the words a buyer would use for each. The chips are
// removable, and each one writes through the same [data-param] switch the sheet uses, so there is
// one set of filters on this board rather than a second row of controls that could disagree.
const KIND_LABELS = { goods: 'Goods only', service: 'Services only' };
const SORT_LABELS = { price_low: 'Price: low to high', price_high: 'Price: high to low' };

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

    const applied = [
        kind && ['kind', KIND_LABELS[kind] || kind],
        state && ['state', `In ${state}`],
        max && ['max', `Up to ${naira(max) || max}`],
        SORT_LABELS[sort] && ['sort', SORT_LABELS[sort]]
    ].filter(Boolean);

    page.innerHTML = `
        <div class="wrap">
            <div class="page-head">
                <h1>${esc(title)}</h1>
                <p class="muted">${esc(scope)} from every shop, ${SORT_LABELS[sort] ? SORT_LABELS[sort].toLowerCase() : 'newest first'}.</p>
            </div>
            ${applied.length ? `
                <div class="now-filters">
                    <span class="now-title">${icon('filter', { class: 'mk-ico-sm' })}Filtered by</span>
                    ${applied.map(([key, label]) => `
                        <button class="now-chip" type="button" data-param="${key}" data-value=""
                                aria-label="Stop filtering by ${esc(label)}">${esc(label)}${icon('x', { class: 'mk-ico-sm' })}</button>`).join('')}
                    <button class="btn btn-sm btn-ghost" type="button" data-clear-filters>Clear all</button>
                </div>` : ''}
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
            // The bar's Filter mark is written here, because this is the only place that knows whether
            // the filters in force brought anything back.
            noteBoardResults(collected.length);
            grid.innerHTML = collected.length
                ? listingGrid(collected)
                : emptyBox('Nothing matches yet',
                    'Try a wider search: fewer filters, a different spelling, or the whole category.',
                    '<button class="btn" type="button" data-clear-filters>Clear the filters</button>', 'search');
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
            grid.innerHTML = errorBox(readError(error, 'These listings could not be loaded.'));
            noteBoardResults(0);
        }
    }

    await load(true);
}
