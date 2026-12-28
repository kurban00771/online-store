(function () {
    'use strict';

    const POLL_INTERVAL_MS = 25000;
    const ALERT_TITLE = '(!) Новые заказы — Админка';

    const STATUS_META = {
        new: { label: 'Новый', badgeClass: 'order-badge--new' },
        confirmed: { label: 'Подтверждён', badgeClass: 'order-badge--confirmed' },
        done: { label: 'Выполнен', badgeClass: 'order-badge--done' },
        cancelled: { label: 'Отменён', badgeClass: 'order-badge--cancelled' }
    };

    const NOTIFY_META = {
        sent: { label: 'отправлено', badgeClass: 'order-notify--sent' },
        failed: { label: 'ошибка', badgeClass: 'order-notify--failed' },
        skipped: { label: 'пропущено', badgeClass: 'order-notify--skipped' }
    };

    const filterGroup = document.querySelector('.orders-filter');
    const filterBtns = document.querySelectorAll('.orders-filter__btn');
    const updatedEl = document.querySelector('#orders_updated');
    const refreshBtn = document.querySelector('#orders_refresh');
    const ordersListEl = document.querySelector('#orders_list');

    const overlay = document.querySelector('#modal-overlay');
    const closeBtn = overlay.querySelector('#close-btn');
    const modalTitleEl = overlay.querySelector('#order_modal_title');
    const customerNameEl = overlay.querySelector('#order_customer_name');
    const customerPhoneEl = overlay.querySelector('#order_customer_phone');
    const deliveryInfoEl = overlay.querySelector('#order_delivery_info');
    const commentRowEl = overlay.querySelector('#order_comment_row');
    const commentValEl = overlay.querySelector('#order_delivery_comment');
    const itemsListEl = overlay.querySelector('#order_items_list');
    const totalEl = overlay.querySelector('#order_total');
    const techInfoEl = overlay.querySelector('#order_tech_info');
    const statusSelect = overlay.querySelector('#order_status');
    const deleteBtn = overlay.querySelector('#order_delete');
    const saveBtn = overlay.querySelector('#order_save');

    const baseTitle = document.title;

    const priceFormatter = new Intl.NumberFormat('ru-RU');
    const dateFormatter = new Intl.DateTimeFormat('ru-RU', {
        day: '2-digit',
        month: '2-digit',
        year: '2-digit'
    });
    const fullDateTimeFormatter = new Intl.DateTimeFormat('ru-RU', {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit'
    });
    const timeFormatter = new Intl.DateTimeFormat('ru-RU', {
        hour: '2-digit',
        minute: '2-digit'
    });

    let orders = [];
    let activeFilter = 'all';
    let currentOrderId = null;
    let isModalOpen = false;
    let isModalBusy = false;

    let knownOrderIds = new Set();
    let highlightedIds = new Set();
    let hasLoadedOnce = false;
    let hasUnreadAlert = false;
    let hasPendingRender = false;

    let pollTimerId = null;
    let isPollingStopped = false;
    let isFetching = false;
    let stateVersion = 0;

    filterGroup.addEventListener('click', onFilterClick);
    refreshBtn.addEventListener('click', () => {
        fetchOrders({ manual: true });
    });

    ordersListEl.addEventListener('click', onOrdersListClick);
    ordersListEl.addEventListener('keydown', onOrdersListKeydown);

    saveBtn.addEventListener('click', saveOrderStatus);
    deleteBtn.addEventListener('click', deleteOrder);
    closeBtn.addEventListener('click', closeModal);

    overlay.addEventListener('click', (event) => {
        if (event.target === overlay) {
            closeModal();
        }
    });

    document.addEventListener('keydown', (event) => {
        if (event.key === 'Escape' && isModalOpen) {
            closeModal();
        }
    });

    document.addEventListener('visibilitychange', () => {
        if (isPollingStopped) return;

        if (document.hidden) {
            clearPollTimer();
        } else {
            fetchOrders();
        }
    });

    fetchOrders();

    function clearPollTimer() {
        if (pollTimerId !== null) {
            window.clearTimeout(pollTimerId);
            pollTimerId = null;
        }
    }

    function stopPolling() {
        isPollingStopped = true;
        clearPollTimer();
    }

    function scheduleNextPoll() {
        clearPollTimer();
        if (isPollingStopped || document.hidden) return;

        pollTimerId = window.setTimeout(() => {
            fetchOrders();
        }, POLL_INTERVAL_MS);
    }

    function formatPrice(value) {
        const num = Number(value);
        if (!Number.isFinite(num)) return '0\u00a0₽';
        return `${priceFormatter.format(num)}\u00a0₽`;
    }

    function parseDate(iso) {
        const ts = Date.parse(iso);
        return Number.isFinite(ts) ? new Date(ts) : null;
    }

    function formatDateParts(iso) {
        const date = parseDate(iso);
        if (!date) return { dateStr: '—', timeStr: '' };
        return {
            dateStr: dateFormatter.format(date),
            timeStr: timeFormatter.format(date)
        };
    }

    function formatFullDateTime(iso) {
        const date = parseDate(iso);
        if (!date) return '—';
        return fullDateTimeFormatter.format(date);
    }

    function sanitizeTelHref(phone) {
        const trimmed = String(phone || '').trim();
        const hasPlus = trimmed.startsWith('+');
        const digits = trimmed.replace(/\D/g, '');
        if (!digits) return '';
        return `tel:${hasPlus ? '+' : ''}${digits}`;
    }

    function getStatusMeta(status) {
        return STATUS_META[status] || {
            label: String(status || 'Неизвестно'),
            badgeClass: 'order-badge--cancelled'
        };
    }

    function getNotifyMeta(state) {
        return NOTIFY_META[state] || NOTIFY_META.skipped;
    }

    function updateDocumentTitle() {
        const newCount = orders.filter(el => el.status === 'new').length;
        if (newCount === 0) {
            hasUnreadAlert = false;
        }
        document.title = hasUnreadAlert ? ALERT_TITLE : baseTitle;
    }

    function updateFilterCounts() {
        const counts = {
            all: orders.length,
            new: 0,
            confirmed: 0,
            done: 0,
            cancelled: 0
        };

        for (const order of orders) {
            if (Object.prototype.hasOwnProperty.call(counts, order.status)) {
                counts[order.status] += 1;
            }
        }

        for (const btn of filterBtns) {
            const status = btn.dataset.status;
            const countEl = btn.querySelector('.orders-filter__count');
            if (!countEl) continue;

            const value = counts[status] ?? 0;
            countEl.textContent = String(value);

            if (status === 'new') {
                countEl.classList.toggle('is-alert', value > 0);
            }
        }
    }

    function renderAll() {
        updateFilterCounts();
        renderOrdersList();
    }

    function renderOrdersList() {
        const filtered = activeFilter === 'all'
            ? orders
            : orders.filter(el => el.status === activeFilter);

        if (filtered.length === 0) {
            const emptyText = orders.length === 0
                ? 'Заказов пока нет.'
                : 'В выбранном статусе заказов нет.';
            ordersListEl.innerHTML = `<div class="orders__empty">${escapeHtml(emptyText)}</div>`;
            return;
        }

        let html = '';

        for (const order of filtered) {
            const idNum = Number(order.id);
            const idSafe = escapeHtml(idNum);
            const { dateStr, timeStr } = formatDateParts(order.createdAt);

            const customerName = escapeHtml(order.customer?.name || 'Без имени');
            const rawPhone = String(order.customer?.phone || '');
            const phoneSafe = escapeHtml(rawPhone || '—');
            const telHref = sanitizeTelHref(rawPhone);

            const phoneHtml = telHref
                ? `<a href="${telHref}" class="orders__phone-link">${phoneSafe}</a>`
                : `<span class="orders__phone-text">${phoneSafe}</span>`;

            const isDelivery = order.delivery?.type === 'delivery';
            const deliveryLabel = isDelivery ? 'Доставка' : 'Самовывоз';
            const addressSafe = isDelivery && order.delivery?.address
                ? escapeHtml(order.delivery.address)
                : '';

            const statusMeta = getStatusMeta(order.status);
            const tgMeta = getNotifyMeta(order.notify?.telegram);
            const mailMeta = getNotifyMeta(order.notify?.email);

            const isHighlighted = highlightedIds.has(idNum) && order.status === 'new';
            const rowClasses = isHighlighted
                ? 'main__li orders__row orders__row--new-arrival'
                : 'main__li orders__row';

            html += `
                <div class="${rowClasses}" data-order-id="${idSafe}" tabindex="0" role="button" aria-label="Открыть заказ №${idSafe}">
                    <div class="orders__cell orders__cell--id">#${idSafe}</div>
                    <div class="orders__cell orders__cell--date">
                        <span class="orders__date-main">${escapeHtml(dateStr)}</span>
                        <span class="orders__date-time">${escapeHtml(timeStr)}</span>
                    </div>
                    <div class="orders__cell orders__cell--customer">
                        <span class="orders__customer-name">${customerName}</span>
                        ${phoneHtml}
                    </div>
                    <div class="orders__cell orders__cell--delivery">
                        <span class="orders__delivery-type">${deliveryLabel}</span>
                        ${addressSafe ? `<span class="orders__delivery-addr">${addressSafe}</span>` : ''}
                    </div>
                    <div class="orders__cell orders__cell--total">${escapeHtml(formatPrice(order.total))}</div>
                    <div class="orders__cell orders__cell--status">
                        <span class="order-badge ${statusMeta.badgeClass}">${escapeHtml(statusMeta.label)}</span>
                    </div>
                    <div class="orders__cell orders__cell--notify">
                        <span class="order-notify ${tgMeta.badgeClass}" title="Telegram: ${escapeHtml(tgMeta.label)}">TG</span>
                        <span class="order-notify ${mailMeta.badgeClass}" title="Почта: ${escapeHtml(mailMeta.label)}">Почта</span>
                    </div>
                </div>
            `;
        }

        ordersListEl.innerHTML = html;
    }

    function onFilterClick(event) {
        const btn = event.target.closest('.orders-filter__btn');
        if (!btn) return;

        const nextStatus = btn.dataset.status || 'all';
        if (nextStatus === activeFilter) return;

        activeFilter = nextStatus;

        for (const item of filterBtns) {
            const isCurrent = item === btn;
            item.classList.toggle('is-active', isCurrent);
            item.setAttribute('aria-pressed', isCurrent ? 'true' : 'false');
        }

        renderOrdersList();
    }

    function onOrdersListClick(event) {
        if (isModalBusy) return;

        const telLink = event.target.closest('.orders__phone-link');
        if (telLink) {
            event.stopPropagation();
            return;
        }

        const row = event.target.closest('.orders__row');
        if (!row) return;

        openOrderById(Number(row.dataset.orderId));
    }

    function onOrdersListKeydown(event) {
        if (isModalBusy) return;
        if (event.key !== 'Enter' && event.key !== ' ') return;
        if (event.target.closest('.orders__phone-link')) return;

        const row = event.target.closest('.orders__row');
        if (!row) return;

        event.preventDefault();
        openOrderById(Number(row.dataset.orderId));
    }

    function openOrderById(id) {
        const order = orders.find(el => Number(el.id) === id);
        if (!order) return;

        hasUnreadAlert = false;
        const wasHighlighted = highlightedIds.delete(id);
        updateDocumentTitle();

        if (wasHighlighted) {
            const row = ordersListEl.querySelector(`.orders__row[data-order-id="${id}"]`);
            if (row) row.classList.remove('orders__row--new-arrival');
        }

        currentOrderId = id;
        fillModal(order);
        setModalBusy(false);

        isModalOpen = true;
        overlay.classList.add('is-open');
        document.body.classList.add('no-scroll');
    }

    function fillModal(order) {
        modalTitleEl.textContent = `Заказ №${order.id} от ${formatFullDateTime(order.createdAt)}`;
        customerNameEl.textContent = order.customer?.name || '—';

        const rawPhone = String(order.customer?.phone || '');
        const telHref = sanitizeTelHref(rawPhone);
        if (telHref) {
            customerPhoneEl.innerHTML = `<a href="${telHref}" class="order-modal__phone">${escapeHtml(rawPhone)}</a>`;
        } else {
            customerPhoneEl.textContent = rawPhone || '—';
        }

        if (order.delivery?.type === 'delivery') {
            const addr = order.delivery?.address ? `: ${order.delivery.address}` : '';
            deliveryInfoEl.textContent = `Доставка${addr}`;
        } else {
            deliveryInfoEl.textContent = 'Самовывоз';
        }

        const comment = typeof order.delivery?.comment === 'string' ? order.delivery.comment.trim() : '';
        if (comment) {
            commentValEl.textContent = comment;
            commentRowEl.hidden = false;
        } else {
            commentValEl.textContent = '';
            commentRowEl.hidden = true;
        }

        const items = Array.isArray(order.items) ? order.items : [];
        let itemsHtml = '';
        for (const item of items) {
            const title = escapeHtml(item.title || 'Товар');
            const qty = escapeHtml(item.qty);
            const sum = escapeHtml(formatPrice(item.sum));
            itemsHtml += `
                <li class="order-modal__item">
                    <span class="order-modal__item-name">${title} &times; ${qty}&nbsp;шт.</span>
                    <span class="order-modal__item-sum">${sum}</span>
                </li>
            `;
        }
        itemsListEl.innerHTML = itemsHtml || '<li class="order-modal__item">Позиции отсутствуют</li>';

        totalEl.textContent = formatPrice(order.total);

        const tgMeta = getNotifyMeta(order.notify?.telegram);
        const mailMeta = getNotifyMeta(order.notify?.email);
        const consentAt = order.consent?.at ? formatFullDateTime(order.consent.at) : '—';
        const consentIp = order.consent?.ip ? String(order.consent.ip) : '—';

        techInfoEl.textContent =
            `Telegram: ${tgMeta.label} · Почта: ${mailMeta.label} · Согласие 152-ФЗ: ${consentAt} (IP: ${consentIp})`;

        statusSelect.value = STATUS_META[order.status] ? order.status : 'new';
    }

    function setModalBusy(busy) {
        isModalBusy = busy;
        saveBtn.disabled = busy;
        deleteBtn.disabled = busy;
        statusSelect.disabled = busy;
        closeBtn.disabled = busy;
    }

    function closeModal() {
        if (isModalBusy) return;
        isModalOpen = false;
        currentOrderId = null;
        overlay.classList.remove('is-open');
        document.body.classList.remove('no-scroll');

        if (hasPendingRender) {
            hasPendingRender = false;
            renderAll();
        }
    }

    async function saveOrderStatus() {
        if (isModalBusy || !currentOrderId) return;

        const id = currentOrderId;
        const status = statusSelect.value;

        let keepDisabled = false;
        setModalBusy(true);
        stateVersion += 1;

        try {
            const result = await adminFetch('/edit_order_status', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ id, status })
            });

            if (!result.ok) {
                if (result.redirected) {
                    keepDisabled = true;
                    stopPolling();
                    return;
                }
                alert(result.error || 'Не удалось обновить статус заказа');
                if (result.status === 404) {
                    setModalBusy(false);
                    closeModal();
                    fetchOrders();
                }
                return;
            }

            stateVersion += 1;
            const target = orders.find(el => Number(el.id) === id);
            if (target) {
                target.status = status;
            }
            if (status !== 'new') {
                highlightedIds.delete(id);
            }

            updateDocumentTitle();
            hasPendingRender = false;
            setModalBusy(false);
            closeModal();
            renderAll();
        } finally {
            if (!keepDisabled && isModalBusy) {
                setModalBusy(false);
            }
        }
    }

    async function deleteOrder() {
        if (isModalBusy || !currentOrderId) return;

        const id = currentOrderId;
        const ok = confirm(`Удалить заказ №${id}? Это действие нельзя отменить.`);
        if (!ok) return;

        let keepDisabled = false;
        setModalBusy(true);
        stateVersion += 1;

        try {
            const result = await adminFetch('/delete_order', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ id })
            });

            if (!result.ok) {
                if (result.redirected) {
                    keepDisabled = true;
                    stopPolling();
                    return;
                }
                alert(result.error || 'Не удалось удалить заказ');
                if (result.status === 404) {
                    setModalBusy(false);
                    closeModal();
                    fetchOrders();
                }
                return;
            }

            stateVersion += 1;
            orders = orders.filter(el => Number(el.id) !== id);
            knownOrderIds.delete(id);
            highlightedIds.delete(id);

            updateDocumentTitle();
            hasPendingRender = false;
            setModalBusy(false);
            closeModal();
            renderAll();
        } finally {
            if (!keepDisabled && isModalBusy) {
                setModalBusy(false);
            }
        }
    }

    async function fetchOrders({ manual = false } = {}) {
        if (isPollingStopped || isFetching) return;

        clearPollTimer();
        isFetching = true;

        if (manual) {
            refreshBtn.disabled = true;
            refreshBtn.textContent = 'Обновляем…';
        }

        const reqVersion = stateVersion;

        try {
            const result = await adminFetch('/get_orders');

            if (result.redirected) {
                stopPolling();
                return;
            }

            if (!result.ok) {
                updatedEl.textContent = 'Ошибка обновления';
                if (!hasLoadedOnce) {
                    ordersListEl.innerHTML = `<div class="orders__empty">${escapeHtml(result.error || 'Не удалось загрузить заказы')}</div>`;
                } else if (manual) {
                    alert(result.error || 'Не удалось обновить список заказов');
                }
                return;
            }

            if (reqVersion !== stateVersion) {
                return;
            }

            const nextOrders = Array.isArray(result.data) ? result.data : [];
            const nextIds = new Set(nextOrders.map(el => Number(el.id)));

            if (!hasLoadedOnce) {
                knownOrderIds = nextIds;
                hasLoadedOnce = true;
            } else {
                let arrivedNew = false;

                for (const order of nextOrders) {
                    const idNum = Number(order.id);
                    if (!knownOrderIds.has(idNum) && order.status === 'new') {
                        highlightedIds.add(idNum);
                        arrivedNew = true;
                    }
                }

                if (arrivedNew) {
                    hasUnreadAlert = true;
                }

                knownOrderIds = nextIds;
            }

            for (const id of [...highlightedIds]) {
                const match = nextOrders.find(el => Number(el.id) === id);
                if (!match || match.status !== 'new') {
                    highlightedIds.delete(id);
                }
            }

            orders = nextOrders;
            updateDocumentTitle();
            updatedEl.textContent = `Обновлено в ${timeFormatter.format(new Date())}`;

            if (isModalOpen) {
                hasPendingRender = true;
            } else {
                hasPendingRender = false;
                renderAll();
            }
        } finally {
            isFetching = false;
            if (manual && !isPollingStopped) {
                refreshBtn.disabled = false;
                refreshBtn.textContent = 'Обновить';
            }
            scheduleNextPoll();
        }
    }
})();