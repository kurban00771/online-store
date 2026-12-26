(function () {
    'use strict';

    const MAX_QTY = 99;
    const DEFAULT_EMPTY_TEXT = 'Добавьте понравившиеся позиции из меню, чтобы оформить заказ.';

    const pageEl = document.querySelector('#cart-page');
    const formEl = document.querySelector('#order-form');
    if (!pageEl || !formEl || !window.ShopCart) return;

    const loadingEl = document.querySelector('#cart-loading');
    const loadErrorEl = document.querySelector('#cart-load-error');
    const retryBtn = document.querySelector('#cart-retry-btn');
    const emptyEl = document.querySelector('#cart-empty');
    const emptyTextEl = document.querySelector('#cart-empty-text');
    const contentEl = document.querySelector('#cart-content');
    const successEl = document.querySelector('#cart-success');

    const noticeEl = document.querySelector('#cart-notice');
    const noticeTextEl = document.querySelector('#cart-notice-text');
    const noticeCloseBtn = document.querySelector('#cart-notice-close');

    const itemsContainer = document.querySelector('#cart-items');
    const clearBtn = document.querySelector('#cart-clear-btn');
    const summaryCountEl = document.querySelector('#cart-summary-count');
    const summaryTotalEl = document.querySelector('#cart-summary-total');
    const summaryDeliveryNoteEl = document.querySelector('#cart-summary-delivery-note');

    const websiteInput = formEl.querySelector('#order-website');
    const nameInput = formEl.querySelector('#order-name');
    const phoneInput = formEl.querySelector('#order-phone');
    const deliveryRadios = formEl.querySelectorAll('.cart-form__segment-input');
    const addressBlock = formEl.querySelector('#order-address-block');
    const addressInput = formEl.querySelector('#order-address');
    const pickupBlock = formEl.querySelector('#order-pickup-block');
    const commentInput = formEl.querySelector('#order-comment');
    const consentCheckbox = formEl.querySelector('#order-consent');
    const errorEl = formEl.querySelector('#order-error');
    const submitBtn = formEl.querySelector('#order-submit');

    const successIdEl = document.querySelector('#cart-success-id');
    const successTotalEl = document.querySelector('#cart-success-total');

    let cartProducts = [];
    let currentState = 'loading';
    let isSubmitting = false;
    let isOwnCartUpdate = false;
    let clearConfirmTimer = null;

    function escapeHtml(value) {
        return String(value ?? '')
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');
    }

    function formatPackCount(count) {
        const abs = Math.abs(Number(count) || 0);
        const mod100 = abs % 100;
        const mod10 = abs % 10;

        let word = 'упаковок';
        if (mod100 < 11 || mod100 > 19) {
            if (mod10 === 1) word = 'упаковка';
            else if (mod10 >= 2 && mod10 <= 4) word = 'упаковки';
        }
        return abs + ' ' + word;
    }

    function setState(state) {
        currentState = state;
        loadingEl.hidden = state !== 'loading';
        loadErrorEl.hidden = state !== 'error';
        emptyEl.hidden = state !== 'empty';
        contentEl.hidden = state !== 'content';
        successEl.hidden = state !== 'success';
    }

    function showNotice(message) {
        if (!message) {
            noticeEl.hidden = true;
            noticeTextEl.textContent = '';
            return;
        }
        noticeTextEl.textContent = message;
        noticeEl.hidden = false;
    }

    function showFormError(message) {
        if (!message) {
            errorEl.hidden = true;
            errorEl.textContent = '';
            return;
        }
        errorEl.textContent = message;
        errorEl.hidden = false;
    }

    function resetClearConfirm() {
        if (clearConfirmTimer) {
            clearTimeout(clearConfirmTimer);
            clearConfirmTimer = null;
        }
        clearBtn.dataset.confirm = '0';
        clearBtn.textContent = 'Очистить корзину';
        clearBtn.classList.remove('cart__clear-btn--confirm');
    }

    function getDeliveryType() {
        for (let i = 0; i < deliveryRadios.length; i++) {
            if (deliveryRadios[i].checked) return deliveryRadios[i].value;
        }
        return 'delivery';
    }

    function syncDeliveryMode() {
        const isDelivery = getDeliveryType() === 'delivery';
        addressBlock.hidden = !isDelivery;
        pickupBlock.hidden = isDelivery;
        addressInput.required = isDelivery;
        if (summaryDeliveryNoteEl) {
            summaryDeliveryNoteEl.hidden = !isDelivery;
        }
    }

    function updateSubmitState() {
        submitBtn.disabled = !consentCheckbox.checked || isSubmitting;
        submitBtn.textContent = isSubmitting ? 'Отправляем...' : 'Оформить заказ';
    }

    function renderSummary() {
        let totalQty = 0;
        let totalSum = 0;

        for (let i = 0; i < cartProducts.length; i++) {
            const item = cartProducts[i];
            totalQty += item.qty;
            totalSum = Math.round((totalSum + item.sum) * 100) / 100;
        }

        summaryCountEl.textContent = formatPackCount(totalQty);
        summaryTotalEl.textContent = window.ShopCart.formatPrice(totalSum);
    }

    function renderItemsList() {
        const html = cartProducts.map((item) => {
            const safeTitle = escapeHtml(item.title);
            const imgMarkup = item.img
                ? '<img src="/img/products/' + encodeURIComponent(item.img) + '" alt="' + safeTitle + '" class="cart-item__img" decoding="async">'
                : '<span class="cart-item__placeholder" aria-hidden="true"></span>';

            return (
                '<article class="cart-item" data-id="' + item.id + '">' +
                    '<div class="cart-item__media">' + imgMarkup + '</div>' +
                    '<div class="cart-item__info">' +
                        '<h3 class="cart-item__title">' + safeTitle + '</h3>' +
                        '<p class="cart-item__price">' + escapeHtml(window.ShopCart.formatPrice(item.price)) + ' / шт.</p>' +
                    '</div>' +
                    '<div class="cart-item__controls">' +
                        '<div class="cart-item__stepper">' +
                            '<button type="button" class="cart-item__step-btn" data-action="dec" aria-label="Уменьшить количество «' + safeTitle + '»">&minus;</button>' +
                            '<span class="cart-item__qty" aria-live="polite">' + item.qty + '</span>' +
                            '<button type="button" class="cart-item__step-btn" data-action="inc" aria-label="Увеличить количество «' + safeTitle + '»"' + (item.qty >= MAX_QTY ? ' disabled' : '') + '>+</button>' +
                        '</div>' +
                        '<p class="cart-item__sum">' + escapeHtml(window.ShopCart.formatPrice(item.sum)) + '</p>' +
                    '</div>' +
                    '<button type="button" class="cart-item__remove" data-action="remove" aria-label="Удалить «' + safeTitle + '»">' +
                        '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden="true">' +
                            '<path d="M6 6l12 12M18 6L6 18" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>' +
                        '</svg>' +
                    '</button>' +
                '</article>'
            );
        }).join('');

        itemsContainer.innerHTML = html;
        renderSummary();
    }

    function updateItemRowDom(item) {
        const row = itemsContainer.querySelector('.cart-item[data-id="' + item.id + '"]');
        if (!row) {
            renderItemsList();
            return;
        }

        const qtyEl = row.querySelector('.cart-item__qty');
        const sumEl = row.querySelector('.cart-item__sum');
        const incBtn = row.querySelector('.cart-item__step-btn[data-action="inc"]');

        if (qtyEl) qtyEl.textContent = String(item.qty);
        if (sumEl) sumEl.textContent = window.ShopCart.formatPrice(item.sum);
        if (incBtn) incBtn.disabled = item.qty >= MAX_QTY;

        renderSummary();
    }

    function removeItemFromView(id) {
        const idx = cartProducts.findIndex((item) => item.id === id);
        if (idx !== -1) {
            cartProducts.splice(idx, 1);
        }

        const row = itemsContainer.querySelector('.cart-item[data-id="' + id + '"]');
        if (row) row.remove();

        if (cartProducts.length === 0) {
            resetClearConfirm();
            showNotice('');
            showFormError('');
            emptyTextEl.textContent = DEFAULT_EMPTY_TEXT;
            setState('empty');
            return;
        }

        renderSummary();
    }

    async function loadCartPreview(options) {
        const opts = options || {};
        const storedItems = window.ShopCart.getItems();

        if (!storedItems.length) {
            cartProducts = [];
            showNotice('');
            showFormError('');
            emptyTextEl.textContent = DEFAULT_EMPTY_TEXT;
            setState('empty');
            return;
        }

        if (!opts.silent) {
            setState('loading');
        }

        isOwnCartUpdate = true;
        const data = await window.ShopCart.syncPrices();
        isOwnCartUpdate = false;

        if (!data || !Array.isArray(data.items)) {
            if (!opts.silent) {
                setState('error');
            }
            return;
        }

        const removedCount = Array.isArray(data.removedIds) ? data.removedIds.length : 0;

        cartProducts = data.items.map((item) => ({
            id: Number(item.id),
            title: String(item.title || ''),
            img: String(item.img || ''),
            price: Number(item.price),
            qty: Number(item.qty),
            sum: Number(item.sum)
        }));

        if (cartProducts.length === 0) {
            resetClearConfirm();
            showNotice('');
            showFormError('');
            emptyTextEl.textContent = removedCount > 0
                ? 'Выбранные ранее товары сейчас недоступны и были убраны из корзины.'
                : DEFAULT_EMPTY_TEXT;
            setState('empty');
            return;
        }

        if (removedCount > 0) {
            showNotice('Часть товаров стала недоступна и была убрана из корзины. Проверьте обновлённый состав заказа.');
        } else if (!opts.keepNotice) {
            showNotice('');
        }

        if (!opts.keepError) {
            showFormError('');
        }

        renderItemsList();
        syncDeliveryMode();
        updateSubmitState();
        setState('content');
    }

    function handleItemsClick(event) {
        const actionBtn = event.target.closest('[data-action]');
        if (!actionBtn) return;

        const row = actionBtn.closest('.cart-item');
        if (!row) return;

        const id = Number(row.dataset.id);
        const item = cartProducts.find((entry) => entry.id === id);
        if (!item) return;

        const action = actionBtn.dataset.action;
        resetClearConfirm();
        showFormError('');

        if (action === 'remove') {
            isOwnCartUpdate = true;
            window.ShopCart.remove(id);
            isOwnCartUpdate = false;
            removeItemFromView(id);
            return;
        }

        if (action === 'inc') {
            if (item.qty >= MAX_QTY) return;
            item.qty += 1;
            item.sum = Math.round(item.price * item.qty * 100) / 100;
            isOwnCartUpdate = true;
            window.ShopCart.setQty(id, item.qty);
            isOwnCartUpdate = false;
            updateItemRowDom(item);
            return;
        }

        if (action === 'dec') {
            if (item.qty <= 1) {
                isOwnCartUpdate = true;
                window.ShopCart.remove(id);
                isOwnCartUpdate = false;
                removeItemFromView(id);
                return;
            }
            item.qty -= 1;
            item.sum = Math.round(item.price * item.qty * 100) / 100;
            isOwnCartUpdate = true;
            window.ShopCart.setQty(id, item.qty);
            isOwnCartUpdate = false;
            updateItemRowDom(item);
        }
    }

    function handleClearClick() {
        if (clearBtn.dataset.confirm !== '1') {
            clearBtn.dataset.confirm = '1';
            clearBtn.textContent = 'Точно очистить?';
            clearBtn.classList.add('cart__clear-btn--confirm');
            clearConfirmTimer = setTimeout(resetClearConfirm, 4000);
            return;
        }

        resetClearConfirm();
        cartProducts = [];
        isOwnCartUpdate = true;
        window.ShopCart.clear();
        isOwnCartUpdate = false;
        showNotice('');
        showFormError('');
        emptyTextEl.textContent = DEFAULT_EMPTY_TEXT;
        setState('empty');
    }

    function validateForm() {
        const name = nameInput.value.trim();
        if (name.length < 2 || name.length > 80) {
            return { error: 'Укажите имя (от 2 до 80 символов).', field: nameInput };
        }

        const rawPhone = phoneInput.value.trim();
        const phoneDigits = rawPhone.replace(/\D/g, '');
        if (phoneDigits.length < 10 || phoneDigits.length > 15) {
            return { error: 'Укажите корректный номер телефона (минимум 10 цифр).', field: phoneInput };
        }

        const deliveryType = getDeliveryType();
        let address = '';
        if (deliveryType === 'delivery') {
            address = addressInput.value.trim();
            if (address.length < 5 || address.length > 250) {
                return { error: 'Укажите адрес доставки (от 5 до 250 символов).', field: addressInput };
            }
        }

        const comment = commentInput.value.trim();
        if (comment.length > 300) {
            return { error: 'Комментарий не должен превышать 300 символов.', field: commentInput };
        }

        if (!consentCheckbox.checked) {
            return { error: 'Необходимо согласие на обработку персональных данных.', field: consentCheckbox };
        }

        return {
            payload: {
                items: window.ShopCart.getItems(),
                name,
                phone: rawPhone,
                deliveryType,
                address,
                comment,
                consent: true,
                website: websiteInput ? websiteInput.value : ''
            }
        };
    }

    async function handleOrderSubmit(event) {
        event.preventDefault();
        if (isSubmitting) return;

        resetClearConfirm();
        showFormError('');

        const currentItems = window.ShopCart.getItems();
        if (!currentItems.length) {
            emptyTextEl.textContent = DEFAULT_EMPTY_TEXT;
            setState('empty');
            return;
        }

        const validation = validateForm();
        if (validation.error) {
            showFormError(validation.error);
            if (validation.field) validation.field.focus();
            return;
        }

        isSubmitting = true;
        updateSubmitState();

        try {
            const response = await fetch('/api/order', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(validation.payload)
            });

            let data = null;
            try {
                data = await response.json();
            } catch (err) {
                data = null;
            }

            if (response.status === 409) {
                const msg = (data && data.error) || 'Часть товаров в корзине стала недоступна. Проверьте состав заказа.';
                await loadCartPreview({ silent: true, keepError: true });
                if (currentState === 'content') {
                    showFormError(msg);
                }
                return;
            }

            if (!response.ok || !data || data.ok !== true) {
                const msg = (data && data.error) || 'Не удалось оформить заказ. Попробуйте ещё раз или позвоните нам.';
                showFormError(msg);
                return;
            }

            cartProducts = [];
            isOwnCartUpdate = true;
            window.ShopCart.clear();
            isOwnCartUpdate = false;

            formEl.reset();
            syncDeliveryMode();
            showNotice('');
            showFormError('');

            successIdEl.textContent = String(data.orderId);
            successTotalEl.textContent = window.ShopCart.formatPrice(data.total);
            setState('success');
            window.scrollTo({ top: 0, behavior: 'smooth' });
        } catch (err) {
            showFormError('Ошибка соединения с сервером. Проверьте интернет и попробуйте ещё раз.');
        } finally {
            isSubmitting = false;
            updateSubmitState();
        }
    }

    itemsContainer.addEventListener('click', handleItemsClick);
    clearBtn.addEventListener('click', handleClearClick);
    retryBtn.addEventListener('click', () => loadCartPreview());
    noticeCloseBtn.addEventListener('click', () => showNotice(''));
    consentCheckbox.addEventListener('change', () => {
        showFormError('');
        updateSubmitState();
    });

    deliveryRadios.forEach((radio) => {
        radio.addEventListener('change', () => {
            showFormError('');
            syncDeliveryMode();
        });
    });

    formEl.addEventListener('submit', handleOrderSubmit);

    document.addEventListener('click', (event) => {
        if (clearBtn.dataset.confirm === '1' && event.target !== clearBtn) {
            resetClearConfirm();
        }
    });

    window.addEventListener('shop:cart-change', () => {
        if (isOwnCartUpdate || currentState === 'success') return;
        loadCartPreview({ silent: currentState === 'content' });
    });

    window.addEventListener('pageshow', (event) => {
        if (event.persisted) {
            syncDeliveryMode();
            updateSubmitState();
            if (currentState !== 'success') {
                loadCartPreview();
            }
        }
    });

    syncDeliveryMode();
    updateSubmitState();
    loadCartPreview();
})();
