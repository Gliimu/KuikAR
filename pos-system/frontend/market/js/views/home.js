// home.js
// The front page: what is on the board right now, and the way in for a seller.

import { browseListings } from '../api.js?v=19';
import { chips, listingGrid, loadingGrid, errorBox, emptyBox, safetyStrip } from './parts.js?v=19';
import { icon } from '../icons.js?v=19';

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
                <a class="clay-btn clay-btn-sm" href="/search">${icon('search', { class: 'mk-ico-sm' })}See everything</a>
            </div>
            <div id="home-grid">${loadingGrid(8)}</div>
            <div class="card" style="margin-top: 34px;">
                <h2>Selling something? Rent space free</h2>
                <p class="muted">Kuikar is filling the marketplace first and charging later, so a shop costs nothing
                    to open today. Tell us who you are, we check you, then you can post goods and services.</p>
                <ul class="point-list">
                    <li>${icon('banknote', { class: 'mk-ico-sm' })}<span><strong>No commission on a sale.</strong>
                        The buyer pays you, not us.</span></li>
                    <li>${icon('shield-check', { class: 'mk-ico-sm' })}<span><strong>We check you first.</strong>
                        A shop opens only after Kuikar has seen the details.</span></li>
                    <li>${icon('message-square', { class: 'mk-ico-sm' })}<span><strong>Enquiries land in your dashboard.</strong>
                        Reply on the phone or email the buyer leaves.</span></li>
                    <li>${icon('store', { class: 'mk-ico-sm' })}<span><strong>Your own page.</strong>
                        Every shop gets an address buyers can return to.</span></li>
                </ul>
                <div class="form-actions">
                    <a class="clay-btn clay-btn-primary" href="/start-selling">${icon('plus', { class: 'mk-ico-sm' })}Start selling</a>
                    <a class="clay-btn" href="/sign-in">${icon('user', { class: 'mk-ico-sm' })}I already have a shop</a>
                </div>
            </div>
        </div>`;

    const target = document.getElementById('home-grid');
    try {
        const { items } = await browseListings({});
        target.innerHTML = items.length
            ? listingGrid(items) + safetyStrip()
            : emptyBox('The board is being hung', 'No shop has posted a listing yet. Sellers can start today from the card below.',
                '<a class="clay-btn clay-btn-primary" href="/start-selling">Be the first to sell</a>', 'package');
    } catch (error) {
        target.innerHTML = errorBox(error.message || 'The listings could not be loaded.');
    }
}
