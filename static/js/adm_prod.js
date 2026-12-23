(function () {
    const prodListEl = document.querySelector('#prod_list');
    const nameInput = document.querySelector('#input__name');
    const photoInput = document.querySelector('#input__prod-photo');
    const sendBtn = document.querySelector('#add__prod-btn');
    const prodCat = document.querySelector('#prod_cat');
    const priceInput = document.querySelector('#input__price');
    const descInput = document.querySelector('#input__desc');
    const addCatSelect = document.querySelector('#input__cat');
    const closeBtn = document.querySelector('#close-btn');
    const overlay = document.querySelector('#modal-overlay');
    const deleteBtn = overlay.querySelector('#prod_delete');
    const prodName = overlay.querySelector('#prod_name');
    const prodPrice = overlay.querySelector('#prod_price');
    const prodDesc = overlay.querySelector('#prod_desc');
    const prodImage = overlay.querySelector('#prod_image');
    const prodActive = overlay.querySelector('#prod_active');
    const editBtn = overlay.querySelector('#prod_edit');
    const spanId = overlay.querySelector('#prod_id');

    let currentProdTitle = '';
    let isModalBusy = false;

    deleteBtn.addEventListener('click', deleteProd);

    renderProd();

    prodListEl.addEventListener('click', showModalProd);
    sendBtn.addEventListener('click', addProd);
    editBtn.addEventListener('click', editProd);

    if (closeBtn) {
        closeBtn.addEventListener('click', closeModal);
    }
    if (overlay) {
        overlay.addEventListener('click', (event) => {
            if (event.target === overlay) {
                closeModal();
            }
        });
    }
    document.addEventListener('keydown', (event) => {
        if (event.key === 'Escape' && overlay?.classList.contains('is-open')) {
            closeModal();
        }
    });

    function setModalBusy(busy) {
        isModalBusy = busy;
        editBtn.disabled = busy;
        deleteBtn.disabled = busy;
        if (closeBtn) closeBtn.disabled = busy;
    }

    async function deleteProd() {
        if (isModalBusy) return;

        const id = spanId.textContent.trim();
        if (!id) return;

        const ok = confirm(`Удалить блюдо «${currentProdTitle || id}»? Это действие нельзя отменить.`);
        if (!ok) return;

        let keepDisabled = false;
        setModalBusy(true);

        try {
            const result = await adminFetch('/delete_prod', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ id })
            });

            if (!result.ok) {
                if (result.redirected) {
                    keepDisabled = true;
                    return;
                }
                alert(result.error || 'Не удалось удалить товар');
                return;
            }

            keepDisabled = true;
            alert(result.data.message || 'Товар удалён');
            window.location.reload();
        } finally {
            if (!keepDisabled) {
                setModalBusy(false);
            }
        }
    }

    async function showModalProd(e) {
        if (isModalBusy) return;
        const block = e.target.closest('.main__li');
        if (!block) return;

        const result = await adminFetch('/get_prod');
        if (!result.ok) {
            if (!result.redirected) alert(result.error || 'Не удалось загрузить товар');
            return;
        }

        const prodList = Array.isArray(result.data) ? result.data : [];
        const prod = prodList.find(el => el.id == block.id);
        if (!prod) return;

        currentProdTitle = prod.title;
        spanId.textContent = prod.id;
        prodName.value = prod.title;
        prodPrice.value = prod.price;
        prodDesc.value = prod.desc;
        prodCat.value = prod.categorie;
        prodActive.checked = Boolean(prod.active);
        prodImage.value = '';
        setModalBusy(false);
        overlay.classList.add('is-open');
    }

    function closeModal() {
        if (isModalBusy) return;
        currentProdTitle = '';
        if (overlay) overlay.classList.remove('is-open');
        if (prodImage) prodImage.value = '';
    }

    async function editProd() {
        if (isModalBusy) return;

        const name = prodName.value;
        const photo = prodImage.files[0];
        const active = prodActive.checked;
        const id = spanId.textContent;
        const categorie = prodCat.value;
        const price = prodPrice.value;
        const desc = prodDesc.value;

        const formData = new FormData();
        if (photo) formData.append('photo', photo);
        formData.append('name', name);
        formData.append('active', active);
        formData.append('id', id);
        formData.append('price', price);
        formData.append('desc', desc);
        formData.append('categorie', categorie);

        let keepDisabled = false;
        setModalBusy(true);

        try {
            const result = await adminFetch('/edit_prod', {
                method: 'POST',
                body: formData
            });

            if (!result.ok) {
                if (result.redirected) {
                    keepDisabled = true;
                    return;
                }
                alert(result.error || 'Не удалось изменить товар');
                return;
            }

            keepDisabled = true;
            alert('Товар изменён');
            window.location.reload();
        } finally {
            if (!keepDisabled) {
                setModalBusy(false);
            }
        }
    }

    async function addProd() {
        if (sendBtn.disabled) return;

        const name = nameInput.value;
        const photo = photoInput.files[0];
        if (!photo) {
            return alert('Выберите фото');
        }

        const formData = new FormData();
        formData.append('photo', photo);
        formData.append('name', name);
        formData.append('price', priceInput.value);
        formData.append('desc', descInput.value);
        formData.append('categorie', addCatSelect.value);

        let keepDisabled = false;
        sendBtn.disabled = true;

        try {
            const result = await adminFetch('/add_prod', {
                method: 'POST',
                body: formData
            });

            if (!result.ok) {
                if (result.redirected) {
                    keepDisabled = true;
                    return;
                }
                alert(result.error || 'Не удалось добавить товар');
                return;
            }

            keepDisabled = true;
            alert('Товар добавлен');
            window.location.reload();
        } finally {
            if (!keepDisabled) {
                sendBtn.disabled = false;
            }
        }
    }

    async function renderProd() {
        const [prodRes, catRes] = await Promise.all([
            adminFetch('/get_prod'),
            adminFetch('/get_cat')
        ]);

        if (!prodRes.ok || !catRes.ok) {
            if (!prodRes.redirected && !catRes.redirected) {
                alert(prodRes.error || catRes.error || 'Не удалось загрузить товары');
            }
            return;
        }

        const prodList = Array.isArray(prodRes.data) ? prodRes.data : [];
        const catList = Array.isArray(catRes.data) ? catRes.data : [];
        let html = '';

        for (const el of prodList) {
            const id = escapeHtml(el.id);
            const title = escapeHtml(el.title);
            const price = escapeHtml(el.price);
            const catTitle = escapeHtml(catList.find(c => c.id == el.categorie)?.title || 'Без категории');
            const img = encodeURIComponent(el.img || '');

            html += `
            <div class="main__li" id="${id}">
                <div class="main__id w50">${id}</div>
                <div class="main__img-block w100">
                    <img src="/img/products/${img}" class="main__img">
                </div>
                <div class="main__cat w150">${catTitle}</div>
                <div class="main__name w300">${title}</div>
                <div class="main__price w100">${price}</div>
                <div class="main__active w100">${el.active ? 'Активный' : 'Не активный'}</div>
            </div>
        `;
        }

        prodListEl.innerHTML = html;
    }
})();