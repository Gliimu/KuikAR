// hero-products.js
// Paints the product grid that sits in the landing hero in place of the old phone
// illustration. Reads the same catalogue as the header Products menu.

import { PRODUCTS } from './product-list.js?v=140';

const slot = document.getElementById('hero-products');
if (slot) {
    for (const item of PRODUCTS) {
        const tile = document.createElement('a');
        tile.className = 'hero-product';
        tile.href = item.href;
        const icon = document.createElement('span');
        icon.className = `card-icon ${item.icon}`;
        icon.setAttribute('aria-hidden', 'true');
        icon.innerHTML = item.svg;
        const name = document.createElement('span');
        name.className = 'hero-product-name';
        name.textContent = item.name;
        tile.append(icon, name);
        slot.append(tile);
    }
}
