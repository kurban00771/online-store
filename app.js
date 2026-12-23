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
// const bodyParser = require('body-parser');
// const uep = bodyParser.urlencoded({ extended: false });
const aboutData = require('./db/about.json');
const catData = require('./db/categories.json');
const prodData = require('./db/products.json');
// const { emitWarning } = require('process');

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
    res.locals.req = req;
    res.locals.currentYear = new Date().getFullYear();
    res.locals.activeNav = {
        home: req.path === '/',
        about: req.path === '/about',
        contact: req.path === '/contact',
        cat: req.path.startsWith('/admin/categories'),
        prod: req.path.startsWith('/admin/products'),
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
app.post('/check_auth', checkAuth);

app.get('/admin/auth', auth);
app.post('/admin/logout', adminLogout);
app.use('/admin', requirePageAuth);
app.get('/admin', (req, res) => res.redirect('/admin/categories'));
app.get('/admin/settings', adminSet);

app.get('/admin/products', adminProd);
app.get('/admin/categories', adminCat);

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

const aboutPath = path.join(__dirname, 'db', 'about.json');
const catPath = path.join(__dirname, 'db', 'categories.json');
const prodPath = path.join(__dirname, 'db', 'products.json');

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