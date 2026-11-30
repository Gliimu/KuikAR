// pos.js
import { state, clearUser } from '../state.js';
import { getItems, saveSale } from '../api.js';
import { getSidebar } from '../layouts/sidebar.js';
import { printReceipt } from '../utils/print.js';
import { supabase } from '../config/supabaseClient.js';
import { showModal } from '../utils/modal.js';
import { getFooter } from '../layouts/footer.js';

let cart = [];
let currentCategory = 'all'; 
let allItems = [];
let searchQuery = '';

export async function renderPos(container) {
    const user = state.user || { name: 'Guest', role: 'pos_attendant' };
    allItems = await getItems();
    
    container.innerHTML = `
        <div class="app-layout">
            <aside class="sidebar">
                ${getSidebar('pos', user.role, state.subscriptionActive)}
            </aside>
            <header class="topbar">
                <h2>Point of Sale</h2>
                <div class="topbar-user">
                    <span>${user.name}</span>
                    <button id="logout-btn" class="icon-btn" title="Logout">
                        <svg width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"></path><polyline points="16 17 21 12 16 7"></polyline><line x1="21" y1="12" x2="9" y2="12"></line></svg>
                    </button>
                </div>
            </header>
            <main class="main-content">
                <div class="pos-layout">
                    
                    <div class="card pos-items-pane">
                        <div style="display: flex; gap: 10px; margin-bottom: 10px; align-items: center;">
                            <input type="text" id="scan-input" placeholder="Scan barcode, or type a code and press Enter" autocomplete="off" autofocus class="scan-input">
                            <button id="scan-camera-btn" class="icon-btn" title="Scan with camera" style="border: 1px solid var(--border); width: 48px; ${'BarcodeDetector' in window ? '' : 'display: none;'}">
                                <svg width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"></path><circle cx="12" cy="13" r="4"></circle></svg>
                            </button>
                        </div>
                        <div id="scan-status" style="font-size: 13px; margin-bottom: 10px; min-height: 16px;"></div>

                        <div style="display: flex; gap: 10px; margin-bottom: 15px;">
                            <input type="text" id="search-input" placeholder="Search items..." style="flex: 1;">
                            
                            <div class="pos-filter-dropdown">
                                <button id="filter-toggle-btn" class="icon-btn" title="Filter Categories" style="border: 1px solid var(--border); width: 48px;">
                                    <svg width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><polygon points="22 3 2 3 10 12.46 10 19 14 21 14 12.46 22 3"></polygon></svg>
                                </button>
                                <div id="filter-menu" class="dropdown-menu">
                                    <div class="dropdown-item active" data-cat="all">All Items</div>
                                    <div class="dropdown-item" data-cat="food">Food</div>
                                    <div class="dropdown-item" data-cat="drinks">Drinks</div>
                                    <div class="dropdown-item" data-cat="services">Services</div>
                                </div>
                            </div>
                        </div>
                        
                        <div id="pos-grid" class="pos-grid"></div>
                    </div>

                    <div class="card cart-pane">
                        <h3 style="margin-bottom: 20px;">Current Order</h3>
                        <div id="cart-container" class="cart-list" style="flex: 1; overflow-y: auto;"></div>
                        
                        <div class="cart-total">
                            <span>Total:</span>
                            <span>₦<span id="cart-total">0</span></span>
                        </div>

                        <select id="mop-select" class="mop-select">
                            <option value="Transfer">Transfer</option>
                            <option value="Cash">Cash</option>
                            <option value="Card">Card</option>
                            <option value="Others">Others</option>
                        </select>
                        <input type="text" id="mop-note" maxlength="120" placeholder="Add a note for this payment (required for Others)" style="display: none; margin-top: 10px; width: 100%;">

                        <button id="checkout-btn" class="checkout-btn">Check out</button>
                    </div>
                </div>
                ${getFooter()}
            </main>
        </div>
    `;

    document.getElementById('logout-btn').addEventListener('click', async () => {
        await supabase.auth.signOut();
        clearUser();
        window.location.hash = '#login';
    });

    document.getElementById('search-input').addEventListener('input', (e) => {
        searchQuery = e.target.value.toLowerCase();
        renderItems();
    });

    document.getElementById('scan-input').addEventListener('keydown', (e) => {
        if (e.key !== 'Enter') return;
        e.preventDefault();
        handleBarcode(e.target.value);
        e.target.value = '';
    });

    document.getElementById('scan-camera-btn').addEventListener('click', openCameraScanner);

    document.getElementById('filter-toggle-btn').addEventListener('click', () => {
        const menu = document.getElementById('filter-menu');
        menu.style.display = menu.style.display === 'block' ? 'none' : 'block';
    });

    document.querySelectorAll('.dropdown-item').forEach(item => {
        item.addEventListener('click', (e) => {
            document.querySelectorAll('.dropdown-item').forEach(i => i.classList.remove('active'));
            e.target.classList.add('active');
            currentCategory = e.target.dataset.cat;
            document.getElementById('filter-menu').style.display = 'none';
            renderItems();
        });
    });

    document.getElementById('checkout-btn').addEventListener('click', checkout);

    document.getElementById('mop-select').addEventListener('change', (e) => {
        const note = document.getElementById('mop-note');
        const show = e.target.value === 'Others';
        note.style.display = show ? 'block' : 'none';
        if (!show) note.value = '';
    });
    
    renderItems();
    renderCart();
}

function renderItems() {
    const grid = document.getElementById('pos-grid');
    let filteredItems = allItems;
    
    if (currentCategory !== 'all') {
        filteredItems = filteredItems.filter(item => item.category === currentCategory);
    }
    if (searchQuery) {
        filteredItems = filteredItems.filter(item => item.name.toLowerCase().includes(searchQuery));
    }
    
    if (filteredItems.length === 0) {
        grid.innerHTML = '<p style="color: var(--text-muted); text-align: center;">No items found.</p>';
        return;
    }

    grid.innerHTML = filteredItems.map(item => `
        <div class="pos-item" onclick="window.addToCart('${item.id}')" style="background: var(--card-bg); border: 1px solid var(--border);">
            ${item.image_url ? `<img src="${item.image_url}" alt="img" style="width: 100%; height: 80px; object-fit: cover; border-radius: 6px; margin-bottom: 10px;">` : ''}
            <div class="item-name" style="color: var(--text);">${item.name}</div>
            <div class="item-price">₦${item.price.toLocaleString()}</div>
        </div>
    `).join('');
}

window.addToCart = async (itemId) => {
    const item = allItems.find(i => i.id === itemId);
    if (!item) return;

    const existingItem = cart.find(ci => ci.id === itemId);
    if (existingItem) {
        existingItem.qty += 1;
    } else {
        cart.push({ ...item, qty: 1 });
    }
    renderCart();
}

let scanStatusTimer = null;

function setScanStatus(text, isError = false) {
    const el = document.getElementById('scan-status');
    if (!el) return;
    el.textContent = text;
    el.style.color = isError ? 'var(--danger)' : 'var(--success)';
    clearTimeout(scanStatusTimer);
    scanStatusTimer = setTimeout(() => { el.textContent = ''; }, 3000);
}

// USB/Bluetooth scanners act as keyboards: they type the barcode into the
// focused scan box and press Enter.
async function handleBarcode(raw) {
    const code = String(raw || '').trim();
    if (!code) return null;
    const item = allItems.find(i => i.barcode && String(i.barcode).trim() === code);
    if (!item) {
        setScanStatus(`No item uses barcode ${code}`, true);
        return null;
    }
    await window.addToCart(item.id);
    setScanStatus(`Added ${item.name}`);
    return item;
}

async function openCameraScanner() {
    if (!('BarcodeDetector' in window)) {
        return showModal('This browser cannot scan with the camera. A USB or Bluetooth scanner still works: click the scan box and scan.');
    }

    let formats = [];
    try { formats = await window.BarcodeDetector.getSupportedFormats(); } catch (error) { formats = []; }
    const wanted = ['ean_13', 'ean_8', 'upc_a', 'upc_e', 'code_128', 'code_39', 'qr_code'].filter(f => formats.includes(f));
    const detector = wanted.length
        ? new window.BarcodeDetector({ formats: wanted })
        : new window.BarcodeDetector();

    let stream;
    try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
    } catch (error) {
        return showModal('Could not open the camera: ' + error.message);
    }

    const overlay = document.createElement('div');
    overlay.style.cssText = 'position: fixed; inset: 0; background: rgba(0,0,0,0.7); z-index: 9999; display: flex; justify-content: center; align-items: center;';
    overlay.innerHTML = `
        <div style="background: var(--card-bg); padding: 20px; border-radius: 12px; width: 380px; max-width: 92%;">
            <h3 style="margin-bottom: 10px; color: var(--text);">Scan barcode</h3>
            <video id="scanner-video" autoplay playsinline style="width: 100%; border-radius: 8px; background: #000;"></video>
            <p style="color: var(--text-muted); font-size: 13px; margin-top: 10px;">Point the camera at the item's barcode.</p>
            <button id="scanner-cancel" style="width: 100%; margin-top: 10px; background: #6b7280;">Cancel</button>
        </div>
    `;
    document.body.appendChild(overlay);

    const video = document.getElementById('scanner-video');
    video.srcObject = stream;
    video.play().catch(() => {});

    let timer = null;
    const stop = () => {
        if (timer) clearInterval(timer);
        stream.getTracks().forEach(track => track.stop());
        overlay.remove();
    };

    timer = setInterval(async () => {
        if (video.readyState < 2) return;
        try {
            const codes = await detector.detect(video);
            if (codes.length) {
                const value = codes[0].rawValue;
                stop();
                await handleBarcode(value);
            }
        } catch (error) { /* frame not ready */ }
    }, 300);

    document.getElementById('scanner-cancel').addEventListener('click', stop);
    overlay.addEventListener('click', (e) => { if (e.target === overlay) stop(); });
}

function renderCart() {
    const cartContainer = document.getElementById('cart-container');
    const totalElement = document.getElementById('cart-total');
    
    if (cart.length === 0) {
        cartContainer.innerHTML = '<p style="color: var(--text-muted); text-align: center; margin-top: 20px;">No items in cart</p>';
        totalElement.innerText = '0';
        return;
    }

    cartContainer.innerHTML = cart.map(item => `
        <div class="cart-item" style="border-bottom: 1px solid var(--border);">
            <div>
                <div style="font-weight: 500; color: var(--text);">${item.name}</div>
                <div style="font-size: 12px; color: var(--text-muted);">₦${item.price.toLocaleString()} each</div>
            </div>
            <div class="qty-controls">
                <button class="qty-btn" onclick="window.updateQty('${item.id}', -1)" style="border: 1px solid var(--border); background: var(--card-bg); color: var(--text);">-</button>
                <span style="color: var(--text);">${item.qty}</span>
                <button class="qty-btn" onclick="window.updateQty('${item.id}', 1)" style="border: 1px solid var(--border); background: var(--card-bg); color: var(--text);">+</button>
            </div>
            <div style="font-weight: bold; width: 80px; text-align: right; color: var(--text);">₦${(item.price * item.qty).toLocaleString()}</div>
        </div>
    `).join('');

    const total = cart.reduce((sum, item) => sum + (item.price * item.qty), 0);
    totalElement.innerText = total.toLocaleString();
}

window.updateQty = (itemId, change) => {
    const item = cart.find(ci => ci.id === itemId);
    if (!item) return;
    item.qty += change;
    if (item.qty <= 0) {
        cart = cart.filter(ci => ci.id !== itemId);
    }
    renderCart();
}

async function checkout() {
    if (cart.length === 0) {
        await showModal('Cart is empty!');
        return;
    }

    const checkoutBtn = document.getElementById('checkout-btn');
    const mop = document.getElementById('mop-select').value;
    const noteInput = document.getElementById('mop-note');
    const note = noteInput.value.trim();

    if (mop === 'Others' && !note) {
        await showModal('Add a short note saying how this payment was made.');
        noteInput.focus();
        return;
    }

    checkoutBtn.disabled = true;
    checkoutBtn.innerText = 'Processing...';

    const total = cart.reduce((sum, item) => sum + (item.price * item.qty), 0);
    
    try {
        await saveSale(cart, total, state.user.name, mop, mop === 'Others' ? note : null);
        printReceipt(cart, total, state.user.name, mop, mop === 'Others' ? note : null);
        noteInput.value = '';
        noteInput.style.display = 'none';
        document.getElementById('mop-select').value = 'Transfer';
        cart = [];
        renderCart();
    } catch (error) {
        await showModal('Error saving sale: ' + error.message);
    } finally {
        checkoutBtn.disabled = false;
        checkoutBtn.innerText = 'Check out';
    }
}
