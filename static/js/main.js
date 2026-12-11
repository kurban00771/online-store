const menuBtn = document.querySelector('.menu__btn');
const menuList = document.querySelector('.menu__list');

if (menuBtn && menuList) {
    menuBtn.addEventListener('click', () => {
        menuBtn.classList.toggle('menu__btn--active');
        menuList.classList.toggle('menu--active');
        document.body.classList.toggle('no-scroll');
    });

    menuList.querySelectorAll('.menu__link').forEach((link) => {
        link.addEventListener('click', () => {
            menuBtn.classList.remove('menu__btn--active');
            menuList.classList.remove('menu--active');
            document.body.classList.remove('no-scroll');
        });
    });
}

function decodeBase64(value) {
    const binary = atob(value);
    const bytes = Uint8Array.from(binary, (ch) => ch.charCodeAt(0));
    return new TextDecoder().decode(bytes);
}

document.querySelectorAll('.js-phone[data-t]').forEach((link) => {
    try {
        const tel = decodeBase64(link.dataset.t);
        const view = link.dataset.v ? decodeBase64(link.dataset.v) : tel;

        if (!tel) return;

        link.href = `tel:${tel}`;
        link.setAttribute('aria-label', `Позвонить ${view}`);

        const textEl = link.querySelector('.js-phone-text');
        if (textEl) {
            textEl.textContent = view;
        } else {
            link.textContent = view;
        }

        delete link.dataset.t;
        delete link.dataset.v;
    } catch (err) {
        console.error('Ошибка декодирования телефона:', err);
    }
});