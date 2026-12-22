// results.js
// One page for every list of vacancies: a search, a field, or both with filters. The address carries
// the state, so a narrowed board stays a link worth sending to someone.

import { browsePostings, PAGE_SIZE } from '../api.js?v=161';
import { esc, naira } from '../format.js?v=161';
import { icon } from '/market/js/icons.js?v=161';
import { emptyBox, errorBox, loadingRows, postingGrid, readError, safetyStrip, noteBoardResults } from './parts.js?v=161';

// What the bar's Filter sheet can set, in the words a candidate would use. The chips are removable and
// each one writes through the same [data-param] switch the sheet uses, so there is one set of filters
// on this board rather than a second row of controls that could disagree with the first.
const TYPE_LABELS = {
    full_time: 'Full-time only', part_time: 'Part-time only', contract: 'Contract only',
    internship: 'Internship only', temporary: 'Temporary only'
};
const MODE_LABELS = { onsite: 'On-site only', hybrid: 'Hybrid only', remote: 'Remote only' };
const SORT_LABELS = {
    salary_high: 'Pay: high to low', salary_low: 'Pay: low to high', closing: 'Closing soonest first'
};

export async function renderResults(page, { categories, categorySlug, query }) {
    const term = query.get('q') || '';
    const type = query.get('type') || '';
    const mode = query.get('mode') || '';
    const state = query.get('state') || '';
    const min = query.get('min') || '';
    const sort = query.get('sort') || 'newest';
    const category = categories.find(cat => cat.slug === categorySlug);

    // The heading has to say what is actually on the page: a board scoped to one state is not
    // "everything", and a reader who arrived from a shared link needs to see why the list is short.
    const title = term ? `Results for "${term}"`
        : category ? `${category.name} vacancies`
        : state ? `Vacancies in ${state}`
        : 'Every vacancy on the board';
    const scope = `${category ? category.name : term ? 'Vacancies matching your words' : 'Every live vacancy'}${state ? ` in ${state}` : ''}`;

    const applied = [
        type && ['type', TYPE_LABELS[type] || type],
        mode && ['mode', MODE_LABELS[mode] || mode],
        state && ['state', `In ${state}`],
        min && ['min', `${naira(min) || min} a month or more`],
        SORT_LABELS[sort] && ['sort', SORT_LABELS[sort]]
    ].filter(Boolean);

    page.innerHTML = `
        <div class="wrap">
            <div class="page-head">
                <h1>${esc(title)}</h1>
                <p class="muted">${esc(scope)} from every company on the board, ${SORT_LABELS[sort] ? SORT_LABELS[sort].toLowerCase() : 'newest first'}.</p>
            </div>
            ${applied.length ? `
                <div class="now-filters">
                    <span class="now-title">${icon('filter', { class: 'mk-ico-sm' })}Filtered by</span>
                    ${applied.map(([key, label]) => `
                        <button class="now-chip" type="button" data-param="${key}" data-value=""
                                aria-label="Stop filtering by ${esc(label)}">${esc(label)}${icon('x', { class: 'mk-ico-sm' })}</button>`).join('')}
                    <button class="btn btn-sm btn-ghost" type="button" data-clear-filters>Clear all</button>
                </div>` : ''}
            <div id="result-list">${loadingRows(7)}</div>
            <div class="center feed-more" id="result-more"></div>
        </div>`;

    const list = document.getElementById('result-list');
    const more = document.getElementById('result-more');
    const params = { term, categoryId: category?.id, type, mode, state, minSalary: min, sort };

    let collected = [];
    let offset = 0;

    async function load(first) {
        if (first) list.innerHTML = loadingRows(7);
        try {
            const { items, hasMore } = await browsePostings({ ...params, offset });
            collected = first ? items : collected.concat(items);
            // The bar's Filter mark is written here, because this is the only place that knows whether
            // the filters in force brought anything back.
            noteBoardResults(collected.length);
            list.innerHTML = collected.length
                ? postingGrid(collected)
                : emptyBox('Nothing matches yet',
                    'Try a wider search: fewer filters, a different spelling, or the whole field.',
                    '<button class="btn" type="button" data-clear-filters>Clear the filters</button>', 'search');
            more.innerHTML = (hasMore
                ? `<button class="btn" id="load-more" type="button">${icon('chevron-down', { class: 'mk-ico-sm' })}Show ${PAGE_SIZE} more</button>`
                : (collected.length
                    ? `<p class="small muted">That is everything for now — ${collected.length} shown${
                        min ? `, only vacancies paying ${esc(naira(min))} a month or more.</p>`
                            : '.</p>'}`
                    : ''))
                + (collected.length ? safetyStrip() : '');
            if (hasMore) {
                document.getElementById('load-more').addEventListener('click', () => {
                    offset += PAGE_SIZE;
                    load(false);
                });
            }
        } catch (error) {
            list.innerHTML = errorBox(readError(error, 'These vacancies could not be loaded.'));
            noteBoardResults(0);
        }
    }

    await load(true);
}
