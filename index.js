const TelegramBot = require('node-telegram-bot-api');
const http = require('http');

const TOKEN = process.env.BOT_TOKEN;
const ADMIN_CHAT_ID = process.env.ADMIN_CHAT_ID;

if (!TOKEN || !ADMIN_CHAT_ID) {
  console.error('BOT_TOKEN yoki ADMIN_CHAT_ID kiritilmagan.');
  process.exit(1);
}

const CATEGORIES = [
  'TTJ',
  'Xavfsizlik',
  'Tadbirlar',
  'Ichki tartib qoidalar',
  'Boshqa'
];

const sessions = new Map();
const reports = new Map();

const blockedUsers = new Map();
const reportLimits = new Map();

const BLOCK_DURATION_MS = 24 * 60 * 60 * 1000;
const MAX_REPORTS_BEFORE_BLOCK = 2;

let reportCounter = 1;

function mainKeyboard() {
  return {
    keyboard: [
      ['📝 Anonim murojaat yuborish'],
      ['🔎 Murojaat holatini tekshirish'],
      ['📌 Murojaat yo‘nalishlari'],
      ['ℹ️ Bot haqida']
    ],
    resize_keyboard: true
  };
}

function categoryKeyboard() {
  return {
    keyboard: [
      ['TTJ', 'Xavfsizlik'],
      ['Tadbirlar', 'Ichki tartib qoidalar'],
      ['Boshqa'],
      ['🏠 Asosiy menyu']
    ],
    resize_keyboard: true
  };
}

function adminStatusKeyboard(reportId) {
  return {
    inline_keyboard: [
      [{ text: '👀 Ko‘rib chiqilmoqda', callback_data: `status|${reportId}|Ko‘rib chiqilmoqda` }],
      [{ text: '📌 Dekanatga yuborildi', callback_data: `status|${reportId}|Dekanatga yuborildi` }],
      [{ text: '🏠 TTJ ma’muriyatiga yuborildi', callback_data: `status|${reportId}|TTJ ma’muriyatiga yuborildi` }],
      [{ text: '✅ Yakunlandi', callback_data: `status|${reportId}|Yakunlandi` }],
      [{ text: '❌ Asossiz murojaat', callback_data: `status|${reportId}|Asossiz murojaat` }]
    ]
  };
}

function makeReportId() {
  const id = `UF-${String(reportCounter).padStart(4, '0')}`;
  reportCounter += 1;
  return id;
}

function getText(msg) {
  return (msg.text || msg.caption || '').trim();
}

function extractReportId(text) {
  const match = String(text).match(/#?(UF-\d{4})/i);
  return match ? match[1].toUpperCase() : null;
}

function getReportFromReply(msg) {
  const originalText = msg.reply_to_message?.text || msg.reply_to_message?.caption || '';
  const reportId = extractReportId(originalText);

  if (!reportId) return null;

  const report = reports.get(reportId);

  if (!report) return null;

  return { reportId, report };
}

function blockUserFor24Hours(userChatId) {
  const unblockAt = Date.now() + BLOCK_DURATION_MS;

  blockedUsers.set(String(userChatId), {
    unblockAt,
    reason: 'Ketma-ket va takroriy murojaatlar'
  });

  return unblockAt;
}

function isUserBlocked(userChatId) {
  const key = String(userChatId);
  const data = blockedUsers.get(key);

  if (!data) return false;

  if (Date.now() >= data.unblockAt) {
    blockedUsers.delete(key);
    return false;
  }

  return true;
}

function getRemainingBlockTime(userChatId) {
  const data = blockedUsers.get(String(userChatId));

  if (!data) return '0 soat';

  const remainingMs = data.unblockAt - Date.now();
  const hours = Math.floor(remainingMs / (60 * 60 * 1000));
  const minutes = Math.ceil((remainingMs % (60 * 60 * 1000)) / (60 * 1000));

  if (hours <= 0) {
    return `${minutes} daqiqa`;
  }

  return `${hours} soat ${minutes} daqiqa`;
}

function increaseReportCount(userChatId) {
  const key = String(userChatId);
  const now = Date.now();

  let data = reportLimits.get(key);

  if (!data || now >= data.resetAt) {
    data = {
      count: 0,
      resetAt: now + BLOCK_DURATION_MS
    };
  }

  data.count += 1;
  reportLimits.set(key, data);

  return data.count;
}

function menuText() {
  return (
    'Assalomu alaykum!\n\n' +
    'Siz UWEDFORCE anonim murojaatlar botidasiz.\n\n' +
    'Kerakli bo‘limni tanlang:'
  );
}

function statusMessageForUser(reportId, status) {
  if (status === 'Ko‘rib chiqilmoqda') {
    return (
      `👀 Murojaatingiz ko‘rib chiqilmoqda.\n\n` +
      `Murojaat raqami: #${reportId}\n` +
      `Holat: ${status}\n\n` +
      `Mas’ullar murojaatingizni o‘rganishni boshladi.`
    );
  }

  if (status === 'Dekanatga yuborildi') {
    return (
      `📌 Murojaatingiz tegishli bosqichga yuborildi.\n\n` +
      `Murojaat raqami: #${reportId}\n` +
      `Holat: ${status}\n\n` +
      `Murojaatingiz dekanat mas’ullariga yetkazildi.`
    );
  }

  if (status === 'TTJ ma’muriyatiga yuborildi') {
    return (
      `🏠 Murojaatingiz TTJ ma’muriyatiga yuborildi.\n\n` +
      `Murojaat raqami: #${reportId}\n` +
      `Holat: ${status}\n\n` +
      `Murojaatingiz TTJ bo‘yicha mas’ullarga yetkazildi.`
    );
  }

  if (status === 'Yakunlandi') {
    return (
      `✅ Murojaatingiz bo‘yicha ko‘rib chiqish jarayoni yakunlandi.\n\n` +
      `Murojaat raqami: #${reportId}\n` +
      `Holat: ${status}\n\n` +
      `Murojaatingiz belgilangan tartibda ko‘rib chiqildi.`
    );
  }

  if (status === 'Asossiz murojaat') {
    return (
      `❌ Murojaatingiz asossiz deb topildi.\n\n` +
      `Murojaat raqami: #${reportId}\n` +
      `Holat: ${status}\n\n` +
      `Iltimos, bot orqali faqat aniq, asosli va zarur murojaatlarni yuboring. ` +
      `Takroriy va asossiz murojaatlar yuborilgan taqdirda botdan foydalanish 24 soatga cheklanishi mumkin.`
    );
  }

  return (
    `🔔 Murojaatingiz holati yangilandi.\n\n` +
    `Murojaat raqami: #${reportId}\n` +
    `Yangi holat: ${status}`
  );
}

async function startBot() {
  await fetch(`https://api.telegram.org/bot${TOKEN}/deleteWebhook?drop_pending_updates=true`);

  const bot = new TelegramBot(TOKEN, { polling: true });

  bot.on('message', async (msg) => {
    try {
      if (!msg.chat) return;

      const chatId = msg.chat.id;
      const text = getText(msg);

      // ADMIN: /who — murojaat muallifini texnik aniqlash
      if (String(chatId) === String(ADMIN_CHAT_ID) && text.startsWith('/who')) {
        if (!msg.reply_to_message) {
          return bot.sendMessage(
            chatId,
            'Kimligini aniqlash uchun aynan murojaat xabariga Reply qilib yozing:\n\n/who'
          );
        }

        const data = getReportFromReply(msg);

        if (!data) {
          return bot.sendMessage(
            chatId,
            'Murojaat topilmadi. Iltimos, #UF-0001 raqami bor murojaat xabariga reply qiling.'
          );
        }

        const { reportId, report } = data;

        return bot.sendMessage(
          chatId,
          `👤 Murojaat muallifi bo‘yicha texnik ma’lumot:\n\n` +
          `Murojaat: #${reportId}\n` +
          `Telegram ID: ${report.userId}\n` +
          `Username: ${report.username !== 'username yo‘q' ? '@' + report.username : 'yo‘q'}\n` +
          `Ism: ${report.firstName} ${report.lastName}\n\n` +
          `⚠️ Ushbu ma’lumot faqat asossiz, yolg‘on yoki spam murojaatlarni aniqlash uchun ishlatiladi.`
        );
      }

      // ADMIN: /reply — murojaat egasiga javob yuborish
      if (String(chatId) === String(ADMIN_CHAT_ID) && text.startsWith('/reply')) {
        const replyText = text.replace(/^\/reply(@\w+)?\s*/i, '').trim();

        if (!msg.reply_to_message) {
          return bot.sendMessage(
            chatId,
            'Javob yuborish uchun aynan murojaat xabariga Reply qilib yozing:\n\n/reply javob matni'
          );
        }

        if (!replyText) {
          return bot.sendMessage(
            chatId,
            'Javob matnini yozing. Masalan:\n\n/reply Murojaatingiz ko‘rib chiqildi.'
          );
        }

        const data = getReportFromReply(msg);

        if (!data) {
          return bot.sendMessage(
            chatId,
            'Murojaat topilmadi. Iltimos, #UF-0001 raqami bor murojaat xabariga reply qiling.'
          );
        }

        const { reportId, report } = data;

        await bot.sendMessage(
          report.userChatId,
          `📬 UWEDFORCE javobi\n\n` +
          `Murojaat raqami: #${reportId}\n\n` +
          `${replyText}`
        ).catch(async () => {
          await bot.sendMessage(
            ADMIN_CHAT_ID,
            `⚠️ #${reportId} egasiga javob yuborilmadi. Foydalanuvchi botni bloklagan bo‘lishi mumkin.`
          );
        });

        return bot.sendMessage(chatId, `✅ Javob #${reportId} murojaat egasiga yuborildi.`);
      }

      // Guruhdagi oddiy xabarlarni e’tiborsiz qoldirish
      if (msg.chat.type !== 'private') return;

      // Bloklangan foydalanuvchini tekshirish
      if (isUserBlocked(chatId)) {
        return bot.sendMessage(
          chatId,
          `⛔ Sizning bot orqali murojaat yuborishingiz vaqtincha cheklangan.\n\n` +
          `Sabab: ketma-ket va takroriy murojaatlar yuborilgan.\n` +
          `Qolgan vaqt: ${getRemainingBlockTime(chatId)}`
        );
      }

      const session = sessions.get(chatId);

      if (text === '/start' || text === '🏠 Asosiy menyu') {
        sessions.delete(chatId);
        return bot.sendMessage(chatId, menuText(), { reply_markup: mainKeyboard() });
      }

      if (text === '/report' || text === '📝 Anonim murojaat yuborish') {
        sessions.set(chatId, { step: 'category' });
        return bot.sendMessage(
          chatId,
          'Murojaat yo‘nalishini tanlang:',
          { reply_markup: categoryKeyboard() }
        );
      }

      if (text === '/status' || text === '🔎 Murojaat holatini tekshirish') {
        sessions.set(chatId, { step: 'status' });
        return bot.sendMessage(chatId, 'Murojaat raqamini kiriting. Masalan: UF-0001');
      }

      if (text === '/rules') {
        return bot.sendMessage(
          chatId,
          '📌 Botdan foydalanish qoidalari:\n\n' +
          '1. Murojaat aniq va tushunarli yozilishi kerak.\n' +
          '2. Haqoratli, yolg‘on yoki asossiz murojaatlar ko‘rib chiqilmaydi.\n' +
          '3. Zarur bo‘lsa, dalil sifatida rasm yuborish mumkin.\n' +
          '4. Murojaatchining shaxsi admin guruhga avtomatik ko‘rsatilmaydi.\n' +
          '5. Asossiz, yolg‘on yoki spam murojaatlar bo‘yicha bot administratori texnik ma’lumotlar orqali muallifni aniqlashi mumkin.\n' +
          '6. 24 soat ichida 2 tadan ortiq takroriy murojaat yuborilgan taqdirda, botdan foydalanish avtomatik 24 soatga cheklanadi.',
          { reply_markup: mainKeyboard() }
        );
      }

      if (text === '/privacy') {
        return bot.sendMessage(
          chatId,
          '🔒 Maxfiylik siyosati:\n\n' +
          'Murojaat yuboruvchining telefon raqami admin guruhga ko‘rsatilmaydi.\n\n' +
          'Bot murojaatga javob yuborish, murojaat holatini tekshirish va spam murojaatlarning oldini olish uchun foydalanuvchining texnik Telegram ID raqamini vaqtincha saqlashi mumkin.\n\n' +
          'Asossiz, yolg‘on yoki spam murojaatlar yuborilgan taqdirda, bot administratori ushbu texnik ma’lumotlar orqali murojaat muallifini aniqlashi mumkin.\n\n' +
          '24 soat ichida 2 tadan ortiq takroriy murojaat yuborilgan taqdirda, foydalanuvchining botdan foydalanishi 24 soatga avtomatik cheklanadi.',
          { reply_markup: mainKeyboard() }
        );
      }

      if (text === '/help' || text === 'ℹ️ Bot haqida') {
        return bot.sendMessage(
          chatId,
          'ℹ️ UWEDFORCE anonim murojaatlar boti orqali TTJ, xavfsizlik, tadbirlar, ichki tartib qoidalar va boshqa masalalar bo‘yicha murojaat yuborishingiz mumkin.\n\n' +
          'Murojaatlar belgilangan tartibda ko‘rib chiqiladi.',
          { reply_markup: mainKeyboard() }
        );
      }

      if (text === '/yonalishlar' || text === '📌 Murojaat yo‘nalishlari') {
        return bot.sendMessage(
          chatId,
          '📌 Murojaat yo‘nalishlari:\n\n' +
          '🏢 TTJ\n' +
          '🔐 Xavfsizlik\n' +
          '🎤 Tadbirlar\n' +
          '📋 Ichki tartib qoidalar\n' +
          '📝 Boshqa',
          { reply_markup: mainKeyboard() }
        );
      }

      if (session && session.step === 'category') {
        if (!CATEGORIES.includes(text)) {
          return bot.sendMessage(
            chatId,
            'Iltimos, yo‘nalishni tugmalar orqali tanlang:',
            { reply_markup: categoryKeyboard() }
          );
        }

        sessions.set(chatId, { step: 'place', category: text });

        return bot.sendMessage(
          chatId,
          'Joyni yozing. Masalan: Diplomatiya TTJ, 3-qavat yoki universitet asosiy binosi.'
        );
      }

      if (session && session.step === 'place') {
        if (!text) {
          return bot.sendMessage(chatId, 'Iltimos, joyni yozing.');
        }

        session.place = text;
        session.step = 'report_text';
        sessions.set(chatId, session);

        return bot.sendMessage(
          chatId,
          'Endi murojaat matnini yozing. Dalil bo‘lsa, rasmga izoh yozib yuboring.'
        );
      }

      if (session && session.step === 'report_text') {
        if (!text && !msg.photo) {
          return bot.sendMessage(chatId, 'Iltimos, murojaat matnini yozing.');
        }

        const reportCount = increaseReportCount(chatId);

        if (reportCount > MAX_REPORTS_BEFORE_BLOCK) {
          blockUserFor24Hours(chatId);
          sessions.delete(chatId);

          await bot.sendMessage(
            ADMIN_CHAT_ID,
            `⚠️ Foydalanuvchi avtomatik 24 soatga cheklab qo‘yildi.\n\n` +
            `Sabab: 24 soat ichida 2 tadan ortiq takroriy murojaat yuborishga urinish.\n` +
            `Telegram ID: ${msg.from?.id || chatId}\n` +
            `Username: ${msg.from?.username ? '@' + msg.from.username : 'yo‘q'}\n` +
            `Ism: ${msg.from?.first_name || ''} ${msg.from?.last_name || ''}`
          ).catch(() => {});

          return bot.sendMessage(
            chatId,
            '⛔ Ketma-ket va takroriy murojaatlar yuborilganligi sababli botdan foydalanishingiz 24 soatga cheklab qo‘yildi.\n\n' +
            'Iltimos, murojaatlaringizni aniq, asosli va zarur holatlarda yuboring.'
          );
        }

        const reportId = makeReportId();
        const reportText = text || 'Rasm yuborildi.';
        const photo = msg.photo ? msg.photo[msg.photo.length - 1].file_id : null;

        reports.set(reportId, {
          id: reportId,
          userChatId: chatId,
          userId: msg.from?.id || chatId,
          username: msg.from?.username || 'username yo‘q',
          firstName: msg.from?.first_name || 'ism yo‘q',
          lastName: msg.from?.last_name || '',
          category: session.category,
          place: session.place,
          text: reportText,
          status: 'Yangi'
        });

        const adminText =
          `📩 Yangi anonim murojaat\n\n` +
          `Raqam: #${reportId}\n` +
          `Yo‘nalish: ${session.category}\n` +
          `Joy: ${session.place}\n` +
          `Holat: Yangi\n\n` +
          `Murojaat:\n${reportText}\n\n` +
          `Admin komandalar:\n` +
          `/reply javob matni — murojaat egasiga javob yuborish\n` +
          `/who — murojaat muallifini texnik aniqlash`;

        if (photo) {
          await bot.sendPhoto(ADMIN_CHAT_ID, photo, {
            caption: adminText,
            reply_markup: adminStatusKeyboard(reportId)
          });
        } else {
          await bot.sendMessage(ADMIN_CHAT_ID, adminText, {
            reply_markup: adminStatusKeyboard(reportId)
          });
        }

        sessions.delete(chatId);

        return bot.sendMessage(
          chatId,
          `✅ Murojaatingiz qabul qilindi.\n\n` +
          `Murojaat raqami: #${reportId}\n\n` +
          `Ushbu raqam orqali holatini tekshirishingiz mumkin.`,
          { reply_markup: mainKeyboard() }
        );
      }

      if (session && session.step === 'status') {
        const reportId = text.replace('#', '').trim().toUpperCase();
        const report = reports.get(reportId);

        sessions.delete(chatId);

        if (!report) {
          return bot.sendMessage(
            chatId,
            'Bunday murojaat raqami topilmadi. Masalan: UF-0001',
            { reply_markup: mainKeyboard() }
          );
        }

        return bot.sendMessage(
          chatId,
          `🔎 Murojaat raqami: #${reportId}\nHolat: ${report.status}`,
          { reply_markup: mainKeyboard() }
        );
      }

      return bot.sendMessage(
        chatId,
        'Quyidagi menyudan foydalaning:',
        { reply_markup: mainKeyboard() }
      );

    } catch (error) {
      console.error('Message error:', error);
    }
  });

  bot.on('callback_query', async (query) => {
    try {
      const data = query.data || '';
      const parts = data.split('|');

      if (parts[0] !== 'status') return;

      const reportId = parts[1];
      const newStatus = parts[2];
      const report = reports.get(reportId);

      if (!report) {
        return bot.answerCallbackQuery(query.id, { text: 'Murojaat topilmadi' });
      }

      report.status = newStatus;
      reports.set(reportId, report);

      await bot.answerCallbackQuery(query.id, {
        text: `Holat yangilandi: ${newStatus}`
      });

      await bot.sendMessage(
        ADMIN_CHAT_ID,
        `✅ #${reportId} holati yangilandi: ${newStatus}`
      );

      if (report.userChatId) {
        await bot.sendMessage(
          report.userChatId,
          statusMessageForUser(reportId, newStatus)
        ).catch(async () => {
          await bot.sendMessage(
            ADMIN_CHAT_ID,
            `⚠️ #${reportId} egasiga holat bo‘yicha xabar yuborilmadi. Foydalanuvchi botni bloklagan bo‘lishi mumkin.`
          );
        });
      }

    } catch (error) {
      console.error('Callback error:', error);
    }
  });

  console.log('UWEDFORCE anonim bot ishga tushdi.');
}

startBot().catch((err) => {
  console.error('Bot xatosi:', err);
});

const port = process.env.PORT || 3000;

http.createServer((req, res) => {
  res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
  res.end('UWEDFORCE anonim bot ishlayapti');
}).listen(port, () => {
  console.log(`Server ${port}-portda ishlayapti`);
});
