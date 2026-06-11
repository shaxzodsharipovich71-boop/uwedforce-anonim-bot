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

function menuText() {
  return (
    'Assalomu alaykum!\n\n' +
    'Siz UWEDFORCE anonim murojaatlar botidasiz.\n\n' +
    'Kerakli bo‘limni tanlang:'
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

    // Admin guruhdan foydalanuvchiga javob yuborish
    if (String(chatId) === String(ADMIN_CHAT_ID) && text.startsWith('/reply')) {
      const replyText = text.replace(/^\/reply(@\w+)?\s*/i, '').trim();

      if (!msg.reply_to_message) {
        return bot.sendMessage(chatId, 'Javob yuborish uchun murojaat xabariga reply qilib yozing:\n\n/reply javob matni');
      }

      if (!replyText) {
        return bot.sendMessage(chatId, 'Javob matnini yozing. Masalan:\n\n/reply Murojaatingiz ko‘rib chiqildi.');
      }

      const originalText = msg.reply_to_message.text || msg.reply_to_message.caption || '';
      const reportId = extractReportId(originalText);

      if (!reportId) {
        return bot.sendMessage(chatId, 'Murojaat raqami topilmadi. Iltimos, aynan murojaat xabariga reply qiling.');
      }

      const report = reports.get(reportId);

      if (!report || !report.userChatId) {
        return bot.sendMessage(chatId, 'Ushbu murojaat bo‘yicha foydalanuvchi topilmadi. Bot qayta ishga tushgan bo‘lishi mumkin.');
      }

      await bot.sendMessage(
        report.userChatId,
        `📬 UWEDFORCE javobi\n\nMurojaat raqami: #${reportId}\n\n${replyText}`
      );

      return bot.sendMessage(chatId, `✅ Javob #${reportId} murojaat egasiga yuborildi.`);
    }

    if (msg.chat.type !== 'private') return;

      const chatId = msg.chat.id;
      const text = getText(msg);
      const session = sessions.get(chatId);

      if (text === '/start' || text === '🏠 Asosiy menyu') {
        sessions.delete(chatId);
        return bot.sendMessage(chatId, menuText(), { reply_markup: mainKeyboard() });
      }

      if (text === '/report' || text === '📝 Anonim murojaat yuborish') {
        sessions.set(chatId, { step: 'category' });
        return bot.sendMessage(chatId, 'Murojaat yo‘nalishini tanlang:', { reply_markup: categoryKeyboard() });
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
          '4. Murojaatchining shaxsi adminlarga ko‘rsatilmaydi.',
          { reply_markup: mainKeyboard() }
        );
      }

      if (text === '/privacy') {
        return bot.sendMessage(
          chatId,
          '🔒 Maxfiylik siyosati:\n\n' +
          'Sizning ism-sharifingiz, username’ingiz yoki telefon raqamingiz admin guruhga yuborilmaydi. ' +
          'Murojaat faqat mazmuni bo‘yicha ko‘rib chiqiladi.',
          { reply_markup: mainKeyboard() }
        );
      }

      if (text === '/help' || text === 'ℹ️ Bot haqida') {
        return bot.sendMessage(
          chatId,
          'ℹ️ UWEDFORCE anonim murojaatlar boti orqali TTJ, xavfsizlik, tadbirlar, ichki tartib qoidalar va boshqa masalalar bo‘yicha anonim murojaat yuborishingiz mumkin.',
          { reply_markup: mainKeyboard() }
        );
      }

      if (text === '/yonalishlar' || text === '📌 Murojaat yo‘nalishlari') {
        return bot.sendMessage(
          chatId,
          '📌 Murojaat yo‘nalishlari:\n\n' +
          '• TTJ\n' +
          '• Xavfsizlik\n' +
          '• Tadbirlar\n' +
          '• Ichki tartib qoidalar\n' +
          '• Boshqa',
          { reply_markup: mainKeyboard() }
        );
      }

      if (session && session.step === 'category') {
        if (!CATEGORIES.includes(text)) {
          return bot.sendMessage(chatId, 'Iltimos, yo‘nalishni tugmalar orqali tanlang:', { reply_markup: categoryKeyboard() });
        }

        sessions.set(chatId, { step: 'place', category: text });
        return bot.sendMessage(chatId, 'Joyni yozing. Masalan: Diplomatiya TTJ, 3-qavat yoki universitet asosiy binosi.');
      }

      if (session && session.step === 'place') {
        if (!text) {
          return bot.sendMessage(chatId, 'Iltimos, joyni yozing.');
        }

        session.place = text;
        session.step = 'report_text';
        sessions.set(chatId, session);

        return bot.sendMessage(chatId, 'Endi murojaat matnini yozing. Dalil bo‘lsa, rasmga izoh yozib yuboring.');
      }

      if (session && session.step === 'report_text') {
        if (!text && !msg.photo) {
          return bot.sendMessage(chatId, 'Iltimos, murojaat matnini yozing.');
        }

        const reportId = makeReportId();
        const reportText = text || 'Rasm yuborildi.';
        const photo = msg.photo ? msg.photo[msg.photo.length - 1].file_id : null;

      reports.set(reportId, {
  id: reportId,
  userChatId: chatId,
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
  `Javob yuborish uchun shu xabarga reply qilib yozing:\n` +
  `/reply javob matni`;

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
          `✅ Murojaatingiz qabul qilindi.\n\nMurojaat raqami: #${reportId}\n\nUshbu raqam orqali holatini tekshirishingiz mumkin.`,
          { reply_markup: mainKeyboard() }
        );
      }

      if (session && session.step === 'status') {
        const reportId = text.replace('#', '').trim().toUpperCase();
        const report = reports.get(reportId);

        sessions.delete(chatId);

        if (!report) {
          return bot.sendMessage(chatId, 'Bunday murojaat raqami topilmadi. Masalan: UF-0001', { reply_markup: mainKeyboard() });
        }

        return bot.sendMessage(
          chatId,
          `🔎 Murojaat raqami: #${reportId}\nHolat: ${report.status}`,
          { reply_markup: mainKeyboard() }
        );
      }

      return bot.sendMessage(chatId, 'Quyidagi menyudan foydalaning:', { reply_markup: mainKeyboard() });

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

      await bot.answerCallbackQuery(query.id, { text: `Holat yangilandi: ${newStatus}` });
      await bot.sendMessage(ADMIN_CHAT_ID, `✅ #${reportId} holati yangilandi: ${newStatus}`);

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
