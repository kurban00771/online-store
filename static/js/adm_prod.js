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

    async function deleteProd() {
        const id = spanId.textContent.trim();
        if (!id) return;

        const ok = confirm(`Удалить блюдо «${currentProdTitle || id}»? Это действие нельзя отменить.`);
        if (!ok) return;

        const result = await adminFetch('/delete_prod', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ id })
        });

        if (!result.ok) {
            if (!result.redirected) alert(result.error || 'Не удалось удалить товар');
            return;
        }

        alert(result.data.message || 'Товар удалён');
        window.location.reload();
    }

    async function showModalProd(e) {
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
        overlay.classList.add('is-open');
    }

    function closeModal() {
        currentProdTitle = '';
        if (overlay) overlay.classList.remove('is-open');
        if (prodImage) prodImage.value = '';
    }

    async function editProd() {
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

        const result = await adminFetch('/edit_prod', {
            method: 'POST',
            body: formData
        });

        if (!result.ok) {
            if (!result.redirected) alert(result.error || 'Не удалось изменить товар');
            return;
        }

        alert('Товар изменён');
        window.location.reload();
    }

    async function addProd() {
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

        const result = await adminFetch('/add_prod', {
            method: 'POST',
            body: formData
        });

        if (!result.ok) {
            if (!result.redirected) alert(result.error || 'Не удалось добавить товар');
            return;
        }

        alert('Товар добавлен');
        window.location.reload();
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