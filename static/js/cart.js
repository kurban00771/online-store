(function () {
    'use strict';

    const STORAGE_KEY = 'shop_cart';
    const PRICE_CACHE_KEY = 'shop_cart_prices';
    const MAX_QTY = 99;

    let memoryItems = [];
    let priceMap = readPriceCache();

    function cloneItems(items) {
        return items.map((item) => ({ id: item.id, qty: item.qty }));
    }

    function normalizeItems(raw) {
        if (!Array.isArray(raw)) return [];

        const byId = new Map();
        for (let i = 0; i < raw.length; i++) {
            const entry = raw[i];
            if (!entry || typeof entry !== 'object') continue;

            const id = Number(entry.id);
            const qty = Number(entry.qty);
            if (!Number.isInteger(id) || id <= 0) continue;
            if (!Number.isInteger(qty) || qty <= 0) continue;

            const prev = byId.get(id) || 0;
            byId.set(id, Math.min(MAX_QTY, prev + qty));
        }

        const result = [];
        byId.forEach((qty, id) => {
            result.push({ id, qty });
        });
        return result;
    }

    function readItems() {
        try {
            const raw = window.localStorage.getItem(STORAGE_KEY);
            if (!raw) {
                memoryItems = [];
                return [];
            }
            const parsed = JSON.parse(raw);
            memoryItems = normalizeItems(parsed);
            return cloneItems(memoryItems);
        } catch (err) {
            return cloneItems(memoryItems);
        }
    }

    function writeItems(items) {
        const normalized = normalizeItems(items);
        memoryItems = normalized;

        try {
            window.localStorage.setItem(STORAGE_KEY, JSON.stringify(normalized));
        } catch (err) {
            // Хранилище недоступно — работаем с состоянием в памяти
        }

        return cloneItems(normalized);
    }

    function readPriceCache() {
        const map = {};
        try {
            const raw = window.sessionStorage.getItem(PRICE_CACHE_KEY);
            if (!raw) return map;
            const parsed = JSON.parse(raw);
            if (parsed && typeof parsed === 'object') {
                Object.keys(parsed).forEach((key) => {
                    const id = Number(key);
                    const price = Number(parsed[key]);
                    if (Number.isInteger(id) && id > 0 && Number.isFinite(price) && price >= 0) {
                        map[id] = price;
                    }
                });
            }
        } catch (err) {
            // Игнорируем недоступный sessionStorage
        }
        return map;
    }

    function writePriceCache() {
        try {
            window.sessionStorage.setItem(PRICE_CACHE_KEY, JSON.stringify(priceMap));
        } catch (err) {
            // Игнорируем недоступный sessionStorage
        }
    }

    function collectDomPrices() {
        const controls = document.querySelectorAll('.catalog__cart-controls[data-product-id][data-product-price]');
        let updated = false;

        controls.forEach((el) => {
            const id = Number(el.dataset.productId);
            const price = Number(el.dataset.productPrice);
            if (Number.isInteger(id) && id > 0 && Number.isFinite(price) && price >= 0) {
                if (priceMap[id] !== price) {
                    priceMap[id] = price;
                    updated = true;
                }
            }
        });

        if (updated) {
            writePriceCache();
        }
    }

    function formatPrice(num) {
        const value = Number(num);
        const safe = Number.isFinite(value) ? Math.round(value) : 0;
        return safe.toString().replace(/\B(?=(\d{3})+(?!\d))/g, '\u00A0') + '\u00A0₽';
    }

    function getItems() {
        return readItems();
    }

    function getQty(id) {
        const numId = Number(id);
        if (!Number.isInteger(numId) || numId <= 0) return 0;

        const items = readItems();
        for (let i = 0; i < items.length; i++) {
            if (items[i].id === numId) return items[i].qty;
        }
        return 0;
    }

    function getTotalCount(items) {
        const list = Array.isArray(items) ? items : readItems();
        let count = 0;
        for (let i = 0; i < list.length; i++) {
            count += list[i].qty;
        }
        return count;
    }

    function calculateTotal(items) {
        if (!items.length) return 0;

        let total = 0;
        for (let i = 0; i < items.length; i++) {
            const price = priceMap[items[i].id];
            if (typeof price !== 'number' || !Number.isFinite(price)) {
                return null;
            }
            total += price * items[i].qty;
        }
        return Math.round(total);
    }

    function renderCards(items) {
        const controls = document.querySelectorAll('.catalog__cart-controls[data-product-id]');
        if (!controls.length) return;

        const qtyById = new Map();
        for (let i = 0; i < items.length; i++) {
            qtyById.set(items[i].id, items[i].qty);
        }

        controls.forEach((box) => {
            const id = Number(box.dataset.productId);
            const qty = qtyById.get(id) || 0;
            const addBtn = box.querySelector('.catalog__add-btn');
            const stepper = box.querySelector('.catalog__stepper');
            const qtyEl = box.querySelector('.catalog__qty');
            const incBtn = box.querySelector('.catalog__stepper-btn[data-action="inc"]');

            if (!addBtn || !stepper || !qtyEl) return;

            if (qty > 0) {
                addBtn.hidden = true;
                stepper.hidden = false;
                qtyEl.textContent = String(qty);
                if (incBtn) incBtn.disabled = qty >= MAX_QTY;
            } else {
                addBtn.hidden = false;
                stepper.hidden = true;
                qtyEl.textContent = '1';
                if (incBtn) incBtn.disabled = false;
            }
        });
    }

    function renderHeaderCart(totalCount) {
        const links = document.querySelectorAll('.header__cart');
        links.forEach((link) => {
            const badge = link.querySelector('.header__cart-badge');
            const hasItems = totalCount > 0;

            link.classList.toggle('header__cart--has-items', hasItems);
            link.setAttribute('aria-label', hasItems ? 'Корзина, товаров: ' + totalCount : 'Корзина');

            if (badge) {
                badge.textContent = String(totalCount);
                badge.hidden = !hasItems;
            }
        });
    }

    function renderPill(items, totalCount) {
        const pill = document.querySelector('#cart-pill');
        if (!pill) return;

        if (totalCount <= 0) {
            pill.hidden = true;
            return;
        }

        const countEl = pill.querySelector('.cart-pill__count');
        const priceSepEl = pill.querySelector('.cart-pill__sep--price');
        const totalEl = pill.querySelector('.cart-pill__total');
        const total = calculateTotal(items);

        pill.hidden = false;
        if (countEl) countEl.textContent = String(totalCount);

        if (total !== null) {
            const formatted = formatPrice(total);
            if (priceSepEl) priceSepEl.hidden = false;
            if (totalEl) {
                totalEl.textContent = formatted;
                totalEl.hidden = false;
            }
            pill.setAttribute('aria-label', 'Корзина: ' + totalCount + ' шт., ' + formatted);
        } else {
            if (priceSepEl) priceSepEl.hidden = true;
            if (totalEl) totalEl.hidden = true;
            pill.setAttribute('aria-label', 'Корзина: ' + totalCount + ' шт.');
        }
    }

    function renderAll(items) {
        const current = Array.isArray(items) ? items : readItems();
        const totalCount = getTotalCount(current);
        renderCards(current);
        renderHeaderCart(totalCount);
        renderPill(current, totalCount);
    }

    function emitChange(items) {
        const snapshot = cloneItems(items);
        window.dispatchEvent(
            new CustomEvent('shop:cart-change', {
                detail: {
                    items: snapshot,
                    totalCount: getTotalCount(snapshot),
                    total: calculateTotal(snapshot)
                }
            })
        );
    }

    function setQty(id, qty) {
        const numId = Number(id);
        if (!Number.isInteger(numId) || numId <= 0) return;

        const nextQty = Math.min(MAX_QTY, Math.floor(Number(qty) || 0));
        const items = readItems();
        const idx = items.findIndex((item) => item.id === numId);

        if (nextQty <= 0) {
            if (idx === -1) return;
            items.splice(idx, 1);
        } else if (idx === -1) {
            items.push({ id: numId, qty: nextQty });
        } else {
            if (items[idx].qty === nextQty) return;
            items[idx].qty = nextQty;
        }

        const saved = writeItems(items);
        renderAll(saved);
        emitChange(saved);
    }

    function increment(id) {
        setQty(id, getQty(id) + 1);
    }

    function decrement(id) {
        setQty(id, getQty(id) - 1);
    }

    function remove(id) {
        setQty(id, 0);
    }

    function clear() {
        const saved = writeItems([]);
        renderAll(saved);
        emitChange(saved);
    }

    async function syncPrices() {
        const items = readItems();
        if (!items.length) {
            renderAll(items);
            return { items: [], total: 0, removedIds: [] };
        }

        try {
            const response = await fetch('/api/cart/preview', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ items })
            });

            if (!response.ok) return null;

            const data = await response.json();
            if (!data || !Array.isArray(data.items)) return null;

            data.items.forEach((item) => {
                const id = Number(item.id);
                const price = Number(item.price);
                if (Number.isInteger(id) && id > 0 && Number.isFinite(price) && price >= 0) {
                    priceMap[id] = price;
                }
            });
            writePriceCache();

            let changed = false;
            let current = readItems();

            if (Array.isArray(data.removedIds) && data.removedIds.length > 0) {
                const removedSet = new Set(data.removedIds.map(Number));
                const filtered = current.filter((item) => !removedSet.has(item.id));
                if (filtered.length !== current.length) {
                    current = writeItems(filtered);
                    changed = true;
                }
            }

            renderAll(current);
            if (changed) {
                emitChange(current);
            }

            return data;
        } catch (err) {
            return null;
        }
    }

    function bindCatalogGrid() {
        const grid = document.querySelector('.catalog__grid');
        if (!grid) return;

        grid.addEventListener('click', (event) => {
            const addBtn = event.target.closest('.catalog__add-btn');
            const stepBtn = event.target.closest('.catalog__stepper-btn');
            if (!addBtn && !stepBtn) return;

            const controls = event.target.closest('.catalog__cart-controls');
            if (!controls) return;

            const id = Number(controls.dataset.productId);
            const price = Number(controls.dataset.productPrice);
            if (Number.isInteger(id) && id > 0 && Number.isFinite(price) && price >= 0) {
                if (priceMap[id] !== price) {
                    priceMap[id] = price;
                    writePriceCache();
                }
            }

            if (addBtn) {
                increment(id);
                return;
            }

            const action = stepBtn.dataset.action;
            if (action === 'inc') {
                increment(id);
            } else if (action === 'dec') {
                decrement(id);
            }
        });
    }

    function init() {
        collectDomPrices();
        bindCatalogGrid();

        const initialItems = readItems();
        renderAll(initialItems);

        if (initialItems.length > 0 && !document.querySelector('#cart-page')) {
            syncPrices();
        }
    }

    window.addEventListener('storage', (event) => {
        if (event.key !== STORAGE_KEY && event.key !== null) return;

        const items = readItems();
        renderAll(items);
        emitChange(items);

        if (items.length > 0 && calculateTotal(items) === null) {
            syncPrices();
        }
    });

    window.ShopCart = {
        getItems,
        getQty,
        getTotalCount,
        setQty,
        increment,
        decrement,
        remove,
        clear,
        formatPrice,
        syncPrices
    };

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init);
    } else {
        init();
    }
})();