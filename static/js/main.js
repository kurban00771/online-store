const menuBtn = document.querySelector('.menu__btn');
const menuList = document.querySelector('.menu__list');
const phoneLinks = document.querySelectorAll('.js-phone[data-c]');
const socialLinks = document.querySelectorAll('.js-social[data-u]');
const cookieBanner = document.querySelector('#cookie-banner');
const cookieAcceptBtn = cookieBanner ? cookieBanner.querySelector('#cookie-accept-btn') : null;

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

function decodeValue(hex) {
    if (!hex || hex.length < 4 || hex.length % 2 !== 0) return '';
    const key = parseInt(hex.slice(0, 2), 16);
    if (Number.isNaN(key)) return '';

    const bytes = new Uint8Array((hex.length - 2) / 2);
    for (let i = 0; i < bytes.length; i++) {
        const byte = parseInt(hex.slice(2 + i * 2, 4 + i * 2), 16);
        if (Number.isNaN(byte)) return '';
        bytes[i] = byte ^ ((key + i * 7) & 0xff);
    }

    return new TextDecoder().decode(bytes);
}

function revealPhone(link) {
    const code = link.dataset.c;
    if (!code) return;

    try {
        const [tel, view] = JSON.parse(decodeValue(code));
        if (!tel) return;

        const label = view || tel;
        link.href = `tel:${tel}`;
        link.setAttribute('aria-label', `Позвонить ${label}`);

        const textEl = link.querySelector('.js-phone-text');
        if (textEl) {
            textEl.textContent = label;
        } else {
            link.textContent = label;
        }

        delete link.dataset.c;
    } catch (err) {
        console.error('Ошибка декодирования телефона:', err);
    }
}

function revealSocial(link) {
    const code = link.dataset.u;
    if (!code) return;

    try {
        const url = decodeValue(code);
        if (!/^https?:\/\//i.test(url)) return;

        link.href = url;
        link.target = '_blank';
        link.rel = 'noopener noreferrer';
        delete link.dataset.u;
    } catch (err) {
        console.error('Ошибка декодирования ссылки:', err);
    }
}



if (phoneLinks.length || socialLinks.length) {
    let revealed = false;
    const unlockEvents = ['pointermove', 'touchstart', 'scroll', 'keydown'];

    const revealAll = () => {
        if (revealed) return;
        revealed = true;
        unlockEvents.forEach((evt) => window.removeEventListener(evt, revealAll));
        phoneLinks.forEach(revealPhone);
        socialLinks.forEach(revealSocial);
    };

    unlockEvents.forEach((evt) => {
        window.addEventListener(evt, revealAll, { once: true, passive: true });
    });

    // Синхронный фолбэк, если человек сразу тапнул или перешёл с клавиатуры без скролла
    phoneLinks.forEach((link) => {
        const open = () => revealPhone(link);
        link.addEventListener('pointerdown', open, { once: true });
        link.addEventListener('click', open, { once: true });
        link.addEventListener('focus', open, { once: true });
    });

    socialLinks.forEach((link) => {
        const open = () => revealSocial(link);
        link.addEventListener('pointerdown', open, { once: true });
        link.addEventListener('click', open, { once: true });
        link.addEventListener('focus', open, { once: true });
    });
}

if (cookieBanner && cookieAcceptBtn) {
    const COOKIE_CONSENT_KEY = 'cookie_consent_ok';
    let isAccepted = false;

    try {
        isAccepted = localStorage.getItem(COOKIE_CONSENT_KEY) === '1';
    } catch {
        isAccepted = false;
    }

    if (!isAccepted) {
        let resizeRafId = 0;

        const updateCookieOffset = () => {
            const offset = cookieBanner.offsetHeight + 12;
            document.documentElement.style.setProperty('--cookie-offset', `${offset}px`);
        };

        const handleCookieResize = () => {
            if (resizeRafId) return;
            resizeRafId = window.requestAnimationFrame(() => {
                resizeRafId = 0;
                if (!cookieBanner.hidden) {
                    updateCookieOffset();
                }
            });
        };

        cookieBanner.hidden = false;
        updateCookieOffset();
        window.addEventListener('resize', handleCookieResize, { passive: true });

        cookieAcceptBtn.addEventListener('click', () => {
            try {
                localStorage.setItem(COOKIE_CONSENT_KEY, '1');
            } catch {
                // Игнорируем ошибку, если localStorage недоступен в браузере
            }

            cookieBanner.hidden = true;
            document.documentElement.style.setProperty('--cookie-offset', '0px');
            window.removeEventListener('resize', handleCookieResize);

            if (resizeRafId) {
                window.cancelAnimationFrame(resizeRafId);
                resizeRafId = 0;
            }
        });
    }
}