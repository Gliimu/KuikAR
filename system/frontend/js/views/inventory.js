// inventory.js
import { state } from '../state.js?v=152';
import { getSidebar } from '../layouts/sidebar.js?v=152';
import { getTopbar } from '../layouts/topbar.js?v=152';
import { getItems, addItem, deleteItem, updateItem, publishItem } from '../api.js?v=152';
import { supabase } from '../config/supabaseClient.js?v=152';
import { showModal } from '../utils/modal.js?v=152';
import { getFooter } from '../layouts/footer.js?v=152';
import { getItemCategories, withCurrent } from '../utils/categories.js?v=152';

export async function renderInventory(container) {
    const user = state.user || { name: 'Guest', role: 'admin' };
    const [firstItems, categories] = await Promise.all([getItems(), getItemCategories()]);
    let items = firstItems;
    let searchQuery = '';

    const categoryOptions = (list, selected) => list.map(name => `
        <option value="${name}" ${name.toLowerCase() === String(selected || '').toLowerCase() ? 'selected' : ''}>${name}</option>
    `).join('');
    const categorySelect = (id) => `<select id="${id}">${categoryOptions(categories)}</select>`;

    container.innerHTML = `
        <div class="app-layout">
            <aside class="sidebar">
                ${getSidebar('inventory', user.role, state.subscriptionActive)}
            </aside>
            ${getTopbar('Inventory Management')}
            <main class="main-content">
                <div class="two-col">
                    <div class="card" style="height: fit-content;">
                        <h3 style="margin-bottom: 20px;">Add New Item</h3>
                        <form id="add-item-form" style="display: flex; flex-direction: column; gap: 15px;">
                            <input type="text" id="item-name" placeholder="Item Name" required>
                            <input type="number" id="item-price" placeholder="Price (₦)" required>
                            <input type="text" id="item-barcode" placeholder="Barcode (optional)" autocomplete="off">
                            <input type="number" id="item-stock" placeholder="Stock count (optional)" min="0" step="1">
                            ${categorySelect('item-category')}
                            <textarea id="item-online" rows="2" placeholder="One line for the market board (optional)"></textarea>
                            <label style="display: flex; align-items: center; gap: 8px; font-size: 14px; color: var(--text-muted);">
                                <input type="checkbox" id="item-sell-online" style="width: auto;">
                                Sell on KuikAR Market
                            </label>
                            <input type="file" id="item-image" accept="image/*">
                            <button type="submit">Add Item</button>
                        </form>
                    </div>
                    <div class="card">
                        <h3 style="margin-bottom: 20px;">Current Items</h3>
                        <input type="text" id="inv-search" placeholder="Search inventory..." style="width: 100%; margin-bottom: 15px;">
                        <div class="table-wrap">
                            <table class="data-table">
                                <thead>
                                    <tr>
                                        <th>Image</th>
                                        <th>Name</th>
                                        <th>Category</th>
                                        <th>Price</th>
                                        <th style="text-align: right;">Actions</th>
                                    </tr>
                                </thead>
                                <tbody id="inventory-table"></tbody>
                            </table>
                        </div>
                    </div>
                </div>
                ${getFooter()}
            </main>
        </div>

        <div id="edit-modal" style="display:none; position:fixed; top:0; left:0; width:100%; height:100%; background:rgba(0,0,0,0.5); z-index:50; justify-content:center; align-items:center;">
            <div style="background:var(--card-bg); padding:30px; border-radius:12px; width:400px; box-shadow: 0 10px 15px rgba(0,0,0,0.1);">
                <h3 style="margin-bottom:20px; color:var(--primary);">Edit Item</h3>
                <form id="edit-item-form" style="display: flex; flex-direction: column; gap: 15px;">
                    <input type="hidden" id="edit-id">
                    <input type="hidden" id="edit-existing-image">
                    <label style="font-size: 14px; color: var(--text-muted);">Item Name</label>
                    <input type="text" id="edit-name" placeholder="Item Name" required>
                    <label style="font-size: 14px; color: var(--text-muted);">Price (₦)</label>
                    <input type="number" id="edit-price" placeholder="Price" required>
                    <label style="font-size: 14px; color: var(--text-muted);">Barcode</label>
                    <input type="text" id="edit-barcode" placeholder="Scan or type a barcode" autocomplete="off">
                    <label style="font-size: 14px; color: var(--text-muted);">Category</label>
                    <select id="edit-category"></select>
                    <label style="font-size: 14px; color: var(--text-muted);">Stock count (blank = not counted)</label>
                    <input type="number" id="edit-stock" min="0" step="1">
                    <label style="font-size: 14px; color: var(--text-muted);">What the market shows</label>
                    <textarea id="edit-online" rows="2" placeholder="Optional line for the board"></textarea>
                    <label style="display: flex; align-items: center; gap: 8px; font-size: 14px; color: var(--text-muted);">
                        <input type="checkbox" id="edit-sell-online" style="width: auto;">
                        Sell on KuikAR Market
                    </label>
                    <label style="font-size: 14px; color: var(--text-muted);">Change Image (Leave blank to keep current)</label>
                    <input type="file" id="edit-image" accept="image/*">
                    <div style="display:flex; gap:10px; margin-top:10px;">
                        <button type="submit">Save Changes</button>
                        <button type="button" id="cancel-edit">Cancel</button>
                    </div>
                </form>
            </div>
        </div>
    `;


    document.getElementById('cancel-edit').addEventListener('click', () => {
        document.getElementById('edit-modal').style.display = 'none';
    });

    document.getElementById('inv-search').addEventListener('input', (e) => {
        searchQuery = e.target.value.toLowerCase();
        renderTable(items);
    });

    document.getElementById('add-item-form').addEventListener('submit', async (e) => {
        e.preventDefault();
        const name = document.getElementById('item-name').value;
        const price = document.getElementById('item-price').value;
        const category = document.getElementById('item-category').value;
        const barcode = document.getElementById('item-barcode').value.trim();
        const stock = document.getElementById('item-stock').value;
        const online = document.getElementById('item-online').value.trim();
        const sellOnline = document.getElementById('item-sell-online').checked;
        const imageFile = document.getElementById('item-image').files[0];

        try {
            let imageUrl = null;
            if (imageFile) {
                const fileName = `org/${state.organizationId}/${Date.now()}_${imageFile.name}`;
                const { data: uploadData, error: uploadError } = await supabase.storage
                    .from('item_images')
                    .upload(fileName, imageFile);

                if (uploadError) throw uploadError;

                const { data: publicUrlData } = supabase.storage
                    .from('item_images')
                    .getPublicUrl(fileName);

                imageUrl = publicUrlData.publicUrl;
            }

            const saved = await addItem(name, price, category, imageUrl, barcode, {
                stock: stock === '' ? null : Number(stock),
                sell_online: sellOnline,
                online_description: online || null
            });
            if (sellOnline && saved) {
                await publishItem(saved.id, true, online).catch(error =>
                    showModal(`The item was saved, but the market refused it: ${error.message}`));
            }
            items = await getItems();
            renderTable(items);
            e.target.reset();
        } catch (error) {
            await showModal('Error adding item: ' + error.message);
        }
    });

    document.getElementById('edit-item-form').addEventListener('submit', async (e) => {
        e.preventDefault();
        const id = document.getElementById('edit-id').value;
        const name = document.getElementById('edit-name').value;
        const price = document.getElementById('edit-price').value;
        const category = document.getElementById('edit-category').value;
        const barcode = document.getElementById('edit-barcode').value.trim();
        const stock = document.getElementById('edit-stock').value;
        const online = document.getElementById('edit-online').value.trim();
        const sellOnline = document.getElementById('edit-sell-online').checked;
        const imageFile = document.getElementById('edit-image').files[0];
        const existingImage = document.getElementById('edit-existing-image').value;

        try {
            let imageUrl = existingImage;
            
            if (imageFile) {
                const fileName = `org/${state.organizationId}/${Date.now()}_${imageFile.name}`;
                const { data: uploadData, error: uploadError } = await supabase.storage
                    .from('item_images')
                    .upload(fileName, imageFile);

                if (uploadError) throw uploadError;

                const { data: publicUrlData } = supabase.storage
                    .from('item_images')
                    .getPublicUrl(fileName);

                imageUrl = publicUrlData.publicUrl;
            }

            const wasOnline = !!items.find(i => i.id === id)?.sell_online;
            await updateItem(id, name, price, category, imageUrl, barcode, {
                stock: stock === '' ? null : Number(stock),
                sell_online: sellOnline,
                online_description: online || null
            });
            if (sellOnline || wasOnline) {
                await publishItem(id, sellOnline, online).catch(error =>
                    showModal(`The item was saved, but the market refused it: ${error.message}`));
            }
            items = await getItems();
            renderTable(items);
            
            await showModal('Item updated successfully!');
            document.getElementById('edit-modal').style.display = 'none';
        } catch (error) {
            await showModal('Error updating item: ' + error.message);
        }
    });

    function renderTable(itemsArray) {
        const tbody = document.getElementById('inventory-table');
        let filtered = itemsArray;
        if (searchQuery) {
            filtered = itemsArray.filter(item => item.name.toLowerCase().includes(searchQuery));
        }

        if (filtered.length === 0) {
            tbody.innerHTML = '<tr><td colspan="5" style="text-align:center; padding:20px; color:var(--text-muted);">No items found</td></tr>';
            return;
        }
        
        const trashIcon = `<svg width="16" height="16" fill="none" stroke="var(--danger)" stroke-width="2" viewBox="0 0 24 24"><polyline points="3 6 5 6 21 6"></polyline><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path><line x1="10" y1="11" x2="10" y2="17"></line><line x1="14" y1="11" x2="14" y2="17"></line></svg>`;
        const editIcon = `<svg width="16" height="16" fill="none" stroke="var(--primary)" stroke-width="2" viewBox="0 0 24 24"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"></path><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"></path></svg>`;
        // The tag is green when the item already sits on the market board, so the
        // same button marks a stock row for sale and takes it back off.
        const tagIcon = (on) => `<svg width="16" height="16" fill="none" stroke="${on ? 'var(--success)' : 'var(--text-muted)'}" stroke-width="2" viewBox="0 0 24 24"><path d="M20.6 13.4L12 22l-9-9V4a1 1 0 0 1 1-1h8z"></path><circle cx="8.5" cy="8.5" r="1.5"></circle></svg>`;
        
        tbody.innerHTML = filtered.map(item => `
            <tr style="border-bottom: 1px solid var(--border);">
                <td style="padding: 10px;">
                    ${item.image_url ? `<img src="${item.image_url}" alt="img" style="width: 40px; height: 40px; object-fit: contain; background: var(--bg-soft); border-radius: 4px;">` : '<span style="color:var(--text-muted)">No img</span>'}
                </td>
                <td style="padding: 10px; color: var(--text);">
                    ${item.name}
                    ${item.barcode ? `<div style="font-size: 11px; color: var(--text-muted);">${item.barcode}</div>` : ''}
                    ${item.sell_online ? '<div style="font-size: 11px; color: var(--success);">On the market</div>' : ''}
                </td>
                <td style="padding: 10px; color: var(--text); text-transform: capitalize;">${item.category}</td>
                <td style="padding: 10px; color: var(--text);">₦${item.price.toLocaleString()}
                    <div style="font-size: 11px; color: var(--text-muted);">${item.stock === null || item.stock === undefined ? 'Stock not counted' : `${item.stock} in stock`}</div>
                </td>
                <td style="padding: 10px; text-align: right; white-space: nowrap;">
                    <button class="icon-btn market-btn" data-id="${item.id}" title="${item.sell_online ? 'Take off the market board' : 'Sell this on KuikAR Market'}" aria-label="${item.sell_online ? 'Take off the market board' : 'Sell this on KuikAR Market'}" style="display: inline-flex; vertical-align: middle; margin-right: 5px;">${tagIcon(item.sell_online)}</button>
                    <button class="icon-btn edit-btn" data-id="${item.id}" title="Edit" style="display: inline-flex; vertical-align: middle; margin-right: 5px;">${editIcon}</button>
                    <button class="icon-btn delete-btn" data-id="${item.id}" title="Delete" style="display: inline-flex; vertical-align: middle;">${trashIcon}</button>
                </td>
            </tr>
        `).join('');

        document.querySelectorAll('.market-btn').forEach(btn => {
            btn.addEventListener('click', async (e) => {
                const id = e.currentTarget.dataset.id;
                const item = items.find(i => i.id === id);
                if (!item) return;
                const goingOnline = !item.sell_online;
                e.currentTarget.disabled = true;
                try {
                    // One tap, and the server says why not if the board is not open to
                    // this business yet — no shop, no approval, an identity check owed.
                    await publishItem(id, goingOnline, item.online_description || '');
                    items = await getItems();
                    renderTable(items);
                } catch (error) {
                    await showModal(error.message);
                    e.currentTarget.disabled = false;
                }
            });
        });

        document.querySelectorAll('.delete-btn').forEach(btn => {
            btn.addEventListener('click', async (e) => {
                const id = e.currentTarget.dataset.id;
                await deleteItem(id);
                items = await getItems();
                renderTable(items);
            });
        });

        document.querySelectorAll('.edit-btn').forEach(btn => {
            btn.addEventListener('click', (e) => {
                const id = e.currentTarget.dataset.id;
                const item = items.find(i => i.id === id);
                
                document.getElementById('edit-id').value = item.id;
                document.getElementById('edit-name').value = item.name;
                document.getElementById('edit-price').value = item.price;
                const editCategory = document.getElementById('edit-category');
                editCategory.innerHTML = categoryOptions(withCurrent(categories, item.category), item.category);
                editCategory.value = item.category;
                document.getElementById('edit-barcode').value = item.barcode || '';
                document.getElementById('edit-stock').value = item.stock ?? '';
                document.getElementById('edit-online').value = item.online_description || '';
                document.getElementById('edit-sell-online').checked = !!item.sell_online;
                document.getElementById('edit-existing-image').value = item.image_url || '';
                document.getElementById('edit-image').value = '';
                
                document.getElementById('edit-modal').style.display = 'flex';
            });
        });
    }

    renderTable(items);
}
