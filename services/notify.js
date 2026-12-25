'use strict';

const nodemailer = require('nodemailer');

const REQUEST_TIMEOUT_MS = 7000;

let cachedTransporter = null;
let cachedTransportKey = '';

/**
 * Экранирование спецсимволов для Telegram HTML (parse_mode: 'HTML').
 */
function escapeTgHtml(str) {
  return String(str ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;');
}

/**
 * Экранирование спецсимволов для HTML-писем.
 */
function escapeEmailHtml(str) {
  return escapeTgHtml(str)
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

/**
 * Удаляет секрет из строки ошибки перед записью в лог.
 */
function redactSecret(message, secret) {
  const text = String(message || 'Unknown error');
  if (!secret) return text;
  return text.replaceAll(secret, '[REDACTED]');
}

/**
 * Форматирует ISO-дату в российский формат: '24.12.2026, 15:30'.
 */
function formatOrderDate(isoString) {
  const date = isoString ? new Date(isoString) : new Date();
  if (Number.isNaN(date.getTime())) {
    return String(isoString || '');
  }

  const options = {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  };

  const timeZone = (process.env.ORDER_TIMEZONE || '').trim();
  if (timeZone) {
    options.timeZone = timeZone;
  }

  try {
    return new Intl.DateTimeFormat('ru-RU', options).format(date);
  } catch {
    delete options.timeZone;
    return new Intl.DateTimeFormat('ru-RU', options).format(date);
  }
}

/**
 * Формирует тему письма.
 */
function formatOrderEmailSubject(order) {
  return `Новый заказ №${order.id} на ${Number(order.total)} ₽`;
}

/**
 * Формирует HTML-сообщение для Telegram (полные данные заказа).
 */
function formatOrderTelegramHtml(order) {
  const isDelivery = order.delivery?.type === 'delivery';
  const address = String(order.delivery?.address || '').trim();
  const deliveryLine = isDelivery
    ? `Доставка${address ? ` — ${escapeTgHtml(address)}` : ''}`
    : 'Самовывоз';

  const lines = [
    `<b>Новый заказ №${escapeTgHtml(order.id)}</b>`,
    `Время: ${escapeTgHtml(formatOrderDate(order.createdAt))}`,
    `Клиент: ${escapeTgHtml(order.customer?.name)}, ${escapeTgHtml(order.customer?.phone)}`,
    `Получение: ${deliveryLine}`,
  ];

  const comment = String(order.delivery?.comment || '').trim();
  if (comment) {
    lines.push(`Комментарий: ${escapeTgHtml(comment)}`);
  }

  lines.push('', '<b>Состав заказа:</b>');

  const items = Array.isArray(order.items) ? order.items : [];
  items.forEach((item, index) => {
    lines.push(
      `${index + 1}. ${escapeTgHtml(item.title)} × ${Number(item.qty)} шт. = ${Number(item.sum)} ₽`
    );
  });

  lines.push('', `<b>Итого: ${Number(order.total)} ₽</b>`);

  return lines.join('\n');
}

/**
 * Формирует текстовую версию письма.
 */
function formatOrderEmailText(order) {
  const isDelivery = order.delivery?.type === 'delivery';
  const address = String(order.delivery?.address || '').trim();
  const deliveryLine = isDelivery
    ? `Доставка${address ? ` — ${address}` : ''}`
    : 'Самовывоз';

  const lines = [
    `Новый заказ №${order.id}`,
    `Время: ${formatOrderDate(order.createdAt)}`,
    `Клиент: ${order.customer?.name || ''}, ${order.customer?.phone || ''}`,
    `Получение: ${deliveryLine}`,
  ];

  const comment = String(order.delivery?.comment || '').trim();
  if (comment) {
    lines.push(`Комментарий: ${comment}`);
  }

  lines.push('', 'Состав заказа:');

  const items = Array.isArray(order.items) ? order.items : [];
  items.forEach((item, index) => {
    lines.push(
      `${index + 1}. ${item.title} × ${Number(item.qty)} шт. = ${Number(item.sum)} ₽`
    );
  });

  lines.push('', `Итого: ${Number(order.total)} ₽`);

  return lines.join('\n');
}

/**
 * Формирует HTML-версию письма.
 */
function formatOrderEmailHtml(order) {
  const isDelivery = order.delivery?.type === 'delivery';
  const address = String(order.delivery?.address || '').trim();
  const deliveryHtml = isDelivery
    ? `Доставка${address ? ` — ${escapeEmailHtml(address)}` : ''}`
    : 'Самовывоз';

  const comment = String(order.delivery?.comment || '').trim();
  const commentRow = comment
    ? `<p style="margin: 4px 0;"><strong>Комментарий:</strong> ${escapeEmailHtml(comment)}</p>`
    : '';

  const items = Array.isArray(order.items) ? order.items : [];
  const itemsHtml = items
    .map(
      (item, index) =>
        `<li style="margin: 4px 0;">${index + 1}. ${escapeEmailHtml(item.title)} &times; ${Number(item.qty)} шт. = ${Number(item.sum)} ₽</li>`
    )
    .join('');

  return `
    <div style="font-family: Arial, sans-serif; font-size: 15px; line-height: 1.5; color: #222;">
      <h2 style="margin: 0 0 12px;">Новый заказ №${escapeEmailHtml(order.id)}</h2>
      <p style="margin: 4px 0;"><strong>Время:</strong> ${escapeEmailHtml(formatOrderDate(order.createdAt))}</p>
      <p style="margin: 4px 0;"><strong>Клиент:</strong> ${escapeEmailHtml(order.customer?.name)}, ${escapeEmailHtml(order.customer?.phone)}</p>
      <p style="margin: 4px 0;"><strong>Получение:</strong> ${deliveryHtml}</p>
      ${commentRow}
      <h3 style="margin: 16px 0 8px;">Состав заказа</h3>
      <ul style="list-style: none; padding: 0; margin: 0;">
        ${itemsHtml}
      </ul>
      <p style="margin: 16px 0 0; font-size: 17px;"><strong>Итого: ${Number(order.total)} ₽</strong></p>
    </div>
  `.trim();
}

/**
 * Отправка уведомления в Telegram через встроенный fetch.
 * @returns {Promise<'sent' | 'failed' | 'skipped'>}
 */
async function sendTelegram(order) {
  const token = (process.env.TG_BOT_TOKEN || '').trim();
  const chatId = (process.env.TG_CHAT_ID || '').trim();

  if (!token || !chatId) {
    return 'skipped';
  }

  const url = `https://api.telegram.org/bot${token}/sendMessage`;

  try {
    const response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: chatId,
        text: formatOrderTelegramHtml(order),
        parse_mode: 'HTML',
        disable_web_page_preview: true,
      }),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });

    const data = await response.json().catch(() => null);

    if (!response.ok || data?.ok !== true) {
      console.error(
        `[notify:telegram] Ошибка API (HTTP ${response.status}):`,
        data?.description || 'Нет описания ошибки'
      );
      return 'failed';
    }

    return 'sent';
  } catch (err) {
    console.error(
      '[notify:telegram] Сбой отправки:',
      redactSecret(err?.message, token)
    );
    return 'failed';
  }
}

/**
 * Лениво создаёт и кэширует SMTP-транспортер.
 * При смене env-переменных (например, в тестах) пересоздаёт экземпляр.
 */
function getEmailTransporter() {
  const host = (process.env.SMTP_HOST || '').trim();
  const user = (process.env.SMTP_USER || '').trim();
  const pass = (process.env.SMTP_PASS || '').trim();

  if (!host || !user || !pass) {
    return null;
  }

  const port = Number(process.env.SMTP_PORT) || 465;
  const rawSecure = (process.env.SMTP_SECURE || '').trim().toLowerCase();
  const secure = rawSecure !== '' ? rawSecure === 'true' : port === 465;

  const configKey = JSON.stringify({ host, port, secure, user, pass });

  if (!cachedTransporter || cachedTransportKey !== configKey) {
    cachedTransporter = nodemailer.createTransport({
      host,
      port,
      secure,
      auth: { user, pass },
      connectionTimeout: REQUEST_TIMEOUT_MS,
      greetingTimeout: REQUEST_TIMEOUT_MS,
      socketTimeout: REQUEST_TIMEOUT_MS,
    });
    cachedTransportKey = configKey;
  }

  return { transporter: cachedTransporter, user, pass };
}

/**
 * Отправка уведомления на почту через SMTP.
 * @returns {Promise<'sent' | 'failed' | 'skipped'>}
 */
async function sendEmail(order) {
  const transportBundle = getEmailTransporter();

  if (!transportBundle) {
    return 'skipped';
  }

  const { transporter, user, pass } = transportBundle;
  const from = (process.env.SMTP_FROM || '').trim() || user;
  const to = (process.env.ORDER_EMAIL_TO || '').trim() || user;

  try {
    await transporter.sendMail({
      from,
      to,
      subject: formatOrderEmailSubject(order),
      text: formatOrderEmailText(order),
      html: formatOrderEmailHtml(order),
    });

    return 'sent';
  } catch (err) {
    console.error(
      '[notify:email] Сбой отправки:',
      redactSecret(err?.message, pass)
    );
    return 'failed';
  }
}

/**
 * Реестр каналов уведомлений.
 * Для добавления MAX в будущем достаточно реализовать sendMax(order)
 * и добавить сюда строку `max: sendMax`.
 */
const CHANNELS = {
  telegram: sendTelegram,
  email: sendEmail,
};

/**
 * Единая точка входа: отправляет заказ во все каналы параллельно.
 * @returns {Promise<{ telegram: 'sent'|'failed'|'skipped', email: 'sent'|'failed'|'skipped' }>}
 */
async function sendOrderNotifications(order) {
  const entries = Object.entries(CHANNELS);
  const settled = await Promise.allSettled(
    entries.map(([, handler]) => handler(order))
  );

  const result = {};

  entries.forEach(([channelName], index) => {
    const outcome = settled[index];
    if (outcome.status === 'fulfilled') {
      result[channelName] = outcome.value;
    } else {
      console.error(
        `[notify:${channelName}] Необработанная ошибка:`,
        outcome.reason?.message || outcome.reason
      );
      result[channelName] = 'failed';
    }
  });

  return result;
}

module.exports = {
  escapeTgHtml,
  formatOrderDate,
  formatOrderTelegramHtml,
  formatOrderEmailText,
  formatOrderEmailHtml,
  sendTelegram,
  sendEmail,
  sendOrderNotifications,
};