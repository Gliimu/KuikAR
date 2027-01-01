// products.js
// The till's seat in the one catalogue every KuikAR product reads. The boards open the rest of KuikAR
// from the nine dots in their header; until now the terminal had no such door, so a member standing at
// the till could only reach the other products by remembering an address or going round the account hub.
//
// What a member is offered is not a guess made here. Two reads decide it: /api/pos/links says what the
// business runs on the other boards, and /api/pos/products says what this login itself is on. A person
// who runs the business sees every product; a till-only member sees the till and the boards their own
// name was added to, because that is the whole of what they were given. The account hub is offered to
// every login, since it belongs to the person rather than to the business. The panel offers doors and
// grants nothing — every product still checks the sign-in on its own side.
import { state } from '../state.js?v=180';
import { productOrigin } from '../utils/env.js?v=180';
import { PRODUCTS, productLabel, productMark } from '/landing/product-list.js?v=180';
import { editButton, editHint, orderedProducts } from '/landing/product-order.js?v=180';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/* The dots the other headers already use for the same list, so the thing that says "the rest of KuikAR"
   looks the same on every product. */
const DOTS = '<svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">'
    + [5, 12, 19].flatMap(y => [5, 12, 19].map(x => `<circle cx="${x}" cy="${y}" r="1.85"/>`)).join('')
    + '</svg>';

/* The host label a product answers on, taken from the address written in the catalogue rather than
   repeated here, so a product that moves host moves for the till in the same edit. */
function hostOf(name) {
    const row = PRODUCTS.find((product) => product.name === name);
    return row ? new URL(row.href).hostname.split('.')[0] : '';
}

/* One row per product this login may open, in the order the catalogue prints them. A path is filled
   when the business really has a place on that board, so the door lands on the shop or the company
   instead of on somebody else's page. The account is a product like the rest, so it is listed here
   rather than kept as a separate shelf in the avatar menu — a till member with no account of their own
   simply finds the hub's own sign-in on the other side. */
function openableRows() {
    const access = state.products || {};
    const runs = access.runs === true;
    const places = access.places || [];
    const rows = [['Terminal', '', true], ['Account']];

    if (runs || places.includes('market')) {
        rows.push(['Market', state.marketShop ? `/shop/${state.marketShop}` : '']);
    }
    if (runs || places.includes('jobs')) {
        rows.push(['Job board', state.jobCompany ? `/company/${state.jobCompany}` : '']);
    }
    if (!runs) return rows;

    for (const name of ['Shorten', 'Advertising', 'Payments', 'Delivery', 'Team', 'Earn', 'Nav', 'Record']) {
        rows.push([name]);
    }
    return rows;
}

/* The order belongs to the person, not to this page: landing/product-order.js keeps it in a cookie every
   KuikAR host reads, so a menu arranged on the shop board opens the till's the same way. A product this
   login is not offered is simply absent, and one the catalogue gained after the arrangement was made falls
   to the end rather than disappearing. */
function arranged(rows) {
    const rank = new Map(orderedProducts().map((row, at) => [row.name, at]));
    const at = (name) => (rank.has(name) ? rank.get(name) : rank.size);
    return rows.slice().sort((a, b) => at(a[0]) - at(b[0]));
}

export function productsToggle() {
    return `<button type="button" class="pos-prods-btn" data-pos-products
            aria-expanded="false" aria-controls="pos-products"
            aria-label="KuikAR products" title="KuikAR products">${DOTS}</button>`;
}

// The panel is drawn on every header render from whatever the two reads returned; a member who opens it
// before they have arrived gets the list the moment the next screen paints. Order, naming, the pen and the
// way a tile is dragged all come from the one catalogue the other products read
// (landing/product-order.js), so a menu somebody arranged on any KuikAR host opens this one the same way.
export function productsPanel() {
    const tile = ([name, path = '', current = false]) => {
        const href = current ? '#/pos' : `${productOrigin(hostOf(name))}${path}`;
        return `<a class="pos-prod" href="${esc(href)}" data-product="${esc(name)}"`
            + (current ? ' aria-current="page"' : ' target="_blank" rel="noopener"') + '>'
            + `${productMark(name, 'pos-prod-mark')}<span>${esc(productLabel(name))}</span></a>`;
    };
    return `<div class="pos-prods" id="pos-products" role="group" aria-label="KuikAR products" hidden>
            <div class="pos-prods-head">
                <p class="pos-prods-title">Products</p>
                <span class="pos-prods-acts">
                    ${editButton()}
                    <button type="button" class="pos-prods-close" data-pos-products-close
                            aria-label="Close products menu">
                        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor"
                             stroke-width="2" aria-hidden="true"><line x1="18" y1="6" x2="6" y2="18"></line><line x1="6" y1="6" x2="18" y2="18"></line></svg>
                    </button>
                </span>
            </div>
            ${editHint()}
            <div class="pos-prod-grid">${arranged(openableRows()).map(tile).join('')}</div>
        </div>`;
}
