export async function sendMessage(chatId, text, extra = {}) {
  try {
    const r = await fetch(`https://api.telegram.org/bot${(process.env.TELEGRAM_BOT_TOKEN || "").trim()}/sendMessage`, {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ chat_id: chatId, text, ...extra }),
    });
    if (r.ok) return true;
    const why = (await r.json().catch(() => ({}))).description || "";
    console.error(`Telegram sendMessage failed (${r.status}): ${why}`);
    // A bad APP_URL makes Telegram reject the button, so send the text without it.
    return r.status === 400 && extra.reply_markup ? sendMessage(chatId, text) : false;
  } catch (error) {
    console.error("Telegram sendMessage failed:", error.message);
    return false;
  }
}
