import { getStore } from "@netlify/blobs";

const MONTHS = [
  "yanvar", "fevral", "mart", "aprel", "may", "iyun",
  "iyul", "avgust", "sentabr", "oktabr", "noyabr", "dekabr",
];

const fmt = (n) => String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, " ");

// Toshkent vaqti (UTC+5, yozgi vaqt o'tkazish yo'q)
const toTashkent = (date) => new Date(date.getTime() + 5 * 60 * 60 * 1000);

async function reply(token, chatId, text) {
  await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ chat_id: chatId, text }),
  });
}

async function loadOrders() {
  const store = getStore("orders");
  const { blobs } = await store.list();
  const records = await Promise.all(
    blobs.map((b) => store.get(b.key, { type: "json" }))
  );
  return records.filter(Boolean);
}

function buildReport(orders) {
  const now = toTashkent(new Date());
  const year = now.getUTCFullYear();
  const month = now.getUTCMonth();

  const stat = {
    month: { sum: 0, count: 0 },
    year: { sum: 0, count: 0 },
    all: { sum: 0, count: 0 },
  };

  for (const o of orders) {
    const total = Number(o.total) || 0;
    const d = toTashkent(new Date(o.at));

    stat.all.sum += total;
    stat.all.count += 1;

    if (d.getUTCFullYear() === year) {
      stat.year.sum += total;
      stat.year.count += 1;

      if (d.getUTCMonth() === month) {
        stat.month.sum += total;
        stat.month.count += 1;
      }
    }
  }

  return (
    `📊 Daromad hisoboti\n\n` +
    `${MONTHS[month]} ${year} (bu oy):\n` +
    `  Buyurtmalar: ${stat.month.count} ta\n` +
    `  Daromad: ${fmt(stat.month.sum)} so'm\n\n` +
    `${year} yil (bu yil):\n` +
    `  Buyurtmalar: ${stat.year.count} ta\n` +
    `  Daromad: ${fmt(stat.year.sum)} so'm\n\n` +
    `Jami (saqlangan barcha buyurtmalar):\n` +
    `  Buyurtmalar: ${stat.all.count} ta\n` +
    `  Daromad: ${fmt(stat.all.sum)} so'm`
  );
}

export default async (req) => {
  if (req.method !== "POST") return new Response("ok");

  // Telegram webhook'ga yuborgan secret token tekshiriladi
  const secret = process.env.WEBHOOK_SECRET;
  if (secret && req.headers.get("x-telegram-bot-api-secret-token") !== secret) {
    return new Response("forbidden", { status: 403 });
  }

  const token = process.env.BOT_TOKEN;
  const adminId = String(process.env.ADMIN_CHAT_ID || "");
  const update = await req.json().catch(() => null);
  const msg = update?.message;

  // Faqat admin xabariga javob beramiz, boshqalarga jim turamiz
  if (!token || !msg || String(msg.from?.id) !== adminId) {
    return new Response("ok");
  }

  const text = (msg.text || "").trim();

  if (text.startsWith("/daromad")) {
    try {
      const orders = await loadOrders();
      await reply(token, adminId, buildReport(orders));
    } catch (err) {
      console.error("Hisobot xatosi:", err);
      await reply(token, adminId, "Hisobotni olishda xatolik yuz berdi.");
    }
  } else {
    await reply(token, adminId, "Buyruq: /daromad");
  }

  // Telegram qayta-qayta yubormasligi uchun har doim 200 qaytaramiz
  return new Response("ok");
};
