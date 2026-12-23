(function () {
    let isRedirectingToAuth = false;

    function redirectToAuth() {
        if (isRedirectingToAuth) return;
        isRedirectingToAuth = true;
        alert('Сессия истекла. Войдите в админку снова.');
        window.location.replace('/admin/auth');
    }

    async function adminFetch(url, options = {}) {
        try {
            const res = await fetch(url, {
                cache: 'no-store',
                ...options
            });

            const isAuthRedirect =
                res.redirected &&
                res.url &&
                new URL(res.url, window.location.origin).pathname === '/admin/auth';

            if (res.status === 401 || isAuthRedirect) {
                redirectToAuth();
                return { ok: false, status: 401, data: null, error: null, redirected: true };
            }

            const text = await res.text();
            let data = null;

            if (text) {
                try {
                    data = JSON.parse(text);
                } catch (_) {
                    data = null;
                }
            }

            if (!res.ok) {
                let error = data && typeof data.error === 'string' ? data.error : '';

                if (!error) {
                    if (res.status === 413) {
                        error = 'Файл слишком большой для загрузки на сервер';
                    } else if (res.status === 502 || res.status === 503 || res.status === 504) {
                        error = 'Сервер временно недоступен. Попробуйте через несколько секунд';
                    } else {
                        error = `Ошибка сервера (код ${res.status})`;
                    }
                }

                return { ok: false, status: res.status, data, error, redirected: false };
            }

            if (data === null) {
                return {
                    ok: false,
                    status: res.status,
                    data: null,
                    error: 'Сервер вернул некорректный ответ',
                    redirected: false
                };
            }

            return { ok: true, status: res.status, data, error: null, redirected: false };
        } catch (_) {
            return {
                ok: false,
                status: 0,
                data: null,
                error: 'Не удалось связаться с сервером. Проверьте подключение',
                redirected: false
            };
        }
    }

function escapeHtml(value) {
        return String(value ?? '')
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');
    }

    window.escapeHtml = escapeHtml;
    window.adminFetch = adminFetch;
})();