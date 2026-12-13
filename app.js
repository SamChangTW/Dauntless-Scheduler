/**
 * Dauntless Scheduler v3.0.0 — Main Application Controller
 * - 零行內事件、零未轉義 innerHTML（全數過 SchedulerCore.esc）、零原生 alert() 阻塞
 * - 完整保留 GAS API 契約（addSchedule / deleteSchedule / ping + CONFIG.API_TOKEN 不動）
 * - 新增：未來 12 週週日快選、下一場賽程倒數、LINE 隊群公告一鍵複製、.ics 匯出、5 秒復原刪除
 */
(function () {
  'use strict';

  const C = window.SchedulerCore;
  const THEME_KEY = 'ds_theme_v3';

  const $ = (id) => document.getElementById(id);
  const el = {
    metaTheme: $('meta-theme-color'),
    syncDot: $('syncDot'),
    btnTheme: $('btnTheme'),
    themeLabel: $('themeLabel'),
    btnReload: $('btnReload'),
    toast: $('toast'),

    tabs: [...document.querySelectorAll('.nav-tab')],
    views: {
      book: $('view-book'),
      games: $('view-games'),
      health: $('view-health'),
    },
    upcomingBadge: $('upcomingBadge'),

    nextGameCountdown: $('nextGameCountdown'),
    nextGameDate: $('nextGameDate'),
    nextGameMeta: $('nextGameMeta'),
    btnHeroLine: $('btnHeroLine'),
    btnHeroIcs: $('btnHeroIcs'),

    form: $('dlgForm'),
    sundayStrip: $('sundayQuickStrip'),
    dateInput: $('f_date'),
    btnSnapSunday: $('btnSnapSunday'),
    avoidHint: $('avoidHint'),
    venuePills: [...document.querySelectorAll('.venue-pill')],
    venueSelect: $('f_venue'),
    slotWrap: $('slotWrap'),
    slotCountBadge: $('slotCountBadge'),
    notesInput: $('f_notes'),
    btnSubmit: $('btnSubmit'),
    btnSubmitText: $('btnSubmitText'),

    postSaveBanner: $('postSaveBanner'),
    postSaveSummary: $('postSaveSummary'),
    btnPostSaveLine: $('btnPostSaveLine'),
    btnPostSaveIcs: $('btnPostSaveIcs'),

    btnCopyAllLine: $('btnCopyAllLine'),
    btnHistory: $('btnHistory'),
    segButtons: [...document.querySelectorAll('.seg-btn')],
    segUpcomingCount: $('segUpcomingCount'),
    segPastCount: $('segPastCount'),
    gamesList: $('gamesList'),

    avoidCountTag: $('avoidCountTag'),
    avoidListWrap: $('avoidListWrap'),
    btnValidate: $('btnValidate'),
    validateWrap: $('validateWrap'),
    consoleBox: $('console'),
    logLineCount: $('logLineCount'),
  };

  // ── 應用狀態 ────────────────────────────────────────────────────────
  const state = {
    scheduleRows: null,
    parsed: C.parseScheduleRows([], C.getTodayISO()),
    holidays: new Set(),
    holidayLoaded: false,
    selectedSlots: new Set(),
    selectedVenue: '',
    gamesFilter: 'upcoming',
    lastSavedGame: null,
    submitting: false,
    logLines: 0,
  };
  const pendingDeletes = new Map();

  // ── Log & Toast & Theme ─────────────────────────────────────────────
  function log(msg) {
    const now = new Date();
    const ts = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}:${String(now.getSeconds()).padStart(2, '0')}`;
    state.logLines += 1;
    el.consoleBox.textContent += `[${ts}] ${msg}\n`;
    el.logLineCount.textContent = `${state.logLines} 筆`;
  }

  let toastTimer = null;
  function showToast(msg) {
    el.toast.textContent = msg;
    el.toast.classList.remove('hidden');
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.toast.classList.add('hidden'), 2400);
  }

  function applyTheme(mode, notify) {
    const next = mode === 'light' ? 'light' : 'dark';
    document.documentElement.dataset.theme = next;
    el.metaTheme.content = next === 'light' ? '#F5F3FA' : '#14132B';
    el.btnTheme.setAttribute('aria-pressed', String(next === 'light'));
    el.themeLabel.textContent = next === 'light' ? '日光' : '暗黑';
    try { localStorage.setItem(THEME_KEY, next); } catch (_) {}
    if (notify) showToast(next === 'light' ? '已切換為球場日光高對比模式' : '已切換為無畏暗夜紫模式');
  }

  function setSyncStatus(status) {
    el.syncDot.className = `sync-dot${status === 'loading' ? ' is-loading' : (status === 'error' ? ' is-error' : '')}`;
    el.btnReload.classList.toggle('is-spinning', status === 'loading');
  }

  // ── 分頁切換 ────────────────────────────────────────────────────────
  function switchTab(tab) {
    if (!el.views[tab]) return;
    for (const [k, view] of Object.entries(el.views)) view.classList.toggle('hidden', k !== tab);
    for (const b of el.tabs) {
      const on = b.dataset.tab === tab;
      b.classList.toggle('active', on);
      b.setAttribute('aria-selected', String(on));
    }
    if (tab === 'games') renderGamesList();
    if (tab === 'health') renderAvoidList();
    window.scrollTo({ top: 0, behavior: 'instant' });
  }

  // ── 複製與 .ics 下載輔助 ────────────────────────────────────────────
  function copyText(text, successMsg) {
    if (!text) return;
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text)
        .then(() => showToast(successMsg || '已複製至剪貼簿'))
        .catch(() => fallbackCopy(text, successMsg));
    } else {
      fallbackCopy(text, successMsg);
    }
  }

  function fallbackCopy(text, successMsg) {
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
      showToast(successMsg || '已複製至剪貼簿');
    } catch (_) {
      showToast('無法自動複製，請手動選取');
    }
  }

  function downloadIcs(game) {
    const ics = C.buildCalendarIcs(game);
    if (!ics) return showToast('無有效日期可匯出');
    const blob = new Blob([ics], { type: 'text/calendar;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `Dauntless_${game.date}_${game.venue || 'game'}.ics`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    showToast('已下載行事曆檔案（.ics）');
  }

  // ── 雲端資料載入 ────────────────────────────────────────────────────
  async function loadSchedule() {
    if (!CONFIG.SHEET_URL_SCHEDULE_CSV || CONFIG.SHEET_URL_SCHEDULE_CSV.startsWith('<<<')) {
      throw new Error('未設定 SHEET_URL_SCHEDULE_CSV');
    }
    const text = await CORSProxyHelper.fetchWithProxy(CONFIG.SHEET_URL_SCHEDULE_CSV);
    return C.parseCSV(text);
  }

  async function loadHoliday() {
    const merged = new Set();
    const yr = new Date().getFullYear();
    let jsonOk = false;

    if (CONFIG.JSON_HOLIDAY_API) {
      try {
        const urls = [`${CONFIG.JSON_HOLIDAY_API}${yr}.json`, `${CONFIG.JSON_HOLIDAY_API}${yr + 1}.json`];
        for (const u of urls) {
          const res = await fetch(u, { cache: 'no-store' });
          if (res.ok) {
            const items = C.parseTaiwanCalendarJson(await res.json());
            for (const iso of items) merged.add(iso);
            jsonOk = true;
          }
        }
      } catch (err) {
        log('Holiday JSON 讀取失敗，改走備用 CSV：' + err.message);
      }
    }

    if (!jsonOk) {
      if (!CONFIG.SHEET_URL_HOLIDAY_CSV || CONFIG.SHEET_URL_HOLIDAY_CSV.startsWith('<<<')) {
        throw new Error('Holiday JSON 與備用 CSV 均無法讀取');
      }
      const csvText = await CORSProxyHelper.fetchWithProxy(CONFIG.SHEET_URL_HOLIDAY_CSV);
      for (const iso of C.parseHolidayCsv(csvText)) merged.add(iso);
    }
    return merged;
  }

  async function refreshAllData(silent) {
    setSyncStatus('loading');
    let hasError = false;

    const [schedRes, holRes] = await Promise.allSettled([loadSchedule(), loadHoliday()]);

    if (schedRes.status === 'fulfilled') {
      state.scheduleRows = schedRes.value;
      state.parsed = C.parseScheduleRows(schedRes.value, C.getTodayISO());
      log(`雲端賽程同步完成：共 ${state.parsed.all.length} 筆（即將出賽 ${state.parsed.upcoming.length} 筆）`);
    } else {
      hasError = true;
      log('雲端賽程同步失敗：' + schedRes.reason.message);
    }

    if (holRes.status === 'fulfilled') {
      state.holidays = holRes.value;
      state.holidayLoaded = true;
      log(`國定假日資料同步完成：共 ${state.holidays.size} 日`);
    } else {
      log('國定假日同步失敗：' + holRes.reason.message);
    }

    setSyncStatus(hasError ? 'error' : 'ok');
    renderAllViews();
    if (!silent) showToast(hasError ? '部分雲端資料載入失敗，可於診斷頁檢查' : '雲端賽程已更新');
  }

  // ── 畫面渲染 ────────────────────────────────────────────────────────
  function renderAllViews() {
    renderNextGameHero();
    renderSundayStrip();
    updateDateHint();
    syncUpcomingCounts();
    renderGamesList();
    renderAvoidList();
  }

  function renderNextGameHero() {
    const g = state.parsed.nextGame;
    if (!g) {
      el.nextGameCountdown.textContent = '尚無排程';
      el.nextGameDate.textContent = '近期尚未安排賽程';
      el.nextGameMeta.textContent = '可由下方「未來 12 週週日快選」立即建立';
      el.btnHeroLine.classList.add('hidden');
      el.btnHeroIcs.classList.add('hidden');
      return;
    }

    const countdownText = g.daysUntil === 0 ? '就是今天' : `${g.daysUntil} 天後`;
    el.nextGameCountdown.textContent = countdownText;
    el.nextGameDate.textContent = `${g.date}（日）`;
    const parts = [g.timeRange || g.time, g.venue ? `${g.venue}` : ''].filter(Boolean);
    if (g.notes) parts.push(g.notes);
    el.nextGameMeta.textContent = parts.join(' · ');
    el.btnHeroLine.classList.remove('hidden');
    el.btnHeroIcs.classList.remove('hidden');
  }

  function renderSundayStrip() {
    const list = C.buildSundayOverview(12, {
      holidays: state.holidays,
      scheduledDates: state.parsed.scheduledDates,
      todayISO: C.getTodayISO(),
    });
    const currentVal = el.dateInput.value;

    el.sundayStrip.replaceChildren(...list.map((item) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `sunday-chip${currentVal === item.iso ? ' active' : ''}`;
      btn.dataset.iso = item.iso;

      const dot = document.createElement('i');
      dot.className = `dot ${item.status === 'scheduled' ? 'dot-sched' : (item.status === 'holiday' ? 'dot-hol' : 'dot-avail')}`;
      const md = document.createElement('span');
      md.className = 'chip-md';
      md.textContent = item.md;
      const st = document.createElement('span');
      st.className = 'chip-st';
      st.textContent = item.label;

      btn.append(dot, md, st);
      btn.addEventListener('click', () => {
        el.dateInput.value = item.iso;
        el.btnSnapSunday.classList.add('hidden');
        renderSundayStrip();
        updateDateHint();
      });
      return btn;
    }));
  }

  function updateDateHint() {
    const val = el.dateInput.value.trim();
    if (!val) {
      el.avoidHint.classList.add('hidden');
      el.btnSnapSunday.classList.add('hidden');
      return;
    }

    const tags = C.detectAvoidanceTags(val, {
      holidays: state.holidays,
      scheduledDates: state.parsed.scheduledDates,
      todayISO: C.getTodayISO(),
    });

    if (tags.includes('NOT_SUNDAY')) {
      el.avoidHint.textContent = '非星期日：慢壘排程僅限週日，請改選或點右側自動對齊最近週日。';
      el.avoidHint.className = 'hint-bar is-bad';
      el.btnSnapSunday.classList.remove('hidden');
      return;
    }

    el.btnSnapSunday.classList.add('hidden');
    if (tags.length > 0) {
      el.avoidHint.textContent = `提醒：${tags.map(C.mapTagToText).join('、')}`;
      el.avoidHint.className = 'hint-bar';
    } else {
      el.avoidHint.textContent = `${val}（日）無連假與賽程衝突，可安心安排。`;
      el.avoidHint.className = 'hint-bar is-ok';
    }
  }

  function renderTimeSlots() {
    el.slotWrap.replaceChildren(...C.HOURS.map((label) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `slot-btn${state.selectedSlots.has(label) ? ' active' : ''}`;
      btn.textContent = label;
      btn.setAttribute('aria-pressed', String(state.selectedSlots.has(label)));
      btn.addEventListener('click', () => {
        if (state.selectedSlots.has(label)) {
          state.selectedSlots.delete(label);
        } else {
          if (state.selectedSlots.size >= 4) {
            showToast('最多可選 4 個整點時段');
            return;
          }
          state.selectedSlots.add(label);
        }
        renderTimeSlots();
      });
      return btn;
    }));

    const n = state.selectedSlots.size;
    el.slotCountBadge.textContent = `已選 ${n} / 4`;
    el.slotCountBadge.className = `count-pill${n >= 2 && n <= 4 ? ' is-valid' : (n > 4 ? ' is-over' : '')}`;
  }

  function selectVenue(venue) {
    state.selectedVenue = venue;
    el.venueSelect.value = venue;
    for (const b of el.venuePills) {
      const on = b.dataset.venue === venue;
      b.classList.toggle('active', on);
      b.setAttribute('aria-pressed', String(on));
    }
  }

  function syncUpcomingCounts() {
    const upN = state.parsed.upcoming.length;
    const pastN = state.parsed.past.length;
    el.segUpcomingCount.textContent = String(upN);
    el.segPastCount.textContent = String(pastN);
    el.upcomingBadge.textContent = upN > 99 ? '99+' : String(upN);
    el.upcomingBadge.classList.toggle('hidden', upN === 0);
  }

  function renderGamesList() {
    const isUpcoming = state.gamesFilter === 'upcoming';
    const list = isUpcoming ? state.parsed.upcoming : state.parsed.past;

    if (!list.length) {
      el.gamesList.replaceChildren();
      const p = document.createElement('p');
      p.className = 'empty-hint';
      p.textContent = isUpcoming ? '目前尚無已安排之未來賽程。' : '尚無歷史賽程紀錄。';
      el.gamesList.appendChild(p);
      return;
    }

    el.gamesList.replaceChildren(...list.map((g) => {
      const card = document.createElement('article');
      card.className = 'game-item';
      const delKey = `${g.rawDate || g.date}|${g.venue}|${g.time}`;

      if (pendingDeletes.has(delKey)) {
        const rec = pendingDeletes.get(delKey);
        rec.cardElement = card;
        renderUndoCard(card, delKey, rec.secondsLeft);
        return card;
      }

      const top = document.createElement('div');
      top.className = 'game-top';
      const dt = document.createElement('span');
      dt.className = 'game-date';
      dt.textContent = `${g.date}（日）`;

      const badges = document.createElement('div');
      badges.className = 'game-badges';
      if (isUpcoming && !Number.isNaN(g.daysUntil)) {
        const dTag = document.createElement('span');
        dTag.className = 'days-tag';
        dTag.textContent = g.daysUntil === 0 ? '今天' : `${g.daysUntil} 天後`;
        badges.appendChild(dTag);
      }
      if (g.venue) {
        const vTag = document.createElement('span');
        vTag.className = 'venue-tag';
        vTag.textContent = g.venue;
        badges.appendChild(vTag);
      }
      top.append(dt, badges);

      const meta = document.createElement('div');
      meta.className = 'game-meta';
      const tm = document.createElement('span');
      tm.className = 'game-time';
      tm.textContent = g.timeRange || g.time || '時間未填';
      meta.appendChild(tm);
      if (g.notes) {
        const nt = document.createElement('span');
        nt.className = 'game-notes';
        nt.textContent = g.notes;
        meta.appendChild(nt);
      }

      const actions = document.createElement('div');
      actions.className = 'game-actions';

      const btnLine = document.createElement('button');
      btnLine.type = 'button';
      btnLine.className = 'ghost-mini-btn';
      btnLine.textContent = '複製 LINE 公告';
      btnLine.addEventListener('click', () => copyText(C.formatLineAnnouncement(g), '已複製 LINE 賽程公告'));

      const btnIcs = document.createElement('button');
      btnIcs.type = 'button';
      btnIcs.className = 'ghost-mini-btn';
      btnIcs.textContent = '下載 .ics';
      btnIcs.addEventListener('click', () => downloadIcs(g));

      actions.append(btnLine, btnIcs);

      if (isUpcoming) {
        const btnDel = document.createElement('button');
        btnDel.type = 'button';
        btnDel.className = 'danger-mini-btn';
        btnDel.textContent = '刪除';
        btnDel.addEventListener('click', () => startPendingDelete(card, g));
        actions.appendChild(btnDel);
      }

      card.append(top, meta, actions);
      return card;
    }));
  }

  function renderAvoidList() {
    const all24 = C.buildSundayOverview(24, {
      holidays: state.holidays,
      scheduledDates: state.parsed.scheduledDates,
      todayISO: C.getTodayISO(),
    });
    const avoid = all24.filter((item) => item.tags.length > 0);
    el.avoidCountTag.textContent = `${avoid.length} / 24 週`;

    if (!avoid.length) {
      el.avoidListWrap.replaceChildren();
      const p = document.createElement('p');
      p.className = 'empty-hint';
      p.textContent = '未來二季（24 週）目前未偵測到需避開之週日。';
      el.avoidListWrap.appendChild(p);
      return;
    }

    el.avoidListWrap.replaceChildren(...avoid.map((item) => {
      const row = document.createElement('div');
      row.className = 'avoid-row';

      const dt = document.createElement('span');
      dt.className = 'avoid-date';
      dt.textContent = `${item.iso}（日）`;

      const reason = document.createElement('span');
      reason.className = `avoid-reason ${item.status === 'holiday' ? 'is-hol' : 'is-sched'}`;
      reason.textContent = item.reasonText;

      row.append(dt, reason);
      return row;
    }));
  }

  // ── 寫入雲端（保留 100% GAS 契約＋防重送＋自動刷新）──────────────────
  async function onSubmit(ev) {
    ev.preventDefault();
    if (state.submitting) return;

    const date = el.dateInput.value.trim();
    const venue = state.selectedVenue;
    const notes = el.notesInput.value.trim();
    const slots = [...state.selectedSlots].sort();

    const check = C.validateBooking({
      date,
      venue,
      slots,
      scheduledDates: state.parsed.scheduledDates,
    });

    if (!check.ok) {
      el.avoidHint.textContent = check.errors[0];
      el.avoidHint.className = 'hint-bar is-bad';
      showToast(check.errors[0]);
      return;
    }

    if (!CONFIG.API_URL || CONFIG.API_URL.startsWith('<<<')) {
      showToast('尚未設定 CONFIG.API_URL');
      return;
    }

    state.submitting = true;
    el.btnSubmit.disabled = true;
    el.btnSubmitText.textContent = '寫入雲端中…';

    const payload = {
      action: 'addSchedule',
      token: CONFIG.API_TOKEN,
      date,
      venue,
      time: slots,
      notes,
    };
    log(`POST addSchedule → ${date} ${venue} ${slots.join(' ')}`);

    try {
      const res = await fetch(CONFIG.API_URL, {
        method: 'POST',
        redirect: 'follow',
        // 不手動設 Content-Type，避免 Apps Script 觸發 CORS OPTIONS 預檢
        body: JSON.stringify(payload),
      });
      const text = await res.text();
      let data;
      try { data = JSON.parse(text); } catch (_) { data = { raw: text }; }

      if (!res.ok || (data && data.ok === false) || (data && data.status === 'error')) {
        const reason = (data && data.message) || `HTTP ${res.status}`;
        log('寫入失敗：' + text);
        showToast('寫入失敗：' + reason);
        return;
      }

      log('寫入完成：' + text);
      const savedGame = {
        date,
        venue,
        time: slots.join(' '),
        timeRange: C.formatTimeRange(slots),
        notes,
      };
      state.lastSavedGame = savedGame;
      el.postSaveSummary.textContent = `${savedGame.date}（日）${savedGame.timeRange} · ${savedGame.venue}${savedGame.notes ? ` · ${savedGame.notes}` : ''}`;
      el.postSaveBanner.classList.remove('hidden');

      // 立即更新本機狀態並背景重拉雲端試算表確認同步
      state.selectedSlots.clear();
      el.notesInput.value = '';
      renderTimeSlots();
      showToast('賽程已寫入雲端');
      refreshAllData(true);
    } catch (err) {
      log('寫入連線錯誤：' + err.message);
      showToast('連線錯誤：' + err.message);
    } finally {
      state.submitting = false;
      el.btnSubmit.disabled = false;
      el.btnSubmitText.textContent = '儲存賽程至雲端';
    }
  }

  // ── 5 秒復原刪除狀態機（零 inline style、完全 DOM API）─────────────
  function renderUndoCard(card, delKey, secondsLeft) {
    card.className = 'undo-row';
    card.replaceChildren();
    const msg = document.createElement('span');
    msg.append(document.createTextNode('賽程將於 '));
    const strong = document.createElement('strong');
    strong.className = 'countdown-sec';
    strong.textContent = String(secondsLeft);
    msg.append(strong, document.createTextNode(' 秒後自雲端刪除…'));

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'undo-btn';
    btn.textContent = '復原';
    btn.addEventListener('click', () => undoPendingDelete(delKey));

    card.append(msg, btn);
  }

  function startPendingDelete(card, game) {
    const rawDate = game.rawDate || game.date;
    const delKey = `${rawDate}|${game.venue}|${game.time}`;
    if (pendingDeletes.has(delKey)) return;

    const record = {
      game,
      rawDate,
      secondsLeft: 5,
      cardElement: card,
      intervalId: null,
      timeoutId: null,
    };

    renderUndoCard(card, delKey, record.secondsLeft);

    record.intervalId = setInterval(() => {
      record.secondsLeft -= 1;
      const secEl = record.cardElement && record.cardElement.querySelector('.countdown-sec');
      if (secEl) secEl.textContent = String(Math.max(0, record.secondsLeft));
      if (record.secondsLeft <= 0) clearInterval(record.intervalId);
    }, 1000);

    record.timeoutId = setTimeout(() => {
      executeDelete(delKey, false);
    }, 5000);

    pendingDeletes.set(delKey, record);
  }

  function undoPendingDelete(delKey) {
    const record = pendingDeletes.get(delKey);
    if (!record) return;
    clearTimeout(record.timeoutId);
    clearInterval(record.intervalId);
    pendingDeletes.delete(delKey);
    log(`已取消刪除賽程：${record.game.date} ${record.game.venue}`);
    showToast('已復原賽程');
    renderGamesList();
  }

  async function executeDelete(delKey, quiet) {
    const record = pendingDeletes.get(delKey);
    if (!record) return;
    clearTimeout(record.timeoutId);
    clearInterval(record.intervalId);
    pendingDeletes.delete(delKey);

    if (record.cardElement) {
      record.cardElement.className = 'game-item';
      record.cardElement.textContent = '正在自雲端移除此筆賽程…';
    }

    const ok = await sendDeleteRequest(record.rawDate, record.game.time, record.game.venue);
    if (ok) {
      log(`雲端賽程已刪除：${record.game.date} ${record.game.venue} ${record.game.time}`);
      if (!quiet) {
        showToast('已自雲端刪除賽程');
        refreshAllData(true);
      }
    } else if (!quiet) {
      showToast('刪除失敗，已恢復該筆賽程');
      renderGamesList();
    }
  }

  function flushPendingDeletes(quiet) {
    for (const delKey of [...pendingDeletes.keys()]) {
      executeDelete(delKey, quiet);
    }
  }

  async function sendDeleteRequest(date, time, venue) {
    if (!CONFIG.API_URL || CONFIG.API_URL.startsWith('<<<')) return false;
    log(`POST deleteSchedule → ${date} ${venue} ${time}`);
    try {
      const res = await fetch(CONFIG.API_URL, {
        method: 'POST',
        redirect: 'follow',
        body: JSON.stringify({
          action: 'deleteSchedule',
          token: CONFIG.API_TOKEN,
          date,
          time,
          venue,
        }),
      });
      const text = await res.text();
      let data;
      try { data = JSON.parse(text); } catch (_) { data = { raw: text }; }
      if (!res.ok || (data && data.ok === false) || (data && data.status === 'error')) {
        log('雲端刪除失敗：' + text);
        return false;
      }
      return true;
    } catch (err) {
      log('雲端刪除錯誤：' + err.message);
      return false;
    }
  }

  // ── 自動連線診斷（CloudLink Diagnose）───────────────────────────────
  async function autoValidate() {
    el.btnValidate.disabled = true;
    el.btnValidate.textContent = '檢測中…';
    el.validateWrap.replaceChildren();

    const pushRow = (ok, text) => {
      const div = document.createElement('div');
      div.className = `val-row ${ok ? 'ok' : 'bad'}`;
      div.textContent = `${ok ? '[PASS]' : '[FAIL]'} ${text}`;
      el.validateWrap.appendChild(div);
    };

    try {
      await loadSchedule();
      pushRow(true, 'SHEET_URL_SCHEDULE_CSV 讀取成功');
    } catch (e) {
      pushRow(false, `SHEET_URL_SCHEDULE_CSV 失敗：${e.message}`);
    }

    try {
      const hs = await loadHoliday();
      pushRow(true, `國定假日 API / CSV 正常（${hs.size} 日）`);
    } catch (e) {
      pushRow(false, `國定假日資料讀取失敗：${e.message}`);
    }

    if (!CONFIG.API_URL || CONFIG.API_URL.startsWith('<<<')) {
      pushRow(false, 'API_URL 尚未設定');
    } else {
      pushRow(true, 'API_URL 已設定（Apps Script 自動略過 OPTIONS）');
      const hasTok = Boolean(CONFIG.API_TOKEN && !CONFIG.API_TOKEN.startsWith('<<<'));
      pushRow(hasTok, hasTok ? 'API_TOKEN 已設定' : 'API_TOKEN 尚未設定');

      try {
        const g = await fetch(`${CONFIG.API_URL}?ping=1`, { method: 'GET' });
        pushRow(g.ok, g.ok ? 'API_URL GET Ping 正常' : `API_URL GET 狀態碼 ${g.status}`);
      } catch (e) {
        pushRow(false, `API_URL GET 失敗：${e.message}`);
      }

      try {
        const p = await fetch(CONFIG.API_URL, {
          method: 'POST',
          redirect: 'follow',
          body: JSON.stringify({ action: 'ping', token: CONFIG.API_TOKEN }),
        });
        pushRow(p.ok, p.ok ? 'API_URL POST Ping 正常' : `API_URL POST 狀態碼 ${p.status}`);
      } catch (e) {
        pushRow(false, `API_URL POST 失敗：${e.message}`);
      }
    }

    el.btnValidate.disabled = false;
    el.btnValidate.textContent = '執行驗證';
  }

  function openHistorySheet() {
    const url = CONFIG.SHEET_URL_SCHEDULE_CSV;
    if (!url || url.startsWith('<<<')) return showToast('尚未設定試算表連結');
    const viewUrl = url.replace(/([?&])output=csv\b/, '$1output=html');
    window.open(viewUrl || url, '_blank', 'noopener,noreferrer');
  }

  // ── 事件繫結 ────────────────────────────────────────────────────────
  el.btnTheme.addEventListener('click', () => {
    const next = document.documentElement.dataset.theme === 'light' ? 'dark' : 'light';
    applyTheme(next, true);
  });
  el.btnReload.addEventListener('click', () => {
    flushPendingDeletes(true);
    refreshAllData(false);
  });

  el.dateInput.addEventListener('change', () => {
    renderSundayStrip();
    updateDateHint();
  });
  el.btnSnapSunday.addEventListener('click', () => {
    const val = el.dateInput.value || C.getTodayISO();
    const snapped = C.nextSundays(1, val)[0];
    if (snapped) {
      el.dateInput.value = snapped;
      renderSundayStrip();
      updateDateHint();
      showToast(`已對齊最近週日：${snapped}`);
    }
  });

  for (const b of el.venuePills) {
    b.addEventListener('click', () => selectVenue(b.dataset.venue));
  }

  el.form.addEventListener('submit', onSubmit);

  el.btnHeroLine.addEventListener('click', () => {
    if (state.parsed.nextGame) copyText(C.formatLineAnnouncement(state.parsed.nextGame), '已複製下一場賽程 LINE 公告');
  });
  el.btnHeroIcs.addEventListener('click', () => {
    if (state.parsed.nextGame) downloadIcs(state.parsed.nextGame);
  });
  el.btnPostSaveLine.addEventListener('click', () => {
    if (state.lastSavedGame) copyText(C.formatLineAnnouncement(state.lastSavedGame), '已複製 LINE 賽程公告');
  });
  el.btnPostSaveIcs.addEventListener('click', () => {
    if (state.lastSavedGame) downloadIcs(state.lastSavedGame);
  });

  el.btnCopyAllLine.addEventListener('click', () => {
    copyText(C.formatUpcomingLineSummary(state.parsed.upcoming), '已複製近期賽程總覽');
  });
  el.btnHistory.addEventListener('click', openHistorySheet);

  for (const seg of el.segButtons) {
    seg.addEventListener('click', () => {
      state.gamesFilter = seg.dataset.filter;
      for (const s of el.segButtons) s.classList.toggle('active', s === seg);
      renderGamesList();
    });
  }

  el.btnValidate.addEventListener('click', autoValidate);

  for (const tabBtn of el.tabs) {
    tabBtn.addEventListener('click', () => switchTab(tabBtn.dataset.tab));
  }

  window.addEventListener('beforeunload', (e) => {
    if (pendingDeletes.size > 0) {
      flushPendingDeletes(true);
      e.preventDefault();
      e.returnValue = '賽程刪除尚未同步至雲端，確定要離開嗎？';
    }
  });

  // ── 初始化 ──────────────────────────────────────────────────────────
  document.querySelectorAll('[data-version-display]').forEach((node) => {
    node.textContent = 'v' + CONFIG.VERSION;
  });

  try {
    const savedTheme = localStorage.getItem(THEME_KEY);
    if (savedTheme === 'light' || savedTheme === 'dark') applyTheme(savedTheme, false);
  } catch (_) {}

  log(`Dauntless Scheduler v${CONFIG.VERSION} 啟動`);
  renderTimeSlots();
  renderSundayStrip();
  refreshAllData(true);

  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  }
})();
