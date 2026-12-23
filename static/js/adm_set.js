(async function () {
    const tgInp = document.querySelector('#telegram');
    const wtsInp = document.querySelector('#wts');
    const maxInp = document.querySelector('#max');
    const descTitleInp = document.querySelector('#desc_title');
    const descInp = document.querySelector('#desc');
    const aboutTitle = document.querySelector('#about_title');
    const aboutDesc = document.querySelector('#about_desc');
    const aboutImg1 = document.querySelector('#about_img1');
    const aboutImg2 = document.querySelector('#about_img2');
    const phoneInp1 = document.querySelector('#tel');
    const viewInp1 = document.querySelector('#view');
    const phoneInp2 = document.querySelector('#tel2');
    const viewInp2 = document.querySelector('#view2');
    const addr1 = document.querySelector('#address1');
    const addr2 = document.querySelector('#address2');
    const workTime = document.querySelector('#work_time');
    const phoCon = document.querySelector('#img_bg');
    const photoBtn = document.querySelector('#photo_btn');
    const addrBtn = document.querySelector('#address_btn');
    const workBtn = document.querySelector('#work_btn');
    const telBtn = document.querySelector('#tel_btn');
    const socBtn = document.querySelector('#soc_btn');
    const aboutBtn = document.querySelector('#about_btn');

    const setData = await getData();
    if (!setData) return;

    renderWorkTime();
    renderAddress();
    renderPhones();
    renderAbout();
    renderSoc();

    photoBtn.addEventListener('click', editContPhot);
    addrBtn.addEventListener('click', editAddress);
    workBtn.addEventListener('click', editWorkTime);
    telBtn.addEventListener('click', editPhones);
    aboutBtn.addEventListener('click', editDesc);
    socBtn.addEventListener('click', editSoc);

    async function withButtonLock(btn, fn) {
        if (btn.disabled) return;
        let keepDisabled = false;
        btn.disabled = true;

        try {
            keepDisabled = Boolean(await fn());
        } finally {
            if (!keepDisabled) {
                btn.disabled = false;
            }
        }
    }
    
    async function editContPhot() {
        const photMain = phoCon.files[0];

        if (!photMain) {
            return alert('Выберите файл для замены');
        }

        await withButtonLock(photoBtn, async () => {
            const formData = new FormData();
            formData.append('photMain', photMain);

            const result = await adminFetch('/edit_cont_phot', {
                method: 'POST',
                body: formData
            });

            if (!result.ok) {
                if (result.redirected) return true;
                alert(result.error || 'Не удалось загрузить фото');
                return false;
            }

            alert('Фото контактов сохранено');
            window.location.reload();
            return true;
        });
    }

    function renderAddress() {
        addr1.value = setData.address1 || '';
        addr2.value = setData.address2 || '';
    }

    function renderWorkTime() {
        workTime.value = setData.workTime || '';
    }

    async function editWorkTime() {
        await withButtonLock(workBtn, async () => {
            const value = workTime.value;
            const result = await adminFetch('/edit_work_time', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ workTime: value })
            });

            if (!result.ok) {
                if (result.redirected) return true;
                alert(result.error || 'Не удалось сохранить график работы');
                return false;
            }

            alert(result.data.message || 'График работы изменён');
            window.location.reload();
            return true;
        });
    }

    async function editAddress() {
        await withButtonLock(addrBtn, async () => {
            const val1 = addr1.value;
            const val2 = addr2.value;
            const result = await adminFetch('/edit_addr', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ addr1: val1, addr2: val2 })
            });

            if (!result.ok) {
                if (result.redirected) return true;
                alert(result.error || 'Не удалось сохранить адрес');
                return false;
            }

            alert(result.data.message || 'Адрес изменён');
            window.location.reload();
            return true;
        });
    }

    function renderPhones() {
        const p1 = setData.phones?.[0] || {};
        const p2 = setData.phones?.[1] || {};
        phoneInp1.value = p1.tel || '';
        viewInp1.value = p1.view || '';
        phoneInp2.value = p2.tel || '';
        viewInp2.value = p2.view || '';
    }

    async function editPhones() {
        await withButtonLock(telBtn, async () => {
            const phones = [
                { tel: phoneInp1.value || '', view: viewInp1.value || '' },
                { tel: phoneInp2.value || '', view: viewInp2.value || '' }
            ];
            const result = await adminFetch('/edit_phones', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ phones })
            });

            if (!result.ok) {
                if (result.redirected) return true;
                alert(result.error || 'Не удалось сохранить телефоны');
                return false;
            }

            alert(result.data.message || 'Телефоны изменены');
            window.location.reload();
            return true;
        });
    }

    async function editDesc() {
        await withButtonLock(aboutBtn, async () => {
            const title = descTitleInp.value;
            const desc = descInp.value;
            const title2 = aboutTitle.value;
            const desc2 = aboutDesc.value;

            const photo1 = aboutImg1.files[0];
            const photo2 = aboutImg2.files[0];
            const formData = new FormData();
            formData.append('title1', title);
            formData.append('desc1', desc);
            formData.append('title2', title2);
            formData.append('desc2', desc2);
            if (photo1) formData.append('photo1', photo1);
            if (photo2) formData.append('photo2', photo2);

            const result = await adminFetch('/edit_about', {
                method: 'POST',
                body: formData
            });

            if (!result.ok) {
                if (result.redirected) return true;
                alert(result.error || 'Не удалось сохранить блок «О нас»');
                return false;
            }

            alert('Страница о нас изменена');
            window.location.reload();
            return true;
        });
    }

    function renderAbout() {
        descTitleInp.value = setData.title_top || '';
        descInp.value = setData.desc || '';
        aboutTitle.value = setData.about_title || '';
        aboutDesc.value = setData.about_desc || '';
    }

    async function editSoc() {
        await withButtonLock(socBtn, async () => {
            const tg = tgInp.value;
            const wts = wtsInp.value;
            const max = maxInp.value;
            const result = await adminFetch('/edit_set', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ tg, wts, max })
            });

            if (!result.ok) {
                if (result.redirected) return true;
                alert(result.error || 'Не удалось сохранить ссылки');
                return false;
            }

            alert(result.data.message || 'Настройки изменены');
            window.location.reload();
            return true;
        });
    }
    
    function renderSoc() {
        tgInp.value = setData.telegram || '';
        wtsInp.value = setData.wts || '';
        maxInp.value = setData.max || '';
    }

    async function getData() {
        const result = await adminFetch('/get_set');
        if (!result.ok) {
            if (!result.redirected) alert(result.error || 'Не удалось загрузить настройки');
            return null;
        }
        return result.data;
    }
})();