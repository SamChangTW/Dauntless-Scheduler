/**
 * Dauntless Scheduler v3.0.0 — Pure Domain Core (UMD)
 * 瀏覽器掛載於 window.SchedulerCore；Node 測試以 require('./web/scheduler-core.js') 載入。
 *
 * 職責：
 *  1. 嚴格本機時區日期運算（零 UTC 偏移）、RFC-4180 CSV 與台灣國定假日 JSON 解析
 *  2. 週日防呆與避開規則（非週日、三日以上國定連假、已排程碰撞）
 *  3. 未來 12 週快選列與未來二季（24 週）避開清單計算
 *  4. 賽程分類排序（即將出賽 / 歷史賽程）、LINE 隊群公告格式化與 .ics 行事曆匯出
 *  5. HTML XSS 轉義 esc()（嚴守 MAINTENANCE.md 鐵律 8）
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.SchedulerCore = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const HOURS = Array.from({ length: 10 }, (_, i) => String(i + 8).padStart(2, '0') + ':00');
  const VENUES = ['海客', '美堤', '其它'];

  /** HTML 轉義：CSV / API / 使用者來源字串進入 innerHTML 前必經此函式 */
  function esc(s) {
    return String(s ?? '').replace(/[&<>"']/g, (c) => ({
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#39;',
    }[c]));
  }

  /** 以本機時區解析 YYYY-MM-DD（避免 new Date('YYYY-MM-DD') 走 UTC 偏移） */
  function parseISOLocal(iso) {
    const parts = String(iso || '').trim().split('-').map(Number);
    if (parts.length !== 3 || parts.some(Number.isNaN)) return new Date(NaN);
    const d = new Date(parts[0], parts[1] - 1, parts[2]);
    if (d.getFullYear() !== parts[0] || d.getMonth() !== parts[1] - 1 || d.getDate() !== parts[2]) {
      return new Date(NaN);
    }
    return d;
  }

  function dateToISO(d) {
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }

  function getTodayISO(now) {
    return dateToISO(now instanceof Date ? now : new Date());
  }

  function normalizeDate(s) {
    if (!s) return '';
    const v = String(s).trim().replace(/\//g, '-');
    const m = v.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
    if (m) {
      const iso = `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
      return Number.isNaN(parseISOLocal(iso).getTime()) ? '' : iso;
    }
    const d = new Date(v);
    if (!Number.isNaN(d.getTime())) return dateToISO(d);
    return '';
  }

  function diffDays(fromISO, toISO) {
    const a = parseISOLocal(fromISO);
    const b = parseISOLocal(toISO);
    if (Number.isNaN(a.getTime()) || Number.isNaN(b.getTime())) return NaN;
    return Math.round((b.getTime() - a.getTime()) / (1000 * 3600 * 24));
  }

  function formatShortMD(iso) {
    const parts = String(iso || '').split('-');
    return parts.length === 3 ? `${parts[1]}/${parts[2]}` : String(iso || '');
  }

  function nextSundays(weeks = 12, baseDate) {
    const res = [];
    const base = baseDate instanceof Date
      ? new Date(baseDate.getFullYear(), baseDate.getMonth(), baseDate.getDate())
      : (typeof baseDate === 'string' ? parseISOLocal(baseDate) : new Date());
    const d = new Date(base.getFullYear(), base.getMonth(), base.getDate());
    while (d.getDay() !== 0) d.setDate(d.getDate() + 1);
    for (let i = 0; i < weeks; i++) {
      res.push(dateToISO(d));
      d.setDate(d.getDate() + 7);
    }
    return res;
  }

  // ── CSV & 假日資料解析 ──────────────────────────────────────────────
  function parseCSV(text) {
    const src = String(text || '').replace(/^\uFEFF/, '');
    const rows = [];
    let row = [];
    let field = '';
    let inQuotes = false;

    for (let i = 0; i < src.length; i++) {
      const c = src[i];
      const n = src[i + 1];
      if (c === '"') {
        if (inQuotes && n === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = !inQuotes;
        }
      } else if (c === ',' && !inQuotes) {
        row.push(field);
        field = '';
      } else if ((c === '\n' || c === '\r') && !inQuotes) {
        if (c === '\r' && n === '\n') i++;
        if (field !== '' || row.length) {
          row.push(field);
          rows.push(row);
          row = [];
          field = '';
        }
      } else {
        field += c;
      }
    }
    if (field !== '' || row.length) {
      row.push(field);
      rows.push(row);
    }
    return rows;
  }

  function findDateIndex(head) {
    const list = (head || []).map((x) => String(x || '').trim().toLowerCase());
    const candidates = ['date', '日期', 'day', 'day_of_week', '日期(iso)', 'date_iso'];
    for (const name of candidates) {
      const idx = list.indexOf(name);
      if (idx >= 0) return idx;
    }
    for (let i = 0; i < list.length; i++) {
      const h = list[i];
      if (/^date[^a-z]*|[^a-z]*date$/.test(h) || h.includes('日期')) return i;
    }
    return -1;
  }

  function parseTaiwanCalendarJson(data) {
    const set = new Set();
    if (!Array.isArray(data)) return set;
    for (const item of data) {
      if (item && item.isHoliday && item.date && String(item.date).length === 8) {
        const s = String(item.date);
        set.add(`${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}`);
      }
    }
    return set;
  }

  function parseHolidayCsv(text) {
    const set = new Set();
    const rows = parseCSV(text);
    if (!rows.length) return set;
    const head = rows[0].map((x) => String(x || '').trim().toLowerCase());
    const iDate = findDateIndex(head);
    const iHol = head.indexOf('is_holiday');
    if (iDate < 0) return set;

    for (let i = 1; i < rows.length; i++) {
      const r = rows[i];
      if (!r || r.length <= iDate) continue;
      const iso = normalizeDate(r[iDate]);
      const flag = iHol >= 0 && r.length > iHol ? String(r[iHol] || '').trim().toUpperCase() : 'TRUE';
      if (iso && flag === 'TRUE') set.add(iso);
    }
    return set;
  }

  // ── 賽程列解析、排序與統計 ──────────────────────────────────────────
  function parseScheduleRows(rows, todayISO) {
    const refToday = todayISO || getTodayISO();
    const upcoming = [];
    const past = [];
    const scheduledDates = new Set();
    const venueCounts = {};

    if (!Array.isArray(rows) || rows.length <= 1) {
      return { all: [], upcoming, past, scheduledDates, nextGame: null, venueCounts };
    }

    const head = rows[0].map((x) => String(x || '').trim().toLowerCase());
    const iDate = findDateIndex(head);
    const iTime = head.indexOf('time');
    const iVenue = head.indexOf('venue') > -1 ? head.indexOf('venue') : head.indexOf('league');
    const iNotes = head.indexOf('notes');

    const all = [];
    for (let i = 1; i < rows.length; i++) {
      const r = rows[i];
      if (!r || r.every((cell) => !String(cell || '').trim())) continue;
      const rawDate = iDate >= 0 ? String(r[iDate] || '').trim() : '';
      const iso = normalizeDate(rawDate);
      const time = iTime >= 0 ? String(r[iTime] || '').trim() : '';
      const venue = iVenue >= 0 ? String(r[iVenue] || '').trim() : '';
      const notes = iNotes >= 0 ? String(r[iNotes] || '').trim() : '';
      if (!iso && !venue && !time) continue;

      const item = {
        date: iso || rawDate,
        rawDate,
        time,
        timeRange: formatTimeRange(time),
        venue,
        notes,
        daysUntil: iso ? diffDays(refToday, iso) : NaN,
      };
      all.push(item);
      if (iso) scheduledDates.add(iso);
      if (venue) venueCounts[venue] = (venueCounts[venue] || 0) + 1;

      if (iso && iso >= refToday) upcoming.push(item);
      else past.push(item);
    }

    upcoming.sort((a, b) => a.date.localeCompare(b.date));
    past.sort((a, b) => b.date.localeCompare(a.date));

    return {
      all,
      upcoming,
      past,
      scheduledDates,
      nextGame: upcoming.length ? upcoming[0] : null,
      venueCounts,
    };
  }

  // ── 避開規則與未來週日概覽 ──────────────────────────────────────────
  function mapTagToText(tag) {
    switch (tag) {
      case 'NOT_SUNDAY': return '非週日，不可選';
      case 'HOLIDAY': return '國定連假（建議避開）';
      case 'SCHEDULED': return '該日期已安排賽程（任一聯盟）';
      default: return String(tag || '');
    }
  }

  function detectAvoidanceTags(isoDate, { holidays, scheduledDates, todayISO, maxDays = 180 } = {}) {
    const d = parseISOLocal(isoDate);
    if (Number.isNaN(d.getTime())) return [];
    if (d.getDay() !== 0) return ['NOT_SUNDAY'];

    const refToday = todayISO || getTodayISO();
    const diff = diffDays(refToday, isoDate);
    const tags = [];
    if (diff < 0 || diff > maxDays) return tags;

    if (holidays && typeof holidays.has === 'function') {
      const dMinus2 = new Date(d); dMinus2.setDate(d.getDate() - 2); // 週五
      const dMinus1 = new Date(d); dMinus1.setDate(d.getDate() - 1); // 週六
      const dPlus1 = new Date(d); dPlus1.setDate(d.getDate() + 1);   // 週一
      const isSun = holidays.has(isoDate);
      const isSat = holidays.has(dateToISO(dMinus1));
      const isFri = holidays.has(dateToISO(dMinus2));
      const isMon = holidays.has(dateToISO(dPlus1));
      if (isSun && isSat && (isFri || isMon)) tags.push('HOLIDAY');
    }

    if (scheduledDates && typeof scheduledDates.has === 'function' && scheduledDates.has(isoDate)) {
      tags.push('SCHEDULED');
    }
    return tags;
  }

  function buildSundayOverview(weeks, { holidays, scheduledDates, todayISO } = {}) {
    const refToday = todayISO || getTodayISO();
    const dates = nextSundays(weeks, refToday);
    return dates.map((iso) => {
      const tags = detectAvoidanceTags(iso, { holidays, scheduledDates, todayISO: refToday });
      let status = 'available';
      let label = '可排';
      if (tags.includes('SCHEDULED')) {
        status = 'scheduled';
        label = '已排';
      } else if (tags.includes('HOLIDAY')) {
        status = 'holiday';
        label = '連假';
      }
      return {
        iso,
        md: formatShortMD(iso),
        daysUntil: diffDays(refToday, iso),
        tags,
        reasonText: tags.map(mapTagToText).join('、'),
        status,
        label,
      };
    });
  }

  // ── 預約表單驗證 ────────────────────────────────────────────────────
  function validateBooking({ date, venue, slots, scheduledDates } = {}) {
    const errors = [];
    const warnings = [];
    const cleanDate = String(date || '').trim();
    const cleanVenue = String(venue || '').trim();
    const list = Array.isArray(slots) ? slots.filter(Boolean) : [];

    if (!cleanDate) {
      errors.push('請選擇星期日日期');
    } else {
      const d = parseISOLocal(cleanDate);
      if (Number.isNaN(d.getTime())) errors.push('日期格式無效');
      else if (d.getDay() !== 0) errors.push('賽程日期僅可選擇星期日');
    }

    if (!cleanVenue) errors.push('請選擇場地／聯盟');
    if (list.length < 2 || list.length > 4) errors.push('時間需選擇 2–4 個整點時段');

    if (cleanDate && scheduledDates && scheduledDates.has(cleanDate)) {
      warnings.push('該週日已有安排賽程，送出將新增第二筆紀錄');
    }
    if (list.length >= 2) {
      const hrs = list.map((s) => parseInt(s, 10)).filter((n) => !Number.isNaN(n)).sort((a, b) => a - b);
      for (let i = 1; i < hrs.length; i++) {
        if (hrs[i] - hrs[i - 1] !== 1) {
          warnings.push('所選整點時段非連續，請確認是否為分段賽程');
          break;
        }
      }
    }
    return { ok: errors.length === 0, errors, warnings };
  }

  // ── 時間範圍、LINE 隊群公告與 .ics 行事曆匯出 ───────────────────────
  function parseHoursList(slotsOrStr) {
    const arr = Array.isArray(slotsOrStr)
      ? slotsOrStr
      : String(slotsOrStr || '').trim().split(/[\s,]+/).filter(Boolean);
    return arr
      .map((s) => {
        const m = String(s).match(/^(\d{1,2}):(\d{2})$/);
        return m ? parseInt(m[1], 10) : NaN;
      })
      .filter((n) => !Number.isNaN(n))
      .sort((a, b) => a - b);
  }

  function formatTimeRange(slotsOrStr) {
    const hrs = parseHoursList(slotsOrStr);
    if (!hrs.length) return String(slotsOrStr || '').trim();
    let consecutive = true;
    for (let i = 1; i < hrs.length; i++) {
      if (hrs[i] - hrs[i - 1] !== 1) { consecutive = false; break; }
    }
    const pad = (h) => `${String(h).padStart(2, '0')}:00`;
    if (consecutive) {
      return `${pad(hrs[0])}–${pad(hrs[hrs.length - 1] + 1)}`;
    }
    return hrs.map(pad).join(' / ');
  }

  function formatLineAnnouncement(game) {
    if (!game || !game.date) return '';
    const range = game.timeRange || formatTimeRange(game.time);
    const lines = [
      '【無畏者慢壘隊賽程公告】',
      `日期：${game.date}（日）`,
      `時間：${range || '待定'}`,
      `場地：${game.venue || '待定'}`,
    ];
    if (game.notes) lines.push(`備註：${game.notes}`);
    lines.push('請隊員準時到場熱身！');
    return lines.join('\n');
  }

  function formatUpcomingLineSummary(games) {
    const list = Array.isArray(games) ? games : [];
    if (!list.length) return '【無畏者慢壘隊賽程】目前尚無已安排之未來賽程。';
    const lines = ['【無畏者慢壘隊・近期賽程總覽】'];
    for (const g of list) {
      const range = g.timeRange || formatTimeRange(g.time);
      const notePart = g.notes ? `（${g.notes}）` : '';
      lines.push(`• ${g.date}（日）${range}｜${g.venue}${notePart}`);
    }
    return lines.join('\n');
  }

  function buildCalendarIcs(game) {
    if (!game || !game.date) return '';
    const cleanDate = normalizeDate(game.date);
    if (!cleanDate) return '';
    const ymd = cleanDate.replace(/-/g, '');
    const hrs = parseHoursList(game.time);
    const startH = hrs.length ? hrs[0] : 8;
    const endH = hrs.length ? hrs[hrs.length - 1] + 1 : 12;
    const pad = (n) => String(n).padStart(2, '0');
    const dtStart = `${ymd}T${pad(startH)}0000`;
    const dtEnd = `${ymd}T${pad(endH)}0000`;
    const icsEsc = (s) => String(s || '').replace(/\\/g, '\\\\').replace(/\n/g, '\\n').replace(/,/g, '\\,').replace(/;/g, '\\;');
    const summary = `無畏者慢壘賽程（${game.venue || '球場'}）`;
    const desc = game.notes ? `備註：${game.notes}` : 'TSAA Dauntless 慢壘排程';
    const uid = `dauntless-${ymd}-${pad(startH)}@tsaa-dauntless`;
    return [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'PRODID:-//TSAA Dauntless//Scheduler v3.0//ZH',
      'CALSCALE:GREGORIAN',
      'BEGIN:VEVENT',
      `UID:${uid}`,
      `DTSTART;TZID=Asia/Taipei:${dtStart}`,
      `DTEND;TZID=Asia/Taipei:${dtEnd}`,
      `SUMMARY:${icsEsc(summary)}`,
      `LOCATION:${icsEsc(game.venue || '')}`,
      `DESCRIPTION:${icsEsc(desc)}`,
      'END:VEVENT',
      'END:VCALENDAR',
    ].join('\r\n');
  }

  return {
    HOURS,
    VENUES,
    esc,
    parseISOLocal,
    dateToISO,
    getTodayISO,
    normalizeDate,
    diffDays,
    formatShortMD,
    nextSundays,
    parseCSV,
    findDateIndex,
    parseTaiwanCalendarJson,
    parseHolidayCsv,
    parseScheduleRows,
    mapTagToText,
    detectAvoidanceTags,
    buildSundayOverview,
    validateBooking,
    formatTimeRange,
    formatLineAnnouncement,
    formatUpcomingLineSummary,
    buildCalendarIcs,
  };
});
