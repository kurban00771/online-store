(function () {
    const catListEl = document.querySelector('#cat_list');
    const nameInput = document.querySelector('#input__cat');
    const photoInput = document.querySelector('#input__cat-photo');
    const sendBtn = document.querySelector('#add__cat-btn');
    const closeBtn = document.querySelector('#close-btn');
    const overlay = document.querySelector('#modal-overlay');
    const deleteBtn = overlay.querySelector('#cat_delete');
    const catName = overlay.querySelector('#cat_name');
    const catImage = overlay.querySelector('#cat_image');
    const catActive = overlay.querySelector('#cat_active');
    const editBtn = overlay.querySelector('#cat__edit');
    const spanId = overlay.querySelector('#cat_id');

    let currentCatTitle = '';
    let isModalBusy = false;

    renderCat();

    catListEl.addEventListener('click', showModalCat);
    sendBtn.addEventListener('click', addCat);
    editBtn.addEventListener('click', editCat);
    deleteBtn.addEventListener('click', deleteCat);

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

    async function showModalCat(e) {
        if (isModalBusy) return;
        const block = e.target.closest('.main__li');
        if (!block) return;

        const result = await adminFetch('/get_cat');
        if (!result.ok) {
            if (!result.redirected) alert(result.error || 'Не удалось загрузить категорию');
            return;
        }

        const list = Array.isArray(result.data) ? result.data : [];
        const cat = list.find(el => el.id == block.id);
        if (!cat) return;

        currentCatTitle = cat.title;
        spanId.textContent = cat.id;
        catName.value = cat.title;
        catActive.checked = Boolean(cat.active);
        catImage.value = '';
        setModalBusy(false);
        overlay.classList.add('is-open');
    }

    function closeModal() {
        if (isModalBusy) return;
        currentCatTitle = '';
        if (overlay) overlay.classList.remove('is-open');
        if (catImage) catImage.value = '';
    }

    async function addCat() {
        if (sendBtn.disabled) return;

        const name = nameInput.value;
        const photo = photoInput.files[0];

        if (!photo) {
            return alert('Выберите фото');
        }

        const formData = new FormData();
        formData.append('photo', photo);
        formData.append('name', name);

        let keepDisabled = false;
        sendBtn.disabled = true;

        try {
            const result = await adminFetch('/add_cat', {
                method: 'POST',
                body: formData
            });

            if (!result.ok) {
                if (result.redirected) {
                    keepDisabled = true;
                    return;
                }
                alert(result.error || 'Не удалось добавить категорию');
                return;
            }

            keepDisabled = true;
            window.location.reload();
        } finally {
            if (!keepDisabled) {
                sendBtn.disabled = false;
            }
        }
    }

    async function editCat() {
        if (isModalBusy) return;

        const name = catName.value;
        const photo = catImage.files[0];
        const active = catActive.checked;
        const id = spanId.textContent;

        const formData = new FormData();
        if (photo) formData.append('photo', photo);
        formData.append('name', name);
        formData.append('active', active);
        formData.append('id', id);

        let keepDisabled = false;
        setModalBusy(true);

        try {
            const result = await adminFetch('/edit_cat', {
                method: 'POST',
                body: formData
            });

            if (!result.ok) {
                if (result.redirected) {
                    keepDisabled = true;
                    return;
                }
                alert(result.error || 'Не удалось изменить категорию');
                return;
            }

            keepDisabled = true;
            alert('Категория изменена');
            window.location.reload();
        } finally {
            if (!keepDisabled) {
                setModalBusy(false);
            }
        }
    }

    async function deleteCat() {
        if (isModalBusy) return;

        const id = spanId.textContent.trim();
        if (!id) return;

        const ok = confirm(`Удалить категорию «${currentCatTitle || id}»? Это действие нельзя отменить.`);
        if (!ok) return;

        let keepDisabled = false;
        setModalBusy(true);

        try {
            const result = await adminFetch('/delete_cat', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ id })
            });

            if (!result.ok) {
                if (result.redirected) {
                    keepDisabled = true;
                    return;
                }
                alert(result.error || 'Не удалось удалить категорию');
                return;
            }

            keepDisabled = true;
            alert(result.data.message || 'Категория удалена');
            window.location.reload();
        } finally {
            if (!keepDisabled) {
                setModalBusy(false);
            }
        }
    }

    async function renderCat() {
        const result = await adminFetch('/get_cat');
        if (!result.ok) {
            if (!result.redirected) alert(result.error || 'Не удалось загрузить категории');
            return;
        }

        const list = Array.isArray(result.data) ? result.data : [];
        let html = '';

        for (const el of list) {
            const id = escapeHtml(el.id);
            const title = escapeHtml(el.title);
            const img = encodeURIComponent(el.img || '');

            html += `
            <div class="main__li" id="${id}">
                <div class="main__id w50">${id}</div>
                <div class="main__img-block w100">
                    <img src="/img/categories/${img}" class="main__img">
                </div>
                <div class="main__name w150">${title}</div>
                <div class="main__active w100">${el.active ? 'Активный' : 'Не активный'}</div>
            </div>
            `;
        }

        catListEl.innerHTML = html;
    }

})();