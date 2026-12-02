// home.js
// The front page: what is on the board right now, and the way in for a seller.

import { browseListings } from '../api.js?v=18';
import { chips, listingGrid, loadingGrid, errorBox, emptyBox } from './parts.js?v=18';

export async function renderHome(page, { categories }) {
    page.innerHTML = `
        <div class="wrap">
            <div class="page-head">
                <h1>Buy and sell, shop by shop</h1>
                <p class="muted">Independent shops across Nigeria, checked by Kuikar before their doors open.
                    Send an enquiry on any listing and the shop replies to you.</p>
            </div>
            ${chips(categories)}
            <div class="section-head">
                <h2>Fresh on the board</h2>
                <a class="clay-btn clay-btn-sm" href="/search">See everything</a>
            </div>
            <div id="home-grid">${loadingGrid(8)}</div>
            <div class="card" style="margin-top: 34px;">
                <h2>Selling something? Rent space free</h2>
                <p class="muted">Kuikar is filling the marketplace first and charging later, so a shop costs nothing
                    to open today. Tell us who you are, we check you, then you can post goods and services.</p>
                <div class="form-actions">
                    <a class="clay-btn clay-btn-primary" href="/start-selling">Start selling</a>
                    <a class="clay-btn" href="/sign-in">I already have a shop</a>
                </div>
            </div>
        </div>`;

    const target = document.getElementById('home-grid');
    try {
        const { items } = await browseListings({});
        target.innerHTML = items.length
            ? listingGrid(items)
            : emptyBox('The board is being hung', 'No shop has posted a listing yet. Sellers can start today from the button below.',
                '<a class="clay-btn clay-btn-primary" href="/start-selling">Be the first to sell</a>');
    } catch (error) {
        target.innerHTML = errorBox(error.message || 'The listings could not be loaded.');
    }
}
