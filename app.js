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
const bodyParser = require('body-parser');
const uep = bodyParser.urlencoded({ extended: false });
const aboutData = require('./db/about.json');
const catData = require('./db/categories.json');
const prodData = require('./db/products.json');
const { emitWarning } = require('process');

// 2. ПОДГОТОВКА ПАПКИ И MULTER ДЛЯ ЗАГРУЗКИ ФОТО

const catDir = path.join(__dirname, 'static', 'img', 'categories');
const prodDir = path.join(__dirname, 'static', 'img', 'products');
const aboutDir = path.join(__dirname, 'static', 'img', 'about');
const uploadCat = makeUpload(catDir);
const uploadAbout = makeUpload(aboutDir);
const uploadProd = makeUpload(prodDir);




// if (!fs.existsSync(catDir)) {
//     fs.mkdirSync(catDir, { recursive: true });
// }

// const storage = multer.diskStorage({
//     destination: (req, file, cb) => {
//         cb(null, catDir);
//     },
//     filename: (req, file, cb) => {
//         const ext = path.extname(file.originalname).toLowerCase();
//         const safeName = Date.now() + '-' + Math.round(Math.random() * 1e9) + ext;
//         cb(null, safeName);
//     }
// });



// const upload = multer({
//     storage,
//     fileFilter,
//     limits: { fileSize: 5 * 1024 * 1024 } // 5 МБ
// });

// 3. СТАТИКА ИДЕТ САМОЙ ПЕРВОЙ (чтобы картинки отдавались мгновенно без сессий)
app.use(express.static(path.join(__dirname, 'static')));

// 4. ПАРСЕРЫ ТЕЛА ЗАПРОСА
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// 5. СЕССИИ (подключаются только после статики)
app.use(session({
    store: new FileStore({
        path: path.join(__dirname, 'sessions'),
        ttl: 30 * 24 * 60 * 60,
        reapInterval: 24 * 60 * 60
    }),
    secret: process.env.SESSION_SECRET || '8f9d2a7b4c1e6f039a8b5d2c7e4f1a098b7c6d5e4f3a2b1c0d9e8f7a6b5c4d3e',
    resave: false,
    saveUninitialized: false,
    cookie: {
        httpOnly: true,
        sameSite: 'lax'
    }
}));

// 6. НАСТРОЙКА ШАБЛОНИЗАТОРА HBS И ХЕЛПЕРОВ
app.set('view engine', 'hbs');
hbs.registerPartials(path.join(__dirname, 'views', 'partials'));



// 7. MIDDLEWARE И ПРОВЕРКА АВТОРИЗАЦИИ
app.use((req, res, next) => {
    res.locals.req = req;
    res.locals.activeNav = {
        cat: req.path.startsWith('/admin/categories'),
        prod: req.path.startsWith('/admin/products'),
        set: req.path.startsWith('/admin/settings'),
    };
    next();
});

function requireAuth(req, res, next) {
    if (req.session && req.session.isAdmin) return next();
    if (req.method === 'GET') return res.redirect('/admin/auth');
    res.status(401).json({ error: 'Требуется авторизация' });
}

// 8. МАРШРУТЫ (РОУТЫ)
app.post('/edit_cont_phot', requireAuth, uploadAbout.fields([
    { name: 'photMain', maxCount: 1 },
    { name: 'phot1', maxCount: 1 },
    { name: 'phot2', maxCount: 1 },
    { name: 'phot3', maxCount: 1 },
    { name: 'phot4', maxCount: 1 }
]), editContPhot);
app.post('/edit_addr', requireAuth, editAddr);
app.post('/edit_about', requireAuth, uploadAbout.fields([
    { name: 'photo1', maxCount: 1 },
    { name: 'photo2', maxCount: 1 }
]), editAbout);
app.post('/edit_prod', requireAuth, uploadProd.single('photo'), editProd);
app.post('/add_prod', requireAuth, uploadProd.single('photo'), addProd);
app.post('/edit_cat', requireAuth, uploadCat.single('photo'), editCat);
app.post('/add_cat', requireAuth, uploadCat.single('photo'), addCat);
app.post('/edit_phones', requireAuth, editPhones);
app.post('/edit_set', requireAuth, editSet);
// app.post('/edit_set', uep, editSet);
app.get('/get_set', requireAuth, getSet);
app.get('/get_prod', requireAuth, getProd);
app.get('/get_cat', requireAuth, getCat);
app.post('/check_auth', checkAuth);

app.use('/admin/auth', auth);
app.use('/admin', requireAuth);
app.use('/admin/settings', adminSet);
app.use('/admin/products', adminProd);
app.use('/admin/categories', adminCat);

app.use('/category', category);
app.use('/contact', contact);
app.use('/about', about);
app.use('/', index);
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

function catchError(err, req, res, next) {
    console.error(err);

    if (res.headersSent) {
        return next(err);
    }

    if (err.code === 'LIMIT_FILE_SIZE') {
        return res.status(400).json({ error: 'Файл больше 5 МБ' });
    }

    if (err.code === 'INVALID_FILE_TYPE') {
        return res.status(400).json({ error: 'Разрешены только изображения, кроме HEIC и SVG!' });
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

function editContPhot(req, res) {
    const photMain = req.files?.photMain?.[0]?.filename || null;
    const phot1 = req.files?.phot1?.[0]?.filename || null;
    const phot2 = req.files?.phot2?.[0]?.filename || null;
    const phot3 = req.files?.phot3?.[0]?.filename || null;
    const phot4 = req.files?.phot4?.[0]?.filename || null;

    const oldImg1 = aboutData.img_bg;
    const oldImg2 = aboutData.cont_img1;
    const oldImg3 = aboutData.cont_img2;
    const oldImg4 = aboutData.cont_img3;
    const oldImg5 = aboutData.cont_img4;

    if (photMain) aboutData.img_bg = photMain;
    if (phot1) aboutData.cont_img1 = phot1;
    if (phot2) aboutData.cont_img2 = phot2;
    if (phot3) aboutData.cont_img3 = phot3;
    if (phot4) aboutData.cont_img4 = phot4;


    // Сначала пишем в JSON, потом отправляем ответ клиенту
    fs.writeFileSync(path.join(__dirname, 'db', 'about.json'), JSON.stringify(aboutData, null, 2));

    if (photMain && oldImg1) removeFile(path.join(aboutDir, oldImg1));
    if (phot1 && oldImg2) removeFile(path.join(aboutDir, oldImg2));
    if (phot2 && oldImg3) removeFile(path.join(aboutDir, oldImg3));
    if (phot3 && oldImg4) removeFile(path.join(aboutDir, oldImg4));
    if (phot4 && oldImg5) removeFile(path.join(aboutDir, oldImg5));


    res.json({ message: 'Фотографии успешно загружены' });
}

function editAddr(req, res) {
    const body = req.body && typeof req.body === 'object' ? req.body : {};

    if (typeof body.addr1 === 'string') aboutData.address1 = body.addr1.trim();
    if (typeof body.addr2 === 'string') aboutData.address2 = body.addr2.trim();

    fs.writeFileSync(path.join(__dirname, 'db', 'about.json'), JSON.stringify(aboutData, null, 2));

    res.json({ message: 'Страница «О нас» изменена' });
}

function editAbout(req, res) {
    const body = req.body && typeof req.body === 'object' ? req.body : {};

    const photo1 = req.files?.photo1?.[0]?.filename || null;
    const photo2 = req.files?.photo2?.[0]?.filename || null;

    const oldImg1 = aboutData.about_img1;
    const oldImg2 = aboutData.about_img2;

    if (typeof body.title1 === 'string') aboutData.title_top = body.title1.trim();
    if (typeof body.desc1 === 'string') aboutData.desc = body.desc1.trim();
    if (typeof body.title2 === 'string') aboutData.about_title = body.title2.trim();
    if (typeof body.desc2 === 'string') aboutData.about_desc = body.desc2.trim();

    if (photo1) aboutData.about_img1 = photo1;
    if (photo2) aboutData.about_img2 = photo2;

    fs.writeFileSync(path.join(__dirname, 'db', 'about.json'), JSON.stringify(aboutData, null, 2));

    if (photo1 && oldImg1) removeFile(path.join(aboutDir, oldImg1));
    if (photo2 && oldImg2) removeFile(path.join(aboutDir, oldImg2));

    res.json({ message: 'Страница «О нас» изменена' });
}

function editProd(req, res) {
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

    prod.title = name;
    prod.price = price;
    if (typeof body.desc === 'string') prod.desc = body.desc.trim();
    prod.categorie = categorie;
    if (photoName) prod.img = photoName;
    if (body.active !== undefined) {
        prod.active = (body.active == 'false') ? false : true;
    }

    // Сначала пишем в JSON, потом отправляем ответ клиенту
    fs.writeFileSync(path.join(__dirname, 'db', 'products.json'), JSON.stringify(prodData, null, 2));

    if (photoName && oldImg) removeFile(path.join(prodDir, oldImg));

    res.json({
        message: 'Файл успешно загружен',
    });
}

function addProd(req, res) {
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

    prodData.push({ id, title: name, img: photoName, active: true, desc, price, categorie });

    // Сначала пишем в JSON, потом отправляем ответ клиенту
    fs.writeFileSync(path.join(__dirname, 'db', 'products.json'), JSON.stringify(prodData, null, 2));

    res.json({
        message: 'Файл успешно загружен',
        filename: req.file.filename,
        path: req.file.path,
        size: req.file.size
    });
}

function editCat(req, res) {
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

    cat.title = name;
    if (photoName) cat.img = photoName;
    if (body.active !== undefined) {
        cat.active = (body.active == 'false') ? false : true;
    }

    // Сначала пишем в JSON, потом отправляем ответ клиенту
    fs.writeFileSync(path.join(__dirname, 'db', 'categories.json'), JSON.stringify(catData, null, 2));

    if (photoName && oldImg) removeFile(path.join(catDir, oldImg));

    res.json({
        message: 'Файл успешно загружен',
    });
}

function addCat(req, res) {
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

    catData.push({ id, title: name, img: photoName, active: true });

    // Сначала пишем в JSON, потом отправляем ответ клиенту
    fs.writeFileSync(path.join(__dirname, 'db', 'categories.json'), JSON.stringify(catData, null, 2));

    res.json({
        message: 'Файл успешно загружен',
        filename: req.file.filename,
        path: req.file.path,
        size: req.file.size
    });
}

function editPhones(req, res) {
    const phones = req.body.phones;
    if (!Array.isArray(phones)) {
        return res.status(400).json({ error: 'Некорректные данные' });
    }
    const cleanPhones = phones.map(item => {
        const tel = String(item.tel || '').replace(/[^\d+]/g, '');
        const view = String(item.view || '').trim();
        return {
            tel,
            view: view || tel
        };
    })
    // .filter(item => item.tel);

    aboutData.phones = cleanPhones;

    fs.writeFileSync(path.join(__dirname, 'db', 'about.json'), JSON.stringify(aboutData, null, 2));

    res.json({ message: 'Телефоны изменены' });
}

function editSet(req, res) {
    const body = req.body && typeof req.body === 'object' ? req.body : {};

    if (typeof body.tg === 'string') aboutData.telegram = body.tg.trim();
    if (typeof body.wts === 'string') aboutData.wts = body.wts.trim();
    if (typeof body.max === 'string') aboutData.max = body.max.trim();

    // Сначала пишем в JSON, потом отправляем ответ клиенту
    fs.writeFileSync(path.join(__dirname, 'db', 'about.json'), JSON.stringify(aboutData));

    res.json({
        message: 'Настройки изменены',
    });
}

function getSet(req, res) {
    const { auth, ...safeAboutData } = aboutData;
    res.json(safeAboutData);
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

        const authCfg = aboutData?.auth;
        if (!authCfg?.login || !authCfg?.passwordHash) {
            console.error('Не настроен блок aboutData.auth');
            return res.status(500).send('Ошибка настройки авторизации');
        }

        const passOk = await bcrypt.compare(pass, authCfg.passwordHash);

        if (login === authCfg.login && passOk) {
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

function adminSet(req, res) {
    res.render('admin_set.hbs');
}

function adminProd(req, res) {
    res.render('admin_prod.hbs', { aboutData, catData, prodData });
}

function adminCat(req, res) {
    res.render('admin_cat.hbs');
}

function auth(req, res) {
    res.render('auth.hbs');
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
        categoryProducts
    });

    // res.render('category.hbs', { aboutData, catData, prodData });
}

function contact(req, res) {
    res.render('contact.hbs', { aboutData, catData, prodData });
}

function about(req, res) {
    res.render('about.hbs', { aboutData, catData, prodData });
}

function index(req, res) {
    res.render('index.hbs', { aboutData, catData, prodData });
}

function listen() {
    console.log('Servak sluhaet');
}

// 10. ЗАПУСК СЕРВЕРА СТРОГО В САМОМ КОНЦЕ ФАЙЛА
app.listen(3000, listen);
