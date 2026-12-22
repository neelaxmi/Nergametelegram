const SHEETS = {
  Players: ["telegram_id","username","nickname","coins","xp","wins","losses","created_at","updated_at"],
  Matches: ["match_id","telegram_id","result","opponent","round","xp_awarded","coins_awarded","created_at"],
  Transactions: ["transaction_id","telegram_id","type","amount","reason","created_at"]
};

function setup() {
  const props = PropertiesService.getScriptProperties();
  let id = props.getProperty("SPREADSHEET_ID");
  let ss;
  if (id) {
    ss = SpreadsheetApp.openById(id);
  } else {
    ss = SpreadsheetApp.create("Crypto Battle Arena Database");
    props.setProperty("SPREADSHEET_ID", ss.getId());
  }
  Object.entries(SHEETS).forEach(([name, headers]) => {
    let sh = ss.getSheetByName(name) || ss.insertSheet(name);
    if (sh.getLastRow() === 0) sh.appendRow(headers);
  });
  const defaultSheet = ss.getSheetByName("Sheet1");
  if (defaultSheet && ss.getSheets().length > 1 && defaultSheet.getLastRow() === 0) ss.deleteSheet(defaultSheet);
  Logger.log("Database ready: " + ss.getUrl());
}

function doGet() {
  return json_({ ok: true, service: "Crypto Battle Arena GAS", status: "ready" });
}

function doPost(e) {
  const lock = LockService.getScriptLock();
  try {
    const body = JSON.parse(e.postData.contents || "{}");
    const expected = PropertiesService.getScriptProperties().getProperty("API_SECRET");
    if (!expected || body.secret !== expected) return json_({ error: "Unauthorized" });
    if (!body.user || !body.user.id) return json_({ error: "Missing player identity" });

    lock.waitLock(10000);
    const ss = SpreadsheetApp.openById(PropertiesService.getScriptProperties().getProperty("SPREADSHEET_ID"));
    const user = body.user;
    const action = body.action;
    let player = getOrCreatePlayer_(ss, user);

    if (action === "bootstrap") return json_({ ok: true, player: publicPlayer_(player) });

    if (action === "saveMatch") {
      const data = body.data || {};
      const result = data.result === "VICTORY" ? "VICTORY" : "DEFEAT";
      const xp = Math.max(0, Math.min(100, Number(data.xp) || 0));
      const coins = Math.max(0, Math.min(100, Number(data.coins) || 0));
      const sh = ss.getSheetByName("Matches");
      const matchId = Utilities.getUuid();
      sh.appendRow([matchId, String(user.id), result, String(data.opponent || "Opponent"), Number(data.round) || 1, xp, coins, new Date()]);
      const playerSheet = ss.getSheetByName("Players");
      const row = player.row;
      const wins = Number(player.values[5]) + (result === "VICTORY" ? 1 : 0);
      const losses = Number(player.values[6]) + (result === "DEFEAT" ? 1 : 0);
      const newXp = Number(player.values[4]) + xp;
      const newCoins = Number(player.values[3]) + coins;
      playerSheet.getRange(row, 4, 1, 4).setValues([[newCoins, newXp, wins, losses]]);
      playerSheet.getRange(row, 9).setValue(new Date());
      ss.getSheetByName("Transactions").appendRow([Utilities.getUuid(), String(user.id), "CREDIT", coins, "Match reward", new Date()]);
      return json_({ ok: true, player: { coins: newCoins, xp: newXp, wins, losses } });
    }

    if (action === "leaderboard") {
      const rows = ss.getSheetByName("Players").getDataRange().getValues().slice(1);
      rows.sort((a,b) => Number(b[4]) - Number(a[4]));
      return json_({ ok: true, players: rows.slice(0, 20).map(r => ({ nickname: r[2], xp: r[4], wins: r[5] })) });
    }
    return json_({ error: "Unknown action" });
  } catch (err) {
    return json_({ error: String(err) });
  } finally {
    try { lock.releaseLock(); } catch (_) {}
  }
}

function getOrCreatePlayer_(ss, user) {
  const sh = ss.getSheetByName("Players");
  const rows = sh.getDataRange().getValues();
  const id = String(user.id);
  for (let i = 1; i < rows.length; i++) {
    if (String(rows[i][0]) === id) return { row: i + 1, values: rows[i] };
  }
  const now = new Date();
  const nickname = [user.first_name, user.last_name].filter(Boolean).join(" ").slice(0, 24) || "Player";
  const row = [id, user.username || "", nickname, 250, 0, 0, 0, now, now];
  sh.appendRow(row);
  return { row: sh.getLastRow(), values: row };
}

function publicPlayer_(player) {
  const v = player.values;
  return { nickname: v[2], coins: Number(v[3]), xp: Number(v[4]), wins: Number(v[5]), losses: Number(v[6]) };
}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}