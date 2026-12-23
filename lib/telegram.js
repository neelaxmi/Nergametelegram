export async function sendMessage(chatId, text, extra = {}) {
  try {
    const r = await fetch(`https://api.telegram.org/bot${process.env.TELEGRAM_BOT_TOKEN}/sendMessage`, {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ chat_id: chatId, text, ...extra }),
    });
    return r.ok;
  } catch { return false; }
}
