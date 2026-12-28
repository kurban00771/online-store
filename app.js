// 1. ИМПОРТ БИБЛИОТЕК И ДАННЫХ
const express = require('express');
const app = express();
app.set('trust proxy', 1);
const hbs = require('hbs');
const path = require('path');
const fs = require('fs');
const bcrypt = require('bcrypt');
const session = require('express-session');
const FileStore = require('session-file-store')(session);
const multer = require('multer');
const { sendOrderNotifications } = require('./services/notify');
const aboutData = require('./db/about.json');
const catData = require('./db/categories.json');
const prodData = require('./db/products.json');

const aboutPath = path.join(__dirname, 'db', 'about.json');
const catPath = path.join(__dirname, 'db', 'categories.json');
const prodPath = path.join(__dirname, 'db', 'products.json');
const ordersPath = path.join(__dirname, 'db', 'orders.json');

const ORDER_TTL_DAYS = 30;
const ORDER_MAX_COUNT = 200;
const ORDER_MAX_ID = 9999;

const MAX_CART_ITEMS = 50;
const MAX_ITEM_QTY = 99;

const ordersStore = loadOrdersStore(ordersPath);
if (rotateOrders(ordersStore)) {
    saveJsonAtomic(ordersPath, ordersStore);
}

// 2. ПОДГОТОВКА ПАПКИ И MULTER ДЛЯ ЗАГРУЗКИ ФОТО

const catDir = path.join(__dirname, 'static', 'img', 'categories');
const prodDir = path.join(__dirname, 'static', 'img', 'products');
const aboutDir = path.join(__dirname, 'static', 'img', 'about');
const uploadCat = makeUpload(catDir);
const uploadAbout = makeUpload(aboutDir);
const uploadProd = makeUpload(prodDir);

// 3. СТАТИКА ИДЕТ САМОЙ ПЕРВОЙ (чтобы картинки отдавались мгновенно без сессий)
app.use(express.static(path.join(__dirname, 'static')));

// 4. ПАРСЕРЫ ТЕЛА ЗАПРОСА
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// 5. КОНФИГУРАЦИЯ ОКРУЖЕНИЯ И СЕССИИ (подключаются только после статики)

const isProd = process.env.NODE_ENV === 'production';
const sessionSecret = process.env.SESSION_SECRET?.trim() || '';
const adminLogin = process.env.ADMIN_LOGIN?.trim() || '';
const adminPasswordHash = process.env.ADMIN_PASSWORD_HASH?.trim() || '';

const rawYandexMetrikaId = process.env.YANDEX_METRIKA_ID?.trim() || '';
let yandexMetrikaId = '';
if (rawYandexMetrikaId) {
    if (/^\d+$/.test(rawYandexMetrikaId)) {
        yandexMetrikaId = rawYandexMetrikaId;
    } else {
        console.warn('[WARN] YANDEX_METRIKA_ID должен состоять только из цифр — счетчик отключён.');
    }
}

const BCRYPT_HASH_RE = /^\$2[aby]\$\d{2}\$[./A-Za-z0-9]{53}$/;

if (isProd) {
    const missing = [];
    if (!sessionSecret) missing.push('SESSION_SECRET');
    if (!adminLogin) missing.push('ADMIN_LOGIN');
    if (!adminPasswordHash) missing.push('ADMIN_PASSWORD_HASH');

    if (missing.length > 0) {
        throw new Error(`Задайте переменные окружения для production: ${missing.join(', ')}`);
    }

    if (sessionSecret.length < 32) {
        throw new Error('SESSION_SECRET слишком короткий (минимум 32 символа)');
    }
}

if (adminPasswordHash && !BCRYPT_HASH_RE.test(adminPasswordHash)) {
    throw new Error(
        'ADMIN_PASSWORD_HASH имеет некорректный формат bcrypt (ожидается 60 символов вида $2b$12$...). ' +
        'Проверьте, не обрезал ли shell символы $.'
    );
}

if (!isProd && (!adminLogin || !adminPasswordHash)) {
    console.warn('[WARN] ADMIN_LOGIN или ADMIN_PASSWORD_HASH не заданы — вход в админку отключён. Задайте их в .env и запускайте через npm run dev.');
}

app.use(session({
    store: new FileStore({
        path: path.join(__dirname, 'sessions'),
        ttl: 30 * 24 * 60 * 60,
        reapInterval: 24 * 60 * 60
    }),
    secret: sessionSecret || 'dev-only-local-secret',
    resave: false,
    saveUninitialized: false,
    cookie: {
        httpOnly: true,
        sameSite: 'lax',
        secure: isProd
    }
}));

// 6. НАСТРОЙКА ШАБЛОНИЗАТОРА HBS И ХЕЛПЕРОВ
app.set('view engine', 'hbs');
hbs.registerPartials(path.join(__dirname, 'views', 'partials'));

// 7. MIDDLEWARE И ПРОВЕРКА АВТОРИЗАЦИИ
app.use((req, res, next) => {
    const isAdminRoute = req.path.toLowerCase().startsWith('/admin');

    res.locals.req = req;
    res.locals.currentYear = new Date().getFullYear();
    res.locals.yandexMetrikaId = isAdminRoute ? '' : yandexMetrikaId;
    res.locals.activeNav = {
        home: req.path === '/',
        about: req.path === '/about',
        contact: req.path === '/contact',
        cart: req.path === '/cart',
        cat: req.path.startsWith('/admin/categories'),
        prod: req.path.startsWith('/admin/products'),
        orders: req.path.startsWith('/admin/orders'),
        set: req.path.startsWith('/admin/settings'),
    };
    res.locals.sitePhones = (Array.isArray(aboutData.phones) ? aboutData.phones : [])
        .filter(item => item && item.tel)
        .map(item => ({
            code: obfuscateValue(JSON.stringify([item.tel, item.view || item.tel])),
        }));

    const tgUrl = normalizeSocialUrl(aboutData.telegram);
    const wtsUrl = normalizeSocialUrl(aboutData.wts);
    const maxUrl = normalizeSocialUrl(aboutData.max);

    res.locals.siteSocials = {
        telegram: tgUrl ? obfuscateValue(tgUrl) : '',
        wts: wtsUrl ? obfuscateValue(wtsUrl) : '',
        max: maxUrl ? obfuscateValue(maxUrl) : '',
    };
    next();
});

function normalizeSocialUrl(raw) {
    const val = String(raw || '').trim();
    if (!val || /\s/.test(val)) return '';

    let candidate = '';
    if (/^https?:\/\//i.test(val)) {
        candidate = val;
    } else if (/^[a-z0-9.-]+\.[a-z]{2,}\//i.test(val)) {
        candidate = `https://${val}`;
    } else {
        return '';
    }

    try {
        const url = new URL(candidate);
        if (url.protocol !== 'http:' && url.protocol !== 'https:') return '';
        if (!/^[a-z0-9-]+(\.[a-z0-9-]+)+$/i.test(url.hostname)) return '';
        return url.href;
    } catch {
        return '';
    }
}

function obfuscateValue(str) {
    const bytes = Buffer.from(String(str || ''), 'utf8');
    if (!bytes.length) return '';

    const key = (Math.floor(Math.random() * 255) + 1) & 0xff;
    const out = Buffer.alloc(bytes.length + 1);
    out[0] = key;

    for (let i = 0; i < bytes.length; i++) {
        out[i + 1] = bytes[i] ^ ((key + i * 7) & 0xff);
    }

    return out.toString('hex');
}

function requirePageAuth(req, res, next) {
    res.set('Cache-Control', 'no-store');
    if (req.session && req.session.isAdmin) return next();
    return res.redirect('/admin/auth');
}

function requireApiAuth(req, res, next) {
    res.set('Cache-Control', 'no-store');
    if (req.session && req.session.isAdmin) return next();
    return res.status(401).json({ error: 'Требуется авторизация' });
}

// 8. МАРШРУТЫ (РОУТЫ)
app.post('/api/cart/preview', previewCart);
app.post('/api/order', createOrder);

app.post('/edit_cont_phot', requireApiAuth, uploadAbout.single('photMain'), editContPhot);
app.post('/edit_addr', requireApiAuth, editAddr);
app.post('/edit_work_time', requireApiAuth, editWorkTime);
app.post('/edit_about', requireApiAuth, uploadAbout.fields([
    { name: 'photo1', maxCount: 1 },
    { name: 'photo2', maxCount: 1 }
]), editAbout);
app.post('/edit_prod', requireApiAuth, uploadProd.single('photo'), editProd);
app.post('/delete_prod', requireApiAuth, deleteProd);
app.post('/delete_cat', requireApiAuth, deleteCat);
app.post('/add_prod', requireApiAuth, uploadProd.single('photo'), addProd);
app.post('/edit_cat', requireApiAuth, uploadCat.single('photo'), editCat);
app.post('/add_cat', requireApiAuth, uploadCat.single('photo'), addCat);
app.post('/edit_phones', requireApiAuth, editPhones);
app.post('/edit_set', requireApiAuth, editSet);
app.get('/get_set', requireApiAuth, getSet);
app.get('/get_prod', requireApiAuth, getProd);
app.get('/get_cat', requireApiAuth, getCat);
app.get('/get_orders', requireApiAuth, getOrders);
app.post('/edit_order_status', requireApiAuth, editOrderStatus);
app.post('/delete_order', requireApiAuth, deleteOrder);
app.post('/check_auth', checkAuth);

app.get('/admin/auth', auth);
app.post('/admin/logout', adminLogout);
app.use('/admin', requirePageAuth);
app.get('/admin', (req, res) => res.redirect('/admin/categories'));
app.get('/admin/settings', adminSet);

app.get('/admin/products', adminProd);
app.get('/admin/categories', adminCat);
app.get('/admin/orders', adminOrders);

app.get('/privacy', privacyPage);
app.get('/cart', cartPage);
app.get('/category', category);
app.get('/contact', contact);
app.get('/about', about);
app.get('/', index);

app.use((req, res) => {
    res.status(404).send('Страница не найдена');
});

app.use(catchError);

// 9. ФУНКЦИИ-ОБРАБОТЧИКИ

function removeFile(filePath) {
    if (!filePath) return;
    fs.unlink(filePath, err => {
        if (err) console.error(err);
    });
}

function getNextId(list) {
    return Math.max(0, ...list.map(el => Number(el.id) || 0)) + 1;
}

function saveJsonAtomic(filePath, data) {
    const tmpPath = `${filePath}.${process.pid}.${Date.now()}.${Math.round(Math.random() * 1e6)}.tmp`;
    const content = JSON.stringify(data, null, 2);

    try {
        fs.writeFileSync(tmpPath, content, 'utf8');
        fs.renameSync(tmpPath, filePath);
    } catch (err) {
        if (fs.existsSync(tmpPath)) {
            try {
                fs.unlinkSync(tmpPath);
            } catch (_) { }
        }
        throw err;
    }
}

function loadOrdersStore(filePath) {
    if (!fs.existsSync(filePath)) {
        fs.mkdirSync(path.dirname(filePath), { recursive: true });
        const initialStore = { lastId: 0, items: [] };
        saveJsonAtomic(filePath, initialStore);
        return initialStore;
    }

    let parsed;
    try {
        const raw = fs.readFileSync(filePath, 'utf8');
        parsed = JSON.parse(raw);
    } catch (err) {
        throw new Error(`Не удалось прочитать или распарсить ${filePath}: ${err.message}`);
    }

    if (
        !parsed ||
        typeof parsed !== 'object' ||
        Array.isArray(parsed) ||
        !Number.isInteger(parsed.lastId) ||
        parsed.lastId < 0 ||
        !Array.isArray(parsed.items)
    ) {
        throw new Error(
            `Некорректная структура ${filePath}: ожидается объект { lastId: целое >= 0, items: [] }`
        );
    }

    return parsed;
}

function rotateOrders(store) {
    const cutoff = Date.now() - ORDER_TTL_DAYS * 24 * 60 * 60 * 1000;
    const original = Array.isArray(store.items) ? store.items : [];

    let nextItems = original.filter(order => {
        const ts = Date.parse(order?.createdAt);
        return Number.isFinite(ts) && ts >= cutoff;
    });

    if (nextItems.length > ORDER_MAX_COUNT) {
        nextItems = [...nextItems]
            .sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt))
            .slice(-ORDER_MAX_COUNT);
    }

    const changed = nextItems.length !== original.length;
    store.items = nextItems;
    return changed;
}

function getNextOrderId(store) {
    return (store.lastId % ORDER_MAX_ID) + 1;
}

function normalizePhone(raw) {
    if (typeof raw !== 'string') return null;
    const trimmed = raw.trim();
    const hasLeadingPlus = trimmed.startsWith('+');
    const digits = trimmed.replace(/\D/g, '');

    if (digits.length < 10 || digits.length > 15) {
        return null;
    }

    return hasLeadingPlus ? `+${digits}` : digits;
}

function buildValidatedCart(rawItems, { strictQty = false } = {}) {
    if (!Array.isArray(rawItems)) {
        return {
            items: [],
            total: 0,
            removedIds: [],
            hasInvalidItem: false,
            tooManyItems: false
        };
    }

    const activeCatIds = new Set(
        catData
            .filter(cat => cat && cat.active === true)
            .map(cat => Number(cat.id))
    );

    const prodById = new Map(
        prodData
            .filter(prod => prod)
            .map(prod => [Number(prod.id), prod])
    );

    const qtyById = new Map();
    let hasInvalidItem = false;
    let tooManyItems = false;

    for (const entry of rawItems) {
        if (!entry || typeof entry !== 'object') {
            if (strictQty) hasInvalidItem = true;
            continue;
        }

        const rawId = entry.id;
        const id = (typeof rawId === 'number' || (typeof rawId === 'string' && rawId.trim() !== ''))
            ? Number(rawId)
            : NaN;

        if (!Number.isInteger(id) || id <= 0) {
            if (strictQty) hasInvalidItem = true;
            continue;
        }

        const rawQty = entry.qty;
        const qtyNum = (typeof rawQty === 'number' || (typeof rawQty === 'string' && rawQty.trim() !== ''))
            ? Number(rawQty)
            : NaN;

        let qty;
        if (strictQty) {
            if (!Number.isInteger(qtyNum) || qtyNum < 1 || qtyNum > MAX_ITEM_QTY) {
                hasInvalidItem = true;
                continue;
            }
            qty = qtyNum;
        } else {
            if (!Number.isFinite(qtyNum)) {
                continue;
            }
            qty = Math.min(MAX_ITEM_QTY, Math.max(1, Math.trunc(qtyNum)));
        }

        if (!qtyById.has(id) && qtyById.size >= MAX_CART_ITEMS) {
            tooManyItems = true;
            if (strictQty) break;
            continue;
        }

        const prevQty = qtyById.get(id) || 0;
        const mergedQty = prevQty + qty;

        if (strictQty && mergedQty > MAX_ITEM_QTY) {
            hasInvalidItem = true;
            continue;
        }

        qtyById.set(id, Math.min(MAX_ITEM_QTY, mergedQty));
    }

    const items = [];
    const removedIds = [];
    let total = 0;

    for (const [id, qty] of qtyById) {
        const prod = prodById.get(id);
        const price = Number(prod?.price);
        const isValidProd = Boolean(
            prod &&
            prod.active === true &&
            Number.isFinite(price) &&
            price > 0 &&
            activeCatIds.has(Number(prod.categorie))
        );

        if (!isValidProd) {
            removedIds.push(id);
            continue;
        }

        const sum = Math.round(price * qty * 100) / 100;
        total = Math.round((total + sum) * 100) / 100;

        items.push({
            id: Number(prod.id),
            title: String(prod.title || ''),
            img: String(prod.img || ''),
            price,
            qty,
            sum
        });
    }

    return { items, total, removedIds, hasInvalidItem, tooManyItems };
}

function previewCart(req, res) {
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const { items, total, removedIds } = buildValidatedCart(body.items, { strictQty: false });
    return res.json({ items, total, removedIds });
}

const orderAttempts = new Map();
const MAX_ORDER_ATTEMPTS = 5;
const ORDER_WINDOW_MS = 15 * 60 * 1000;

async function createOrder(req, res, next) {
    try {
        const body = req.body && typeof req.body === 'object' ? req.body : {};

        if (body.website !== undefined && body.website !== null && String(body.website).trim() !== '') {
            return res.status(400).json({ error: 'Некорректный запрос' });
        }

        const ip = req.ip || req.socket.remoteAddress || 'unknown';
        const now = Date.now();

        if (orderAttempts.size > 500) {
            for (const [key, val] of orderAttempts) {
                if (now > val.resetAt) orderAttempts.delete(key);
            }
        }

        let attemptRecord = orderAttempts.get(ip);
        if (attemptRecord && now > attemptRecord.resetAt) {
            orderAttempts.delete(ip);
            attemptRecord = null;
        }

        if (attemptRecord && attemptRecord.count >= MAX_ORDER_ATTEMPTS) {
            const waitMin = Math.max(1, Math.ceil((attemptRecord.resetAt - now) / 60000));
            return res.status(429).json({
                error: `Слишком много заказов с вашего адреса. Попробуйте через ${waitMin} мин. или позвоните нам.`
            });
        }

        if (body.consent !== true) {
            return res.status(400).json({ error: 'Необходимо согласие на обработку персональных данных' });
        }

        const name = typeof body.name === 'string' ? body.name.trim() : '';
        if (name.length < 2 || name.length > 80) {
            return res.status(400).json({ error: 'Укажите имя (от 2 до 80 символов)' });
        }

        const phone = normalizePhone(body.phone);
        if (!phone) {
            return res.status(400).json({ error: 'Укажите корректный номер телефона (от 10 до 15 цифр)' });
        }

        const deliveryType = body.deliveryType;
        if (deliveryType !== 'delivery' && deliveryType !== 'pickup') {
            return res.status(400).json({ error: 'Выберите способ получения: доставка или самовывоз' });
        }

        let address = '';
        if (deliveryType === 'delivery') {
            address = typeof body.address === 'string' ? body.address.trim() : '';
            if (address.length < 5 || address.length > 250) {
                return res.status(400).json({ error: 'Укажите адрес доставки (от 5 до 250 символов)' });
            }
        }

        let comment = '';
        if (body.comment !== undefined && body.comment !== null) {
            if (typeof body.comment !== 'string') {
                return res.status(400).json({ error: 'Некорректный комментарий к заказу' });
            }
            comment = body.comment.trim();
            if (comment.length > 300) {
                return res.status(400).json({ error: 'Комментарий не должен превышать 300 символов' });
            }
        }

        const cart = buildValidatedCart(body.items, { strictQty: true });

        if (cart.tooManyItems) {
            return res.status(400).json({ error: `Слишком много позиций в заказе (максимум ${MAX_CART_ITEMS})` });
        }

        if (cart.hasInvalidItem) {
            return res.status(400).json({ error: 'Некорректный состав корзины: количество каждого товара должно быть целым числом от 1 до 99' });
        }

        if (cart.removedIds.length > 0) {
            return res.status(409).json({
                error: 'Часть товаров в корзине стала недоступна. Проверьте состав заказа.',
                removedIds: cart.removedIds
            });
        }

        if (cart.items.length === 0) {
            return res.status(400).json({ error: 'Корзина пуста или выбранные товары сейчас недоступны' });
        }

        const nowIso = new Date().toISOString();
        const nextOrderId = getNextOrderId(ordersStore);

        const newOrder = {
            id: nextOrderId,
            createdAt: nowIso,
            status: 'new',
            customer: {
                name,
                phone
            },
            delivery: {
                type: deliveryType,
                address,
                comment
            },
            items: cart.items.map(({ id, title, price, qty, sum }) => ({
                id,
                title,
                price,
                qty,
                sum
            })),
            total: cart.total,
            consent: {
                accepted: true,
                at: nowIso,
                ip
            },
            notify: {
                telegram: 'skipped',
                email: 'skipped'
            }
        };

        const nextStore = {
            lastId: nextOrderId,
            items: [...ordersStore.items, newOrder]
        };
        rotateOrders(nextStore);

        saveJsonAtomic(ordersPath, nextStore);
        ordersStore.lastId = nextStore.lastId;
        ordersStore.items = nextStore.items;

        if (!attemptRecord) {
            orderAttempts.set(ip, { count: 1, resetAt: now + ORDER_WINDOW_MS });
        } else {
            attemptRecord.count += 1;
        }

        const notifyResult = await sendOrderNotifications(newOrder);
        newOrder.notify = {
            telegram: notifyResult?.telegram || 'failed',
            email: notifyResult?.email || 'failed'
        };

        try {
            saveJsonAtomic(ordersPath, ordersStore);
        } catch (err) {
            console.error('[orders] Не удалось обновить статусы уведомлений в db/orders.json:', err);
        }

        return res.status(201).json({
            ok: true,
            orderId: newOrder.id,
            total: newOrder.total
        });
    } catch (err) {
        return next(err);
    }
}

const ALLOWED_ORDER_STATUSES = new Set(['new', 'confirmed', 'done', 'cancelled']);

function parseOrderId(raw) {
    if (typeof raw !== 'number' && (typeof raw !== 'string' || raw.trim() === '')) {
        return null;
    }
    const id = Number(raw);
    return Number.isInteger(id) && id > 0 ? id : null;
}

function getOrders(req, res, next) {
    const nextStore = {
        lastId: ordersStore.lastId,
        items: [...ordersStore.items]
    };

    if (rotateOrders(nextStore)) {
        try {
            saveJsonAtomic(ordersPath, nextStore);
            ordersStore.items = nextStore.items;
        } catch (err) {
            return next(err);
        }
    }

    const sorted = [...ordersStore.items].sort((a, b) => {
        const diff = (Date.parse(b?.createdAt) || 0) - (Date.parse(a?.createdAt) || 0);
        if (diff !== 0) return diff;
        return (Number(b?.id) || 0) - (Number(a?.id) || 0);
    });

    return res.json(sorted);
}

function editOrderStatus(req, res, next) {
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const id = parseOrderId(body.id);

    if (!id) {
        return res.status(400).json({ error: 'Некорректный ID заказа' });
    }

    const status = typeof body.status === 'string' ? body.status : '';
    if (!ALLOWED_ORDER_STATUSES.has(status)) {
        return res.status(400).json({ error: 'Некорректный статус заказа' });
    }

    const order = ordersStore.items.find(el => Number(el.id) === id);
    if (!order) {
        return res.status(404).json({ error: 'Заказ не найден' });
    }

    const nextStore = {
        lastId: ordersStore.lastId,
        items: ordersStore.items.map(el => (el === order ? { ...el, status } : el))
    };

    try {
        saveJsonAtomic(ordersPath, nextStore);
    } catch (err) {
        return next(err);
    }

    ordersStore.items = nextStore.items;
    return res.json({ message: 'Статус заказа обновлён' });
}

function deleteOrder(req, res, next) {
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const id = parseOrderId(body.id);

    if (!id) {
        return res.status(400).json({ error: 'Некорректный ID заказа' });
    }

    const idx = ordersStore.items.findIndex(el => Number(el.id) === id);
    if (idx === -1) {
        return res.status(404).json({ error: 'Заказ не найден' });
    }

    const nextStore = {
        lastId: ordersStore.lastId,
        items: ordersStore.items.filter((_, i) => i !== idx)
    };

    try {
        saveJsonAtomic(ordersPath, nextStore);
    } catch (err) {
        return next(err);
    }

    ordersStore.items = nextStore.items;
    return res.json({ message: 'Заказ удалён' });
}

function catchError(err, req, res, next) {
    console.error(err);

    if (res.headersSent) {
        return next(err);
    }

    if (err.code === 'LIMIT_FILE_SIZE') {
        return res.status(400).json({ error: 'Файл больше 5 МБ' });
    }

    if (err.code === 'INVALID_FILE_TYPE') {
        return res.status(400).json({ error: 'Разрешены только JPG, PNG, WebP и AVIF' });
    }

    if (err instanceof multer.MulterError) {
        return res.status(400).json({ error: 'Ошибка загрузки файла' });
    }

    if (err.type === 'entity.parse.failed') {
        return res.status(400).json({ error: 'Некорректный формат запроса' });
    }

    res.status(500).json({ error: 'Внутренняя ошибка сервера' });
}

function makeUpload(dir) {
    const ALLOWED_IMAGE_TYPES = {
        'image/jpeg': ['.jpg', '.jpeg'],
        'image/png': ['.png'],
        'image/webp': ['.webp'],
        'image/avif': ['.avif']
    };

    const fileFilter = (req, file, cb) => {
        const mime = String(file.mimetype || '').toLowerCase();
        const ext = path.extname(file.originalname || '').toLowerCase();
        const allowedExts = ALLOWED_IMAGE_TYPES[mime];

        if (allowedExts && allowedExts.includes(ext)) {
            cb(null, true);
        } else {
            const err = new Error('Разрешены только JPG, PNG, WebP и AVIF');
            err.code = 'INVALID_FILE_TYPE';
            cb(err, false);
        }
    };

    if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
    }

    const storage = multer.diskStorage({
        destination: (req, file, cb) => {
            cb(null, dir);
        },
        filename: (req, file, cb) => {
            const ext = path.extname(file.originalname).toLowerCase();
            const safeName = Date.now() + '-' + Math.round(Math.random() * 1e9) + ext;
            cb(null, safeName);
        }
    });

    return multer({ storage, fileFilter, limits: { fileSize: 5 * 1024 * 1024 } });
}

function editContPhot(req, res, next) {
    if (!req.file) {
        return res.status(400).json({ error: 'Выберите фото' });
    }

    const photMain = req.file.filename;
    const oldImg = aboutData.img_bg;
    const nextAboutData = { ...aboutData, img_bg: photMain };

    try {
        saveJsonAtomic(aboutPath, nextAboutData);
    } catch (err) {
        removeFile(req.file.path);
        return next(err);
    }

    Object.assign(aboutData, nextAboutData);

    if (oldImg) removeFile(path.join(aboutDir, oldImg));

    res.json({ message: 'Фото успешно загружено' });
}

const MAX_WORK_TIME_LEN = 33;

function editWorkTime(req, res) {
    const body = req.body && typeof req.body === 'object' ? req.body : {};

    if (typeof body.workTime !== 'string') {
        return res.status(400).json({ error: 'Некорректные данные' });
    }

    const workTime = body.workTime.trim();

    if (!workTime) {
        return res.status(400).json({ error: 'Введите график работы' });
    }

    if (workTime.length > MAX_WORK_TIME_LEN) {
        return res.status(400).json({ error: `График не должен превышать ${MAX_WORK_TIME_LEN} символа` });
    }

    const nextAboutData = { ...aboutData, workTime };

    saveJsonAtomic(aboutPath, nextAboutData);
    Object.assign(aboutData, nextAboutData);

    res.json({ message: 'График работы изменён' });
}

function editAddr(req, res) {
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const nextAboutData = { ...aboutData };

    if (typeof body.addr1 === 'string') nextAboutData.address1 = body.addr1.trim();
    if (typeof body.addr2 === 'string') nextAboutData.address2 = body.addr2.trim();

    saveJsonAtomic(aboutPath, nextAboutData);
    Object.assign(aboutData, nextAboutData);

    res.json({ message: 'Адрес изменён' });
}

function editAbout(req, res, next) {
    const body = req.body && typeof req.body === 'object' ? req.body : {};

    const photo1 = req.files?.photo1?.[0]?.filename || null;
    const photo2 = req.files?.photo2?.[0]?.filename || null;

    const oldImg1 = aboutData.about_img1;
    const oldImg2 = aboutData.about_img2;

    const nextAboutData = { ...aboutData };
    if (typeof body.title1 === 'string') nextAboutData.title_top = body.title1.trim();
    if (typeof body.desc1 === 'string') nextAboutData.desc = body.desc1.trim();
    if (typeof body.title2 === 'string') nextAboutData.about_title = body.title2.trim();
    if (typeof body.desc2 === 'string') nextAboutData.about_desc = body.desc2.trim();

    if (photo1) nextAboutData.about_img1 = photo1;
    if (photo2) nextAboutData.about_img2 = photo2;

    try {
        saveJsonAtomic(aboutPath, nextAboutData);
    } catch (err) {
        removeFile(req.files?.photo1?.[0]?.path);
        removeFile(req.files?.photo2?.[0]?.path);
        return next(err);
    }

    Object.assign(aboutData, nextAboutData);

    if (photo1 && oldImg1) removeFile(path.join(aboutDir, oldImg1));
    if (photo2 && oldImg2) removeFile(path.join(aboutDir, oldImg2));

    res.json({ message: 'Страница «О нас» изменена' });
}

function editProd(req, res, next) {
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const name = typeof body.name === 'string' ? body.name.trim() : '';

    if (!name) {
        removeFile(req.file?.path);
        return res.status(400).json({ error: 'Введите название товара' });
    }

    const price = Number(body.price);
    if (!Number.isFinite(price) || price <= 0) {
        removeFile(req.file?.path);
        return res.status(400).json({ error: 'Введите положительное число' });
    }

    const categorie = Number(body.categorie);
    const catFound = catData.find(el => el.id == categorie);
    if (!catFound) {
        removeFile(req.file?.path);
        return res.status(400).json({ error: 'Выберите категорию' });
    }

    const photoName = req.file ? req.file.filename : null;
    const id = body.id;
    const prod = prodData.find(el => el.id == id);

    if (!prod) {
        removeFile(req.file?.path);
        return res.status(404).json({ error: 'Товар не найден' });
    }
    const oldImg = prod.img;

    const updatedProd = {
        ...prod,
        title: name,
        price,
        categorie
    };
    if (typeof body.desc === 'string') updatedProd.desc = body.desc.trim();
    if (photoName) updatedProd.img = photoName;
    if (body.active !== undefined) {
        updatedProd.active = (body.active == 'false') ? false : true;
    }

    const nextProdData = prodData.map(el => (el === prod ? updatedProd : el));

    try {
        saveJsonAtomic(prodPath, nextProdData);
    } catch (err) {
        removeFile(req.file?.path);
        return next(err);
    }

    Object.assign(prod, updatedProd);

    if (photoName && oldImg) removeFile(path.join(prodDir, oldImg));

    res.json({
        message: 'Файл успешно загружен',
    });
}

function addProd(req, res, next) {
    if (!req.file) {
        return res.status(400).json({ error: 'Выберите фото' });
    }

    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const name = typeof body.name === 'string' ? body.name.trim() : '';

    if (!name) {
        removeFile(req.file?.path);
        return res.status(400).json({ error: 'Введите название товара' });
    }

    const price = Number(body.price);
    if (!Number.isFinite(price) || price <= 0) {
        removeFile(req.file?.path);
        return res.status(400).json({ error: 'Введите положительное число' });
    }

    const desc = typeof body.desc === 'string' ? body.desc.trim() : '';
    const categorie = Number(body.categorie);
    const photoName = req.file.filename;
    const catFound = catData.find(el => el.id == categorie);

    if (!catFound) {
        removeFile(req.file?.path);
        return res.status(400).json({ error: 'Выберите категорию' });
    }

    const id = getNextId(prodData);
    const newProd = { id, title: name, img: photoName, active: true, desc, price, categorie };
    const nextProdData = [...prodData, newProd];

    try {
        saveJsonAtomic(prodPath, nextProdData);
    } catch (err) {
        removeFile(req.file?.path);
        return next(err);
    }

    prodData.push(newProd);

    res.json({
        message: 'Файл успешно загружен',
        filename: req.file.filename,
        path: req.file.path,
        size: req.file.size
    });
}

function deleteProd(req, res, next) {
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const id = Number(body.id);

    if (!Number.isInteger(id) || id <= 0) {
        return res.status(400).json({ error: 'Некорректный ID товара' });
    }

    const idx = prodData.findIndex(el => Number(el.id) === id);
    if (idx === -1) {
        return res.status(404).json({ error: 'Товар не найден' });
    }

    const nextProdData = prodData.filter((_, i) => i !== idx);

    try {
        saveJsonAtomic(prodPath, nextProdData);
    } catch (err) {
        return next(err);
    }

    const [removedProd] = prodData.splice(idx, 1);
    const oldImg = removedProd.img;
    const isImgUsed = oldImg && prodData.some(el => el.img === oldImg);

    if (oldImg && !isImgUsed) {
        removeFile(path.join(prodDir, path.basename(oldImg)));
    }

    res.json({ message: 'Товар удалён' });
}

function deleteCat(req, res, next) {
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const id = Number(body.id);

    if (!Number.isInteger(id) || id <= 0) {
        return res.status(400).json({ error: 'Некорректный ID категории' });
    }

    const idx = catData.findIndex(el => Number(el.id) === id);
    if (idx === -1) {
        return res.status(404).json({ error: 'Категория не найдена' });
    }

    const linkedCount = prodData.filter(el => Number(el.categorie) === id).length;
    if (linkedCount > 0) {
        return res.status(400).json({
            error: `Нельзя удалить категорию: в ней есть блюда (${linkedCount} шт.). Сначала удалите их или перенесите в другую категорию.`
        });
    }

    const nextCatData = catData.filter((_, i) => i !== idx);

    try {
        saveJsonAtomic(catPath, nextCatData);
    } catch (err) {
        return next(err);
    }

    const [removedCat] = catData.splice(idx, 1);
    const oldImg = removedCat.img;
    const isImgUsed = oldImg && catData.some(el => el.img === oldImg);

    if (oldImg && !isImgUsed) {
        removeFile(path.join(catDir, path.basename(oldImg)));
    }

    res.json({ message: 'Категория удалена' });
}

function editCat(req, res, next) {
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const name = typeof body.name === 'string' ? body.name.trim() : '';

    if (!name) {
        removeFile(req.file?.path);
        return res.status(400).json({ error: 'Введите название категории' });
    }

    const photoName = req.file ? req.file.filename : null;
    const id = body.id;
    const cat = catData.find(el => el.id == id);

    if (!cat) {
        removeFile(req.file?.path);
        return res.status(404).json({ error: 'Категория не найдена' });
    }
    const oldImg = cat.img;

    const updatedCat = {
        ...cat,
        title: name
    };
    if (photoName) updatedCat.img = photoName;
    if (body.active !== undefined) {
        updatedCat.active = (body.active == 'false') ? false : true;
    }

    const nextCatData = catData.map(el => (el === cat ? updatedCat : el));

    try {
        saveJsonAtomic(catPath, nextCatData);
    } catch (err) {
        removeFile(req.file?.path);
        return next(err);
    }

    Object.assign(cat, updatedCat);

    if (photoName && oldImg) removeFile(path.join(catDir, oldImg));

    res.json({
        message: 'Файл успешно загружен',
    });
}

function addCat(req, res, next) {
    if (!req.file) {
        return res.status(400).json({ error: 'Выберите фото' });
    }

    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const name = typeof body.name === 'string' ? body.name.trim() : '';

    if (!name) {
        removeFile(req.file?.path);
        return res.status(400).json({ error: 'Введите название категории' });
    }

    const photoName = req.file.filename;
    const id = getNextId(catData);
    const newCat = { id, title: name, img: photoName, active: true };
    const nextCatData = [...catData, newCat];

    try {
        saveJsonAtomic(catPath, nextCatData);
    } catch (err) {
        removeFile(req.file?.path);
        return next(err);
    }

    catData.push(newCat);

    res.json({
        message: 'Файл успешно загружен',
        filename: req.file.filename,
        path: req.file.path,
        size: req.file.size
    });
}

function editPhones(req, res) {
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const phones = body.phones;
    if (!Array.isArray(phones)) {
        return res.status(400).json({ error: 'Некорректные данные' });
    }
    const cleanPhones = phones.map(item => {
        const tel = String(item?.tel || '').replace(/[^\d+]/g, '');
        const view = String(item?.view || '').trim();
        return {
            tel,
            view: view || tel
        };
    });

    const nextAboutData = { ...aboutData, phones: cleanPhones };
    saveJsonAtomic(aboutPath, nextAboutData);
    aboutData.phones = cleanPhones;

    res.json({ message: 'Телефоны изменены' });
}

function editSet(req, res) {
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const nextAboutData = { ...aboutData };

    const socialFields = [
        { bodyKey: 'tg', dataKey: 'telegram', label: 'Телеграм', example: 'https://t.me/username' },
        { bodyKey: 'wts', dataKey: 'wts', label: 'WhatsApp', example: 'https://wa.me/79990000000' },
        { bodyKey: 'max', dataKey: 'max', label: 'Макс', example: 'https://max.ru/username' }
    ];

    for (const { bodyKey, dataKey, label, example } of socialFields) {
        if (body[bodyKey] === undefined) continue;
        if (typeof body[bodyKey] !== 'string') {
            return res.status(400).json({ error: `Некорректное значение поля «${label}»` });
        }

        const raw = body[bodyKey].trim();
        if (!raw) {
            nextAboutData[dataKey] = '';
            continue;
        }

        const normalized = normalizeSocialUrl(raw);
        if (!normalized) {
            return res.status(400).json({
                error: `Некорректная ссылка в поле «${label}». Укажите полную ссылку вида ${example} (или оставьте поле пустым)`
            });
        }

        nextAboutData[dataKey] = normalized;
    }

    saveJsonAtomic(aboutPath, nextAboutData);
    Object.assign(aboutData, nextAboutData);

    res.json({
        message: 'Настройки изменены',
    });
}

function getSet(req, res) {
    res.json(aboutData);
}

function getProd(req, res) {
    res.json(prodData);
}

function getCat(req, res) {
    res.json(catData);
}

const loginAttempts = new Map();
const MAX_LOGIN_ATTEMPTS = 10;
const LOGIN_WINDOW_MS = 15 * 60 * 1000; // 15 минут

async function checkAuth(req, res) {
    try {
        const ip = req.ip || req.socket.remoteAddress || 'unknown';
        const now = Date.now();

        if (loginAttempts.size > 500) {
            for (const [key, val] of loginAttempts) {
                if (now > val.resetAt) loginAttempts.delete(key);
            }
        }

        let record = loginAttempts.get(ip);
        if (record && now > record.resetAt) {
            loginAttempts.delete(ip);
            record = null;
        }

        if (record && record.count >= MAX_LOGIN_ATTEMPTS) {
            const waitMin = Math.ceil((record.resetAt - now) / 60000);
            return res.status(429).send(`Слишком много попыток. Попробуйте через ${waitMin} мин.`);
        }

        const body = req.body && typeof req.body === 'object' ? req.body : {};
        const login = typeof body.login === 'string' ? body.login : '';
        const pass = typeof body.pass === 'string' ? body.pass : '';
        const remember = Boolean(body.remember);

        if (!adminLogin || !adminPasswordHash) {
            console.error('Не заданы переменные окружения ADMIN_LOGIN или ADMIN_PASSWORD_HASH');
            return res.status(500).send('Ошибка настройки авторизации');
        }

        const passOk = await bcrypt.compare(pass, adminPasswordHash);

        if (login === adminLogin && passOk) {
            loginAttempts.delete(ip);
            req.session.isAdmin = true;
            if (remember) req.session.cookie.maxAge = 30 * 24 * 60 * 60 * 1000;
            return res.send('Успешно');
        }

        if (!record) {
            loginAttempts.set(ip, { count: 1, resetAt: now + LOGIN_WINDOW_MS });
        } else {
            record.count += 1;
        }

        return res.status(401).send('Неверно');
    } catch (err) {
        console.error(err);
        return res.status(500).send('Внутренняя ошибка сервера');
    }
}

function adminLogout(req, res) {
    if (!req.session) {
        return res.redirect('/admin/auth');
    }

    req.session.destroy(err => {
        if (err) console.error(err);
        res.clearCookie('connect.sid', {
            path: '/',
            httpOnly: true,
            sameSite: 'lax',
            secure: isProd
        });
        res.redirect('/admin/auth');
    });
}

function adminSet(req, res) {
    res.render('admin_set.hbs', {
        pageTitle: 'Админка — Настройки',
        pageStyles: ['admin.css']
    });
}

function adminProd(req, res) {
    res.render('admin_prod.hbs', {
        aboutData,
        catData,
        prodData,
        pageTitle: 'Админка — Товары',
        pageStyles: ['admin.css']
    });
}

function adminCat(req, res) {
    res.render('admin_cat.hbs', {
        pageTitle: 'Админка — Категории',
        pageStyles: ['admin.css']
    });
}

function adminOrders(req, res) {
    res.render('admin_orders.hbs', {
        pageTitle: 'Админка — Заказы',
        pageStyles: ['admin.css']
    });
}

function auth(req, res) {
    res.set('Cache-Control', 'no-store');
    if (req.session && req.session.isAdmin) {
        return res.redirect('/admin/categories');
    }
    res.render('auth.hbs', {
        pageTitle: 'Вход в админ-панель',
        pageStyles: ['auth.css']
    });
}

function category(req, res) {
    const currentId = Number(req.query.id);

    const activeCats = catData
        .filter(el => el.active)
        .map(el => ({
            ...el,
            isCurrent: el.id === currentId
        }));

    const currentCat = activeCats.find(el => el.id === currentId) || null;

    const categoryProducts = currentCat
        ? prodData.filter(el => Number(el.categorie) === currentCat.id && el.active)
        : [];

    if (!currentCat) {
        res.status(404);
    }

    res.render('category.hbs', {
        aboutData,
        catData,
        activeCats,
        currentCat,
        categoryProducts,
        pageTitle: currentCat ? `${currentCat.title} — Столовая № 1` : 'Категория не найдена — Столовая № 1',
        pageStyles: ['header.css', 'footer.css', 'products.css']
    });
}

function contact(req, res) {
    res.render('contact.hbs', {
        aboutData,
        catData,
        prodData,
        pageTitle: 'Контакты — Столовая № 1',
        pageStyles: ['header.css', 'footer.css', 'contact.css']
    });
}

function privacyPage(req, res) {
    res.render('privacy.hbs', {
        aboutData,
        catData,
        pageTitle: 'Политика конфиденциальности — Столовая № 1',
        pageStyles: ['header.css', 'footer.css', 'privacy.css']
    });
}

function cartPage(req, res) {
    res.render('cart.hbs', {
        aboutData,
        catData,
        pageTitle: 'Корзина — Столовая № 1',
        pageStyles: ['header.css', 'footer.css', 'cart.css']
    });
}

function about(req, res) {
    res.render('about.hbs', {
        aboutData,
        catData,
        prodData,
        pageTitle: 'О нас — Столовая № 1',
        pageStyles: ['header.css', 'footer.css', 'about.css']
    });
}

function index(req, res) {
    res.render('index.hbs', {
        aboutData,
        catData,
        prodData,
        pageTitle: 'Столовая № 1 в Дербенте',
        pageStyles: ['header.css', 'footer.css', 'main.css']
    });
}

const PORT = Number(process.env.PORT) || 3000;
const HOST = process.env.HOST || '127.0.0.1';

function listen() {
    console.log(`Servak sluhaet http://${HOST}:${PORT}`);
}

// 10. ЗАПУСК СЕРВЕРА СТРОГО В САМОМ КОНЦЕ ФАЙЛА
app.listen(PORT, HOST, listen);