
/**
 * Dauntless Scheduler API v2.7.4
 * Compatible with Dauntless_Scheduler_v2.7.4_CloudLink_Diagnose
 * Designed by Sam × C⁵
 *
 * 版本號已對齊前端 v2.7.4（#7）
 */

/* ===== Configuration ===== */
const SHEET_ID   = "1tSilOdZPMbJR7cxYOgQlD-q699P37vD7imICb8e8n_A";
const SHEET_NAME = "Schedule";
const API_VERSION = "2.7.6-CloudLinkDiagnose";

/* ===== Main Routing ===== */
function doGet(e) {
  if (e && e.parameter && e.parameter.ping) {
    return createJsonResponse({ ok: true, status: "alive", time: new Date(), version: API_VERSION });
  }
  return createJsonResponse({ ok: true, status: "ready", version: API_VERSION });
}

function doPost(e) {
  const body = e.postData ? e.postData.contents : "{}";
  let data = {};

  try {
    data = JSON.parse(body);
  } catch (err) {
    return createJsonResponse({ ok: false, error: "Invalid JSON" });
  }

  // #3 簡易 Token 驗證
  // 請至 GAS 編輯器 → 專案設定 → 指令碼屬性，新增 API_TOKEN = 你的密鑰
  const expectedToken = PropertiesService.getScriptProperties().getProperty("API_TOKEN") || "ds_token_changeme_27x4";
  if (data.action !== "ping" && data.token !== expectedToken) {
    return createJsonResponse({ ok: false, error: "Unauthorized", message: "Token 驗證失敗" });
  }

  if (data.action === "addSchedule") {
    return handleAddSchedule(data);
  }

  if (data.action === "deleteSchedule") {
    return handleDeleteSchedule(data);
  }

  return createJsonResponse({ ok: true, echo: data });
}

// 注意：Apps Script Web App 並不會調用 doOptions，
// 因此不需要（也無法）在這裡處理 CORS 預檢。

/* ===== Helper to Get Spreadsheet Sheet ===== */
function getScheduleSheet() {
  const sheetName = SHEET_NAME || "Schedule";

  // 1. 優先嘗試獲取活動中的試算表 (適用於 Container-bound Script)
  try {
    const active = SpreadsheetApp.getActiveSpreadsheet();
    if (active) {
      const sheet = active.getSheetByName(sheetName) || active.getSheets()[0];
      if (sheet) return sheet;
    }
  } catch (e) {
    // 忽略錯誤，繼續下一個嘗試
  }

  // 2. 嘗試使用 SHEET_ID 開啟 (適用於 Standalone 或跨試算表存取)
  try {
    const spreadsheet = SpreadsheetApp.openById(SHEET_ID);
    if (spreadsheet) {
      const sheet = spreadsheet.getSheetByName(sheetName) || spreadsheet.getSheets()[0];
      if (sheet) return sheet;
    }
  } catch (e) {
    // 繼續向下丟出更詳細的錯誤
  }

  throw new Error("無法取得試算表，請確認試算表 ID (" + SHEET_ID + ") 是否正確或是否已授權共用。");
}

/* ===== Business Logic ===== */
function handleAddSchedule(data) {
  const lock = LockService.getScriptLock();
  try {
    lock.waitLock(20000); // 鎖定以防併發衝突
  } catch (e) {
    return createJsonResponse({ ok: false, error: "Lock timeout", message: "系統繁忙，請稍後再試" });
  }

  try {
    const sheet = getScheduleSheet();
    const timeSlots = Array.isArray(data.time) ? data.time.join(" ") : String(data.time || "");

    sheet.appendRow([
      data.date,
      timeSlots,
      data.venue,
      data.notes,
      new Date()
    ]);

    return createJsonResponse({ ok: true, saved: true, time: new Date() });
  } catch (err) {
    return createJsonResponse({ ok: false, error: err.message });
  } finally {
    lock.releaseLock(); // 釋放鎖
  }
}

function handleDeleteSchedule(data) {
  const lock = LockService.getScriptLock();
  try {
    lock.waitLock(20000); // 鎖定以防併發衝突
  } catch (e) {
    return createJsonResponse({ ok: false, error: "Lock timeout", message: "系統繁忙，請稍後再試" });
  }

  try {
    const sheet = getScheduleSheet();
    const rows = sheet.getDataRange().getValues();
    
    let deletedCount = 0;
    // 從最後一行往前尋找，以防刪錯（因為 append 是在後面，後加的在後面）
    for (let i = rows.length - 1; i >= 1; i--) {
      const rowDate = formatDateStr(rows[i][0]);
      const rowTime = String(rows[i][1]).trim();
      const rowVenue = String(rows[i][2]).trim();
      
      const targetDate = String(data.date).trim();
      const targetTime = String(data.time).trim();
      const targetVenue = String(data.venue).trim();
      
      if (rowDate === targetDate && rowTime === targetTime && rowVenue === targetVenue) {
        sheet.deleteRow(i + 1); // deleteRow 是 1-based index
        deletedCount++;
        break; // 每次只刪除一筆匹配
      }
    }
    
    if (deletedCount > 0) {
      return createJsonResponse({ ok: true, deleted: true, count: deletedCount });
    } else {
      return createJsonResponse({ ok: false, error: "Match not found", message: "找不到符合的賽程" });
    }
  } catch (err) {
    return createJsonResponse({ ok: false, error: err.message });
  } finally {
    lock.releaseLock(); // 釋放鎖
  }
}

// 輔助函式：標準化日期字串格式為 yyyy-MM-dd
function formatDateStr(val) {
  if (!val) return "";
  if (val instanceof Date) {
    return Utilities.formatDate(val, Session.getScriptTimeZone() || "GMT+8", "yyyy-MM-dd");
  }
  
  const s = String(val).trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) {
    return s;
  }
  
  const parts = s.split(/[-/]/);
  if (parts.length === 3) {
    const y = parts[0];
    const m = parts[1].padStart(2, '0');
    const d = parts[2].padStart(2, '0');
    if (y.length === 4) return `${y}-${m}-${d}`;
  }
  
  const parsed = new Date(s);
  if (!isNaN(parsed.getTime())) {
    return Utilities.formatDate(parsed, Session.getScriptTimeZone() || "GMT+8", "yyyy-MM-dd");
  }
  
  return s;
}

/* ===== Helper Functions ===== */
function createJsonResponse(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}