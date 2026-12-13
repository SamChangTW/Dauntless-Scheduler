/**
 * Dauntless Scheduler v3.0.0 - Configuration
 * TSAA Dauntless Command v2.2 · CloudLink Diagnose Edition
 *
 * 🔴 紅線（MAINTENANCE.md §3.4）：API_URL 與 API_TOKEN 須與已部署之 GAS Script Properties 一致，切勿任意更改。
 */

const CONFIG = {
    // 版本號（與 sw.js CACHE_NAME 及 index.html ?v=8 同步升版）
    VERSION: "3.0.0",

    // Schedule CSV URL — 賽程資料表（公開發布的 CSV）
    SHEET_URL_SCHEDULE_CSV: "https://docs.google.com/spreadsheets/d/e/2PACX-1vQGNh5UyQtAbBRyMhD2qBBToQ68wH2J2_R9Yd-n97fTHv6LgWZZp_XRUEQ_9-j7opRu4pzSRWnZ-Sxs/pub?output=csv",

    // Holiday CSV URL — 假期資料表（公開發布的 CSV - 舊版備用）
    SHEET_URL_HOLIDAY_CSV: "https://docs.google.com/spreadsheets/d/e/2PACX-1vQPWkSisyPrrYRbZirLg6Xc9v1Z7eQHeO-aBNYbopP2pfqj5PAkqhznaYnmJzQh2H1PRnL_-GeMThYT/pub?output=csv",

    // Auto-Updating JSON API URL — 台灣開源社群維護的行政院休假日曆 JSON API（主用）
    JSON_HOLIDAY_API: "https://cdn.jsdelivr.net/gh/ruyut/TaiwanCalendar/data/",

    // Apps Script Web App URL — 部署的 API 端點（用於寫入／刪除資料）
    API_URL: "https://script.google.com/macros/s/AKfycbx-Swaae1ViPD3S-EHM9uNKj3KOfwsnmw42JuE098aqC3XilElUihT7NtNnFeAxe0ksPw/exec",

    // API Token — 寫入端點驗證令牌（與 GAS Script Properties 一致）
    API_TOKEN: "ds_token_changeme_27x4"
};
