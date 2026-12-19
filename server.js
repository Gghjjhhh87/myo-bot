require('dotenv').config();
const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const TelegramBot = require('node-telegram-bot-api');
const multer = require('multer');
const fs = require('fs');
const path = require('path');

// --- إعداد المتغيرات الأساسية ---
let botData;
try {
    // محاولة قراءة ملف البيانات
    const dataPath = path.join(__dirname, 'data.json');
    if (fs.existsSync(dataPath)) {
        botData = JSON.parse(fs.readFileSync(dataPath, 'utf8'));
    } else {
        console.warn("⚠️ ملف data.json غير موجود، سيتم استخدام متغيرات البيئة.");
        botData = {};
    }
} catch (err) {
    console.error("❌ خطأ في قراءة ملف data.json:", err.message);
    process.exit(1);
}

const BOT_TOKEN = botData.token || process.env.BOT_TOKEN;
const ADMIN_ID = parseInt(botData.id) || parseInt(process.env.ADMIN_ID);

if (!BOT_TOKEN || !ADMIN_ID) {
    console.error("❌ يرجى التأكد من وجود token و id في ملف data.json أو متغيرات البيئة.");
    process.exit(1);
}

// --- تهيئة البوت والسيرفر ---
const bot = new TelegramBot(BOT_TOKEN, { polling: true });
const app = express();
const server = http.createServer(app);
const io = new Server(server, {
    cors: {
        origin: "*",
        methods: ["GET", "POST"]
    }
});

// --- إعداد رفع الملفات (Multer) ---
const storage = multer.diskStorage({
    destination: (req, file, cb) => {
        const uploadDir = path.join(__dirname, 'uploads');
        if (!fs.existsSync(uploadDir)) {
            fs.mkdirSync(uploadDir, { recursive: true });
        }
        cb(null, uploadDir);
    },
    filename: (req, file, cb) => {
        // تسمية الملف لتجنب التداخل
        cb(null, Date.now() + '-' + file.originalname);
    }
});
const upload = multer({ storage: storage });

// خريطة لتخزين بيانات الأجهزة المتصلة (اختياري للمراقبة)
const connectedDevices = new Map();

// --- واجهة الويب ---
app.get('/', (req, res) => {
    res.send(`
        <h1>🤖 Bot Control Panel</h1>
        <p>Status: <span style="color:green">Online</span></p>
        <p>Connected Devices: ${connectedDevices.size}</p>
        <p><a href="/upload">Upload File</a></p>
    `);
});

// نقطة رفع الملفات عبر الويب
app.post('/upload', upload.single('file'), (req, res) => {
    if (!req.file) {
        return res.status(400).send('No file uploaded.');
    }

    // إرسال الملف إلى الأدمن عبر التيليجرام
    bot.sendDocument(ADMIN_ID, req.file.path, {
        caption: `📂 تم رفع ملف جديد:\nFilename: ${req.file.originalname}\nSize: ${req.file.size} bytes`
    }).then(msg => {
        res.send(`File uploaded successfully! Message ID: ${msg.message_id}`);
    }).catch(err => {
        res.status(500).send('Error sending to Telegram: ' + err.message);
    });
});

// --- اتصال Socket.IO ---
io.on('connection', (socket) => {
    console.log(`✅ Device connected: ${socket.id}`);
    
    // تخزين الجهاز
    connectedDevices.set(socket.id, {
        id: socket.id,
        lastSeen: new Date().toISOString(),
        ip: socket.handshake.address
    });

    // إشعار الأدمن بالاتصال الجديد
    const connectMsg = `🟢 جهاز جديد متصل!\nID: ${socket.id}\nIP: ${socket.handshake.address}\nTime: ${new Date().toLocaleString()}`;
    bot.sendMessage(ADMIN_ID, connectMsg);

    socket.on('disconnect', () => {
        console.log(`❌ Device disconnected: ${socket.id}`);
        connectedDevices.delete(socket.id);
        
        const disconnectMsg = `🔴 جهاز قد الاتصال:\nID: ${socket.id}\nTime: ${new Date().toLocaleString()}`;
        bot.sendMessage(ADMIN_ID, disconnectMsg);
    });

    socket.on('message', (data) => {
        console.log(`📨 Message from ${socket.id}:`, data);
        // يمكن إضافة منطق هنا لاستقبال أوامر من الأجهزة
    });
});

// --- أوامر التيليجرام ---

// أمر /start
bot.onText(/\/start/, (msg) => {
    const chatId = msg.chat.id;
    const keyboard = {
        reply_markup: {
            inline_keyboard: [
                [{ text: "📁 عرض الملفات", callback_data: "files" }],
                [{ text: "📸 الكاميرا", callback_data: "camera" }],
                [{ text: "🎤 الميكروفون", callback_data: "mic" }]
            ]
        }
    };
    bot.sendMessage(chatId, "👋 مرحباً! أنا بوت التحكم.\n\nاختر خياراً من القائمة أدناه:", keyboard);
});

bot.on('callback_query', (query) => {
    const chatId = query.message.chat.id;
    const data = query.data;
    
    bot.answerCallbackQuery(query.id, { text: "تم الاستلام..." });

    switch (data) {
        case 'files':
            bot.sendMessage(chatId, "📂 جاري جلب الملفات...");
            break;
        case 'camera':
            bot.sendMessage(chatId, "📸 طلب فتح الكاميرا...");
            break;
        case 'mic':
            bot.sendMessage(chatId, "🎤 تسجيل الصوت...");
            break;
        default:
            bot.sendMessage(chatId, "❌ خيار غير معروف.");
    }
});

// --- تشغيل السيرفر ---
const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
    console.log(`🚀 Server is running on port ${PORT}`);
    console.log(`🤖 Bot is polling...`);
});