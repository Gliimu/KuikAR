// pos.js
import { state } from '../state.js?v=170';
import { getItems, saveSale } from '../api.js?v=170';
import { getSidebar } from '../layouts/sidebar.js?v=170';
import { getTopbar } from '../layouts/topbar.js?v=170';
import { printReceipt } from '../utils/print.js?v=170';
import { supabase } from '../config/supabaseClient.js?v=170';
import { showModal } from '../utils/modal.js?v=170';
import { DEFAULT_LOGO } from '../utils/theme.js?v=170';
import { getFooter } from '../layouts/footer.js?v=170';
import { getItemCategories } from '../utils/categories.js?v=170';

let cart = [];
let currentCategory = 'all';
let allItems = [];
let searchQuery = '';
let categories = [];

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export async function renderPos(container) {
    const user = state.user || { name: 'Guest', role: 'pos_attendant' };
    [allItems, categories] = await Promise.all([getItems(), getItemCategories()]);
    if (currentCategory !== 'all' && !categories.includes(currentCategory)) currentCategory = 'all';
    const categoryOptions = categories.map(name => `
        <div class="dropdown-item${name === currentCategory ? ' active' : ''}" data-cat="${esc(name)}">${esc(name)}</div>
    `).join('');
    
    container.innerHTML = `
        <div class="app-layout">
            <aside class="sidebar">
                ${getSidebar('pos', user.role, state.subscriptionActive)}
            </aside>
            ${getTopbar('Point of Sale')}
            <main class="main-content">
                <div class="pos-layout">
                    
                    <div class="card pos-items-pane">
                        <div class="pos-search-row">
                            <input type="text" id="pos-search" placeholder="Search items or scan a barcode" autocomplete="off" autofocus class="scan-input">

                            <button id="scan-camera-btn" class="icon-btn" title="Scan with camera" style="border: 1px solid var(--border); width: 48px; ${'BarcodeDetector' in window ? '' : 'display: none;'}">
                                <svg width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"></path><circle cx="12" cy="13" r="4"></circle></svg>
                            </button>

                            <div class="pos-filter-dropdown">
                                <button id="filter-toggle-btn" class="icon-btn" title="Filter Categories" style="border: 1px solid var(--border); width: 48px;">
                                    <svg width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><polygon points="22 3 2 3 10 12.46 10 19 14 21 14 12.46 22 3"></polygon></svg>
                                </button>
                                <div id="filter-menu" class="dropdown-menu">
                                    <div class="dropdown-item active" data-cat="all">All Items</div>
                                    ${categoryOptions}
                                </div>
                            </div>
                        </div>
                        <div id="scan-status" class="scan-status"></div>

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


    const searchBox = document.getElementById('pos-search');

    searchBox.addEventListener('input', (e) => {
        searchQuery = e.target.value.trim().toLowerCase();
        renderItems();
    });

    // Barcode guns type the code and press Enter, so Enter means "add what this
    // text points at": an exact barcode first, then an exact item name.
    searchBox.addEventListener('keydown', (e) => {
        if (e.key !== 'Enter') return;
        e.preventDefault();
        handleEntry(e.target.value);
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
        filteredItems = filteredItems.filter(item =>
            item.name.toLowerCase().includes(searchQuery) ||
            String(item.barcode || '').toLowerCase().includes(searchQuery)
        );
    }
    
    if (filteredItems.length === 0) {
        grid.innerHTML = '<p style="color: var(--text-muted); text-align: center;">No items found.</p>';
        return;
    }

    grid.innerHTML = filteredItems.map(item => `
        <div class="pos-item" onclick="window.addToCart('${item.id}')" style="background: var(--card-bg); border: 1px solid var(--border);">
            ${item.image_url ? `<img src="${item.image_url}" alt="img" style="width: 100%; height: 80px; object-fit: contain; background: var(--bg-soft); border-radius: 6px; margin-bottom: 10px;">` : ''}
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

async function handleEntry(raw) {
    const searchBox = document.getElementById('pos-search');
    const code = String(raw || '').trim();
    if (!code) return;
    const wanted = code.toLowerCase();

    const byBarcode = allItems.find(i => i.barcode && String(i.barcode).trim().toLowerCase() === wanted);
    if (byBarcode) {
        searchBox.value = '';
        searchQuery = '';
        renderItems();
        await window.addToCart(byBarcode.id);
        setScanStatus(`Added ${byBarcode.name}`);
        return;
    }

    const byName = allItems.filter(i => i.name.toLowerCase() === wanted);
    if (byName.length === 1) {
        searchBox.value = '';
        searchQuery = '';
        renderItems();
        await window.addToCart(byName[0].id);
        setScanStatus(`Added ${byName[0].name}`);
        return;
    }
    if (byName.length > 1) {
        searchQuery = wanted;
        renderItems();
        setScanStatus(`${byName.length} items are called ${byName[0].name} — tap the one you sold`, true);
        return;
    }

    searchBox.value = '';
    searchQuery = '';
    renderItems();
    setScanStatus(`No item matches ${code}`, true);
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
            <button type="button" id="scanner-cancel" class="btn" style="width: 100%; margin-top: 10px;">Cancel</button>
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
                await handleEntry(value);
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

// A till is passed between people and left unlocked between sales, so nothing is
// recorded until the one ringing it up proves the account is theirs. The password
// goes to the same sign-in call the login page uses — no second copy of it is
// stored anywhere — and a wrong guess leaves the existing session, the cart and the
// sale untouched.
async function confirmCheckout(total) {
    const { data: { session } } = await supabase.auth.getSession();
    const email = session?.user?.email;
    if (!email) {
        await showModal('Your sign-in has ended. Please sign in again before selling.');
        return false;
    }

    return new Promise((resolve) => {
        const existing = document.getElementById('checkout-auth-overlay');
        if (existing) existing.remove();

        const overlay = document.createElement('div');
        overlay.id = 'checkout-auth-overlay';
        overlay.style.cssText = `
            position: fixed; inset: 0; background: rgba(0, 0, 0, 0.5); z-index: 9999;
            display: flex; justify-content: center; align-items: center;
        `;
        overlay.innerHTML = `
            <div style="background: var(--glass-strong); backdrop-filter: blur(24px); border: 1px solid var(--glass-border); padding: 28px; border-radius: 16px; width: 400px; max-width: 90%; box-shadow: var(--shadow-lg); text-align: center;">
                <div style="display: flex; align-items: center; justify-content: center; gap: 10px; margin-bottom: 16px;">
                    <img src="${DEFAULT_LOGO}" style="height: 30px; border-radius: 8px;">
                    <h3 style="color: var(--text); margin: 0; font-size: 18px;">Confirm your password</h3>
                </div>
                <p style="color: var(--text); font-size: 14px; margin-bottom: 18px; line-height: 1.5;">
                    Enter your password to complete this sale of <strong>₦${total.toLocaleString()}</strong>.
                </p>
                <form id="checkout-auth-form" style="text-align: left;">
                    <input type="password" id="checkout-auth-password" class="login-input" placeholder="Your password" autocomplete="off" aria-label="Your password">
                    <p id="checkout-auth-error" style="display: none; color: var(--danger); font-size: 13px; margin: 8px 0 0;"></p>
                    <div style="display: flex; gap: 10px; margin-top: 18px;">
                        <button type="button" id="checkout-auth-cancel" class="dialog-btn dialog-btn--ghost" style="flex: 1; padding: 12px; background: transparent; color: var(--text); border: 1px solid var(--border); border-radius: 10px; cursor: pointer; font-weight: bold; font-size: 15px;">Cancel</button>
                        <button type="submit" id="checkout-auth-ok" class="dialog-btn" style="flex: 1; padding: 12px; background: var(--button-bg); color: white; border: none; border-radius: 10px; cursor: pointer; font-weight: bold; font-size: 15px;">Confirm sale</button>
                    </div>
                </form>
            </div>
        `;
        document.body.appendChild(overlay);

        const box = document.getElementById('checkout-auth-password');
        const okBtn = document.getElementById('checkout-auth-ok');
        const errorEl = document.getElementById('checkout-auth-error');

        const close = (verified) => {
            document.removeEventListener('keydown', onKey);
            overlay.remove();
            resolve(verified);
        };
        const onKey = (e) => { if (e.key === 'Escape') close(false); };
        const showError = (text) => {
            errorEl.textContent = text;
            errorEl.style.display = 'block';
        };

        document.addEventListener('keydown', onKey);
        document.getElementById('checkout-auth-cancel').addEventListener('click', () => close(false));
        overlay.addEventListener('click', (e) => { if (e.target === overlay) close(false); });
        box.focus();

        document.getElementById('checkout-auth-form').addEventListener('submit', async (e) => {
            e.preventDefault();
            if (!box.value) {
                showError('Enter your password.');
                box.focus();
                return;
            }

            okBtn.disabled = true;
            okBtn.innerText = 'Checking...';
            errorEl.style.display = 'none';

            const { error } = await supabase.auth.signInWithPassword({ email, password: box.value });
            if (!error) {
                close(true);
                return;
            }

            okBtn.disabled = false;
            okBtn.innerText = 'Confirm sale';
            if (/invalid login credentials/i.test(error.message || '')) {
                showError('That is not your password. Try again.');
            } else if (/too many requests|rate limit/i.test(error.message || '')) {
                showError('Too many attempts just now. Wait a minute, then try again.');
            } else {
                showError('Could not check your password: ' + error.message);
            }
            box.select();
            box.focus();
        });
    });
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

    const total = cart.reduce((sum, item) => sum + (item.price * item.qty), 0);

    if (!await confirmCheckout(total)) return;

    checkoutBtn.disabled = true;
    checkoutBtn.innerText = 'Processing...';

    try {
        const saved = await saveSale(cart, total, state.user.name, mop, mop === 'Others' ? note : null);
        printReceipt(cart, total, state.user.name, mop, mop === 'Others' ? note : null,
            (saved || [])[0]?.proof_code || null);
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
