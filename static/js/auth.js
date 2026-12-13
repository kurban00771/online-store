const authForm = document.querySelector('#auth_form');
const inpLogin = document.querySelector('#login');
const inpPass = document.querySelector('#password');
const inpMemento = document.querySelector('#memento');
const btn = document.querySelector('#btn');

authForm.addEventListener('submit', async (e) => {
    e.preventDefault();

    const login = inpLogin.value.trim();
    const pass = inpPass.value;
    const remember = inpMemento.checked;

    if (login === '' || pass === '') {
        alert('Введите логин и пароль');
        return;
    }

    btn.disabled = true;

    try {
        const response = await fetch('/check_auth', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ login, pass, remember })
        });

        const answer = await response.text();
        if (!response.ok || answer !== 'Успешно') {
            alert(answer || 'Ошибка входа');
            return;
        }

        window.location.href = '/admin/categories';
    } catch (err) {
        alert('Не удалось связаться с сервером');
    } finally {
        btn.disabled = false;
    }
});