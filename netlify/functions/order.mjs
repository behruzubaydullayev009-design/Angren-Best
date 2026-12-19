import { getStore } from "@netlify/blobs";

// Narxlar serverda. Mahsulot nomi index.html dagi nom bilan bir xil bo'lishi kerak.
// Narx o'zgarganda bu jadval va index.html dagi "price" ni birga yangilang.
const PRICES = new Map([
  ["Yogurt", 12000],
  ["Smetana", 15000],
  ["Tvorog", 18000],
  ["Shirin tvorog", 20000],
]);

const json = (data, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8" },
  });

const clean = (value, max) => String(value ?? "").trim().slice(0, max);

// 1234567 -> "1 234 567"
const fmt = (n) => String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, " ");

export default async (req) => {
  if (req.method !== "POST") {
    return json({ error: "Faqat POST so'rovi qabul qilinadi" }, 405);
  }

  const token = process.env.BOT_TOKEN;
  const adminId = process.env.ADMIN_CHAT_ID;
  if (!token || !adminId) {
    return json({ error: "Server sozlanmagan (BOT_TOKEN yoki ADMIN_CHAT_ID yo'q)" }, 500);
  }

  let body;
  try {
    body = await req.json();
  } catch {
    return json({ error: "Noto'g'ri so'rov" }, 400);
  }

  const order = body?.order;
  if (!order || typeof order !== "object") {
    return json({ error: "Buyurtma ma'lumoti yo'q" }, 400);
  }

  const shop = clean(order.shop, 100);
  const phone = clean(order.phone, 30);
  const delivery = clean(order.delivery, 50);
  const items = Array.isArray(order.items) ? order.items.slice(0, 50) : [];

  if (!shop || !phone) {
    return json({ error: "Do'kon nomi va telefon raqami kerak" }, 400);
  }
  if (items.length === 0) {
    return json({ error: "Savatcha bo'sh" }, 400);
  }

  const lines = [];
  let total = 0;

  for (const item of items) {
    const product = clean(item?.product, 100);
    const quantity = Number(item?.quantity);

    if (!product || !Number.isInteger(quantity) || quantity < 1 || quantity > 1000000) {
      return json({ error: "Mahsulot ma'lumoti noto'g'ri" }, 400);
    }

    // Narxni faqat serverdagi jadvaldan olamiz, mijoz yuborgan narxga ishonmaymiz
    const price = PRICES.get(product);
    if (price === undefined) {
      return json({ error: `Noma'lum mahsulot: ${product}` }, 400);
    }

    const sum = price * quantity;
    total += sum;
    lines.push(`• ${product} — ${quantity} ta × ${fmt(price)} = ${fmt(sum)} so'm`);
  }

  const text =
    `🛒 Yangi buyurtma\n\n` +
    `Do'kon: ${shop}\n` +
    `Telefon: ${phone}\n` +
    `Olish usuli: ${delivery || "ko'rsatilmagan"}\n\n` +
    `Mahsulotlar:\n${lines.join("\n")}\n\n` +
    `Jami: ${fmt(total)} so'm`;

  try {
    const tgRes = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ chat_id: adminId, text }),
    });
    const tgData = await tgRes.json().catch(() => ({}));

    if (!tgRes.ok || !tgData.ok) {
      console.error("Telegram xatosi:", tgData);
      return json(
        { error: "Telegramga yuborishda xatolik. Admin botga /start yozganini tekshiring." },
        502
      );
    }
  } catch (err) {
    console.error("Tarmoq xatosi:", err);
    return json({ error: "Telegram bilan bog'lanib bo'lmadi. Keyinroq urinib ko'ring." }, 502);
  }

  // Daromad hisoboti uchun saqlaymiz. Xatolik bo'lsa ham buyurtma yuborilgan hisoblanadi.
  try {
    const store = getStore("orders");
    await store.setJSON(`${Date.now()}-${crypto.randomUUID()}`, {
      at: new Date().toISOString(),
      shop,
      total,
      count: items.length,
    });
  } catch (err) {
    console.error("Buyurtmani saqlashda xatolik:", err);
  }

  return json({ ok: true });
};
