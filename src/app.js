/**
 * ClassPilot 主应用入口：卡片工作台路由、子页返回栏、主题/壁纸控制、临近日程自动弹窗提醒与 URL 分享导入
 */
import { decodeSharePayload } from './core/shareCodec.js';
import { getCurrentAndNextCourse, normalizeCourse } from './core/scheduleParser.js';
import { formatDateKey } from './core/studyEngine.js';
import {
  DEFAULT_REMIND_BEFORE_MIN,
  EVENT_CATEGORY_PRESETS,
  buildProactiveReminders,
  computeEventDepartureMeta,
  exportEventsToIcs,
  exportSingleEventToIcs,
  getDueDepartureReminders
} from './core/eventEngine.js';
import { analyzeWeatherAdvice, buildManualWeather } from './core/weatherService.js';
import { getState, subscribe, updateState } from './state/store.js';
import { renderDashboardView } from './ui/dashboardView.js';
import { renderRollCallView } from './ui/rollCallView.js';
import { renderScheduleView } from './ui/scheduleView.js';
import { renderEventsView } from './ui/eventsView.js';
import { renderPackingView } from './ui/packingView.js';
import { renderStudyView } from './ui/studyView.js';
import { WALLPAPER_PRESETS, openAppearanceDialog } from './ui/appearanceModal.js';
import { openAiAssistantDialog } from './ui/aiAssistantModal.js';
import { escapeHtml, showToast } from './ui/toast.js';

const SUBPAGE_TITLES = {
  rollcall: '课堂点名',
  schedule: '班级课表',
  events: '重要日程与提醒',
  packing: '出门清单与天气',
  study: '学习与复习'
};

// 悬浮胶囊导航中的 4 个顶层视图，不额外渲染返回条
const TOP_LEVEL_TABS = new Set(['dashboard', 'schedule', 'rollcall', 'study']);

let activeTab = 'dashboard';
let pendingRouteParams = {};

const appMain = document.getElementById('app-main');
const brandSubtitle = document.getElementById('brand-subtitle');
const brandHomeBtn = document.getElementById('brand-home-btn');
const themeToggleBtn = document.getElementById('theme-toggle-btn');
const appearanceBtn = document.getElementById('appearance-btn');
const aiAssistantBtn = document.getElementById('ai-assistant-btn');

const actions = {
  navigate(tab, params = {}) {
    activeTab = tab;
    pendingRouteParams = params;
    renderCurrentView();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  },
  updateState,
  openAppearance() {
    openAppearanceDialog({ state: getState(), actions });
  },
  openAiAssistant(initialTab = 'notice') {
    openAiAssistantDialog({ state: getState(), actions, initialTab });
  },
  openUrgentReminder() {
    openUrgentReminderDialog(getState(), { manual: true, mode: 'preview' });
  },
  previewImportantEvents(events, mode = 'added') {
    if (!Array.isArray(events) || events.length === 0) return;
    openUrgentReminderDialog(getState(), { manual: true, focusEvents: events, mode });
  },
  triggerDepartureTest(evt) {
    const state = getState();
    const target = evt || (state.importantEvents || []).find((e) => !e.done);
    if (!target) {
      showToast('当前没有可测试的未完成日程', 'info');
      return;
    }
    const notifSupported = typeof window !== 'undefined' && 'Notification' in window;
    if (notifSupported && Notification.permission === 'granted') {
      try {
        new Notification('ClassPilot 出发前提醒（测试）', {
          body: `${target.title}${target.location ? ` · ${target.location}` : ''}${target.requiredItems?.length ? ` · 带齐：${target.requiredItems.join('、')}` : ''}`
        });
      } catch {
        // 忽略系统通知被拦截时的异常
      }
    }
    openUrgentReminderDialog(state, { manual: true, focusEvents: [target], mode: 'departure' });
  }
};

function playGentleChime() {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    const notes = [587.33, 880]; // D5 -> A5 柔和双音提示
    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + idx * 0.16);
      gain.gain.setValueAtTime(0.0001, now + idx * 0.16);
      gain.gain.exponentialRampToValueAtTime(0.09, now + idx * 0.16 + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + idx * 0.16 + 0.42);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + idx * 0.16);
      osc.stop(now + idx * 0.16 + 0.45);
    });
    setTimeout(() => ctx.close?.(), 900);
  } catch {
    // 忽略浏览器自动播放策略限制
  }
}

function triggerIcsDownload(icsText, filename = 'classpilot-event.ics') {
  const blob = new Blob([icsText], { type: 'text/calendar;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function getDueTodayOrTomorrow(state, now = new Date()) {
  const currentWeek = Number(state.currentWeek) || 0;
  const { todayCourses } = getCurrentAndNextCourse(state.courses, now, currentWeek);
  const weatherState = state.weather || { city: '合肥', lat: 31.8206, lon: 117.2272, cached: null, manualMode: null };
  const rawWeather = weatherState.manualMode
    ? buildManualWeather(weatherState.manualMode, weatherState.city)
    : weatherState.cached;
  const weatherAdvice = rawWeather ? analyzeWeatherAdvice(rawWeather) : null;

  const { urgentEvents } = buildProactiveReminders({
    events: state.importantEvents || [],
    todayCourses,
    weatherAdvice,
    packingItems: state.packingItems || [],
    nowDate: now
  });

  return {
    todayCourses,
    weatherAdvice,
    urgentEvents,
    dueTodayOrTomorrow: urgentEvents.filter((evt) => evt.daysLeft === 0 || evt.daysLeft === 1)
  };
}

function renderUrgentFloatingBar(state) {
  const bar = document.getElementById('urgent-floating-bar');
  if (!bar) return;

  const now = new Date();
  const todayKey = formatDateKey(now);
  const { dueTodayOrTomorrow } = getDueTodayOrTomorrow(state, now);

  if (dueTodayOrTomorrow.length === 0 || state.dismissedReminderDate === todayKey) {
    bar.hidden = true;
    bar.innerHTML = '';
    return;
  }

  const nearest = dueTodayOrTomorrow[0];
  const meta = computeEventDepartureMeta(nearest, now);
  const itemCount = Array.isArray(nearest.requiredItems) ? nearest.requiredItems.length : 0;

  bar.hidden = false;
  bar.innerHTML = `
    <div class="urgent-floating-inner">
      <div class="urgent-floating-copy" id="urgent-bar-open" role="button" tabindex="0">
        <span class="urgent-countdown-pill">${escapeHtml(meta.countdownLabel)}</span>
        <strong class="urgent-floating-title">${escapeHtml(nearest.title)}</strong>
        ${dueTodayOrTomorrow.length > 1 ? `<span class="urgent-floating-more">+${dueTodayOrTomorrow.length - 1}</span>` : ''}
        ${itemCount > 0 ? `<span class="urgent-floating-sub">带 ${itemCount} 样</span>` : ''}
      </div>
      <div class="urgent-floating-actions">
        <button class="btn btn-sm btn-primary" id="urgent-bar-expand" type="button">展开重点</button>
        <button class="btn btn-sm" id="urgent-bar-ack" type="button">已确认</button>
      </div>
    </div>
  `;

  const reopen = () => openUrgentReminderDialog(getState(), { manual: true, mode: 'preview' });
  bar.querySelector('#urgent-bar-expand')?.addEventListener('click', reopen);
  bar.querySelector('#urgent-bar-open')?.addEventListener('click', reopen);
  bar.querySelector('#urgent-bar-open')?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      reopen();
    }
  });
  bar.querySelector('#urgent-bar-ack')?.addEventListener('click', () => {
    updateState((draft) => {
      draft.dismissedReminderDate = todayKey;
    });
    showToast('今日重要提醒已确认，有新事项或到点仍会提醒您', 'info');
  });
}

function applyTheme(theme) {
  document.documentElement.setAttribute('data-theme', theme === 'dark' ? 'dark' : 'light');
  if (themeToggleBtn) {
    themeToggleBtn.textContent = theme === 'dark' ? '☀️' : '🌙';
  }
}

function applyWallpaper(wallpaper) {
  const wp = wallpaper || {};
  const isEnabled = (wp.type === 'preset' && WALLPAPER_PRESETS[wp.presetId]) || (wp.type === 'image' && wp.dataUrl);
  const root = document.documentElement;

  if (!isEnabled) {
    document.body.setAttribute('data-wallpaper', 'off');
    document.body.removeAttribute('data-wallpaper-tone');
    root.style.removeProperty('--wp-bg');
    root.style.removeProperty('--wp-overlay');
    root.style.removeProperty('--wp-card-alpha');
    root.style.removeProperty('--wp-blur');
    return;
  }

  document.body.setAttribute('data-wallpaper', 'on');
  const tone = wp.type === 'preset'
    ? (WALLPAPER_PRESETS[wp.presetId]?.tone || 'dark')
    : (wp.tone === 'light' ? 'light' : 'dark');
  document.body.setAttribute('data-wallpaper-tone', tone);

  const bgValue = wp.type === 'image'
    ? `url("${wp.dataUrl}") center / cover no-repeat`
    : WALLPAPER_PRESETS[wp.presetId].css;

  root.style.setProperty('--wp-bg', bgValue);
  root.style.setProperty('--wp-overlay', String(wp.overlayOpacity ?? (tone === 'dark' ? 0.28 : 0.1)));
  root.style.setProperty('--wp-card-alpha', String(wp.cardOpacity ?? 0.9));
  root.style.setProperty('--wp-blur', `${Math.round(Number(wp.blurPx ?? 14))}px`);
}

function updateNavActive(state) {
  const navEl = document.querySelector('.bottom-nav.floating-pill-nav');
  const highlightTab = (activeTab === 'events' || activeTab === 'packing') ? 'dashboard' : activeTab;
  let activeIdx = 2;

  document.querySelectorAll('.nav-btn').forEach((btn, idx) => {
    const isActive = btn.dataset.tab === highlightTab;
    btn.classList.toggle('active', isActive);
    if (isActive) activeIdx = idx;
  });

  if (navEl) {
    navEl.style.setProperty('--nav-idx', String(activeIdx));
    navEl.setAttribute('data-nav-style', state?.navStyle || 'liquid');
  }
}

function prependSubpageBar() {
  if (TOP_LEVEL_TABS.has(activeTab)) return;
  const bar = document.createElement('div');
  bar.className = 'subpage-bar subpage-bar-minimal';
  bar.innerHTML = `
    <button class="subpage-back-link" id="subpage-back-btn" type="button">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
        <polyline points="15 18 9 12 15 6"></polyline>
      </svg>
      <span>返回工具</span>
    </button>
    <span class="subpage-title-sr">${escapeHtml(SUBPAGE_TITLES[activeTab] || '功能详情')}</span>
  `;
  bar.querySelector('#subpage-back-btn')?.addEventListener('click', () => {
    actions.navigate('dashboard');
  });
  appMain.prepend(bar);
}

function renderCurrentView() {
  const state = getState();
  applyTheme(state.theme);
  applyWallpaper(state.wallpaper);
  updateNavActive(state);

  if (brandSubtitle) {
    brandSubtitle.textContent = `${state.className || '软工26-1班'} · Local-First`;
  }

  const params = pendingRouteParams;
  pendingRouteParams = {};

  if (activeTab === 'dashboard') renderDashboardView(appMain, state, actions);
  else if (activeTab === 'rollcall') renderRollCallView(appMain, state, actions, params);
  else if (activeTab === 'schedule') renderScheduleView(appMain, state, actions);
  else if (activeTab === 'events') renderEventsView(appMain, state, actions);
  else if (activeTab === 'packing') renderPackingView(appMain, state, actions);
  else if (activeTab === 'study') renderStudyView(appMain, state, actions, params);

  prependSubpageBar();
  renderUrgentFloatingBar(state);
}

function openUrgentReminderDialog(state, { manual = false, focusEvents = null, mode = 'preview' } = {}) {
  const now = new Date();
  const todayKey = formatDateKey(now);
  const { weatherAdvice, dueTodayOrTomorrow } = getDueTodayOrTomorrow(state, now);

  const displayEvents = Array.isArray(focusEvents) && focusEvents.length > 0
    ? focusEvents.map((evt) => {
        const meta = computeEventDepartureMeta(evt, now);
        return { ...evt, meta };
      })
    : dueTodayOrTomorrow.map((evt) => ({
        ...evt,
        meta: computeEventDepartureMeta(evt, now)
      }));

  if (displayEvents.length === 0) {
    if (manual) showToast('今明两天暂无临近重要日程', 'info');
    return;
  }

  const notifSupported = typeof window !== 'undefined' && 'Notification' in window;
  // 若为自动打开预览且已授权通知，每天推送一次汇总通知
  if (!manual && mode === 'preview' && notifSupported && Notification.permission === 'granted' && state.notifiedReminderDate !== todayKey) {
    try {
      new Notification('ClassPilot 临近重要日程提醒', {
        body: displayEvents.map((e) => `${e.meta.countdownLabel} · ${e.title}`).join('；')
      });
      updateState((draft) => {
        draft.notifiedReminderDate = todayKey;
      });
    } catch {
      // 忽略系统通知被拦截时的异常
    }
  }

  if (!manual && mode === 'preview' && state.dismissedReminderDate === todayKey) return;

  if (mode === 'departure' && state.reminderSoundEnabled !== false) {
    playGentleChime();
  }

  const dialog = document.getElementById('urgent-reminder-dialog');
  const body = document.getElementById('urgent-reminder-body');
  if (!dialog || !body) return;

  const headingText = mode === 'departure'
    ? `🔔 该出发了！重要事项提醒（${displayEvents.length} 项）`
    : mode === 'added'
      ? `✅ 已录入 · 重要事项重点速览（${displayEvents.length} 项）`
      : `⚡ 重点速览 · 临近重要事项（${displayEvents.length} 项）`;

  const subText = mode === 'departure'
    ? '已到达您设定的出发提醒时间，请核对必带物品后准时出发。'
    : mode === 'added'
      ? '已自动提取时间地点、出发提前量与必带物品，可直接勾选核对或写入手机日历。'
      : '先看重点再做事：勾选确认随身物品，收起后仍会保留在顶部金条方便随时查看。';

  const notifPermission = notifSupported ? Notification.permission : 'unsupported';
  const checkedRecord = state.checkedPackingToday?.date === todayKey
    ? (state.checkedPackingToday.names || [])
    : [];
  const checkedSet = new Set(checkedRecord);
  const soundEnabled = state.reminderSoundEnabled !== false;

  const weatherTip = weatherAdvice && (weatherAdvice.needsUmbrella || weatherAdvice.needsWarmClothes)
    ? `<div class="status-banner status-banner-info" style="margin-top:10px;">
        <strong>天气联动提醒：</strong>${escapeHtml(weatherAdvice.city)} ${escapeHtml(weatherAdvice.summary)}（${weatherAdvice.tempMin}℃ ~ ${weatherAdvice.tempMax}℃）· ${escapeHtml(weatherAdvice.adviceList.join('；'))}
      </div>`
    : '';

  body.innerHTML = `
    <div class="urgent-quick-head">
      <div>
        <h3 style="margin:0;font-size:17px;">${escapeHtml(headingText)}</h3>
        <p class="card-sub" style="margin:4px 0 0;">${escapeHtml(subText)}</p>
      </div>
      <button class="btn btn-sm" id="urgent-close-x" type="button" aria-label="收起到顶部条" title="收起到顶部条">✕</button>
    </div>

    <div class="timeline" style="max-height:320px;overflow:auto;gap:10px;">
      ${displayEvents.map((evt, idx) => {
        const cat = EVENT_CATEGORY_PRESETS[evt.category] || EVENT_CATEGORY_PRESETS.other;
        const remindMin = evt.meta?.remindBeforeMin || DEFAULT_REMIND_BEFORE_MIN;
        const triggerLabel = evt.meta?.isAllDay ? '当天 08:00 推' : `提前 ${remindMin} 分钟推`;
        return `
          <div class="urgent-quick-card">
            <div class="urgent-quick-card-top">
              <span class="urgent-countdown-pill ${mode === 'departure' ? 'is-departure' : ''}">${escapeHtml(evt.meta?.countdownLabel || '临近')}</span>
              <span class="badge">${escapeHtml(triggerLabel)}</span>
            </div>
            <div class="urgent-quick-title">${cat.icon} ${escapeHtml(evt.title)}</div>
            <div class="urgent-key-row">
              <span>🕒 <strong>${escapeHtml(evt.date)}${evt.time ? ` ${escapeHtml(evt.time)}` : '（全天）'}</strong></span>
              ${evt.location ? `<span>📍 <strong>${escapeHtml(evt.location)}</strong></span>` : ''}
            </div>
            ${evt.requiredItems?.length ? `
              <div class="urgent-pack-row">
                ${evt.requiredItems.map((it) => {
                  const isChecked = checkedSet.has(it);
                  return `<button class="urgent-pack-chip ${isChecked ? 'is-checked' : ''}" type="button" data-toggle-pack="${escapeHtml(it)}" aria-pressed="${isChecked ? 'true' : 'false'}">${isChecked ? '☑' : '☐'} ${escapeHtml(it)}</button>`;
                }).join('')}
              </div>
            ` : ''}
            <div class="row-actions" style="justify-content:flex-end;margin-top:6px;">
              <button class="btn btn-sm" type="button" data-export-single-ics="${idx}">写入手机日历 (.ics)</button>
            </div>
          </div>
        `;
      }).join('')}
    </div>

    ${weatherTip}

    <div class="urgent-quick-footer-tools">
      <button class="btn btn-sm" id="urgent-toggle-sound" type="button">${soundEnabled ? '🔊 提示音：开' : '🔇 提示音：关'}</button>
      ${displayEvents.length > 1 ? `<button class="btn btn-sm" id="urgent-export-all-ics" type="button">全部写入日历 (.ics)</button>` : ''}
      ${notifSupported ? `<button class="btn btn-sm" id="urgent-enable-notif" type="button">${notifPermission === 'granted' ? '通知已开（点此测试）' : notifPermission === 'denied' ? '通知已拒绝' : '开启系统通知'}</button>` : ''}
    </div>

    <div class="row-actions" style="justify-content:flex-end;margin-top:12px;">
      <button class="btn btn-sm" id="urgent-go-packing" type="button">出门清单</button>
      <button class="btn btn-sm" id="urgent-go-events" type="button">管理日程</button>
      <button class="btn btn-sm" id="urgent-collapse-bar" type="button">收起到顶部条</button>
      <button class="btn btn-sm btn-primary" id="urgent-dismiss-today" type="button">今日已确认</button>
    </div>
  `;

  body.querySelector('#urgent-close-x')?.addEventListener('click', () => {
    dialog.close();
    if (mode === 'added' || mode === 'departure') {
      updateState((draft) => {
        draft.dismissedReminderDate = '';
      });
    }
    renderUrgentFloatingBar(getState());
  });
  body.querySelector('#urgent-collapse-bar')?.addEventListener('click', () => {
    dialog.close();
    if (mode === 'added' || mode === 'departure') {
      updateState((draft) => {
        draft.dismissedReminderDate = '';
      });
    }
    renderUrgentFloatingBar(getState());
  });
  body.querySelector('#urgent-go-packing')?.addEventListener('click', () => {
    dialog.close();
    actions.navigate('packing');
  });
  body.querySelector('#urgent-go-events')?.addEventListener('click', () => {
    dialog.close();
    actions.navigate('events');
  });
  body.querySelector('#urgent-dismiss-today')?.addEventListener('click', () => {
    dialog.close();
    updateState((draft) => {
      draft.dismissedReminderDate = todayKey;
    });
    showToast('已确认今日提醒，有新事项或到达出发时间仍会提醒', 'info');
  });
  body.querySelector('#urgent-toggle-sound')?.addEventListener('click', () => {
    const nextEnabled = !soundEnabled;
    updateState((draft) => {
      draft.reminderSoundEnabled = nextEnabled;
    });
    if (nextEnabled) playGentleChime();
    openUrgentReminderDialog(getState(), { manual: true, focusEvents, mode });
  });
  body.querySelectorAll('[data-toggle-pack]').forEach((chip) => {
    chip.addEventListener('click', () => {
      const name = chip.dataset.togglePack;
      let nowChecked = false;
      updateState((draft) => {
        const currentList = draft.checkedPackingToday?.date === todayKey
          ? [...(draft.checkedPackingToday.names || [])]
          : [];
        const existingIdx = currentList.indexOf(name);
        if (existingIdx >= 0) {
          currentList.splice(existingIdx, 1);
          nowChecked = false;
        } else {
          currentList.push(name);
          nowChecked = true;
        }
        draft.checkedPackingToday = { date: todayKey, names: currentList };
      });
      chip.classList.toggle('is-checked', nowChecked);
      chip.setAttribute('aria-pressed', nowChecked ? 'true' : 'false');
      chip.textContent = `${nowChecked ? '☑' : '☐'} ${name}`;
    });
  });
  body.querySelectorAll('[data-export-single-ics]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const evt = displayEvents[Number(btn.dataset.exportSingleIcs)];
      if (!evt) return;
      triggerIcsDownload(exportSingleEventToIcs(evt), `classpilot-${evt.date || 'event'}.ics`);
      showToast('已导出单条 .ics 日历（含出发前闹钟），打开即可导入手机日历', 'success');
    });
  });
  body.querySelector('#urgent-export-all-ics')?.addEventListener('click', () => {
    triggerIcsDownload(exportEventsToIcs(displayEvents), 'classpilot-urgent-events.ics');
    showToast(`已导出 ${displayEvents.length} 条 .ics 日历（含精准提前闹钟）`, 'success');
  });
  body.querySelector('#urgent-enable-notif')?.addEventListener('click', async () => {
    if (!notifSupported) return;
    if (Notification.permission === 'granted') {
      new Notification('ClassPilot 出发前提醒测试', {
        body: displayEvents.map((e) => `${e.meta?.countdownLabel || ''} · ${e.title}`).join('；')
      });
      showToast('已发送浏览器系统通知测试', 'success');
      return;
    }
    const perm = await Notification.requestPermission();
    if (perm === 'granted') {
      showToast('已开启浏览器系统通知，出发前将自动推送', 'success');
      openUrgentReminderDialog(getState(), { manual: true, focusEvents, mode });
    } else {
      showToast('未获得通知权限，仍将在页内强提醒弹窗与顶部金条提示', 'info');
    }
  });

  if (!dialog.open) dialog.showModal();
}

function checkDepartureReminders() {
  const state = getState();
  const now = new Date();
  const dueList = getDueDepartureReminders(state.importantEvents || [], state.pushedDepartureMap || {}, now);
  if (dueList.length === 0) return;

  const todayCutoff = Date.now() - 7 * 86400000;
  updateState((draft) => {
    const nextMap = {};
    Object.entries(draft.pushedDepartureMap || {}).forEach(([k, ts]) => {
      if (Number(ts) >= todayCutoff) nextMap[k] = ts;
    });
    dueList.forEach((item) => {
      nextMap[item.dedupeKey] = Date.now();
    });
    draft.pushedDepartureMap = nextMap;
  });

  const dueEvents = dueList.map((item) => item.event);
  const notifSupported = typeof window !== 'undefined' && 'Notification' in window;
  if (notifSupported && Notification.permission === 'granted') {
    try {
      const first = dueList[0];
      new Notification(`出发前提醒：${first.event.title}`, {
        body: `${first.meta.countdownLabel}${first.event.location ? ` · ${first.event.location}` : ''}${first.event.requiredItems?.length ? ` · 带齐：${first.event.requiredItems.join('、')}` : ''}`
      });
    } catch {
      // 忽略系统通知被拦截时的异常
    }
  }

  openUrgentReminderDialog(getState(), { manual: true, focusEvents: dueEvents, mode: 'departure' });
}

async function checkShareHash() {
  const hash = location.hash || '';
  if (!hash.startsWith('#share=')) return false;
  const token = hash.slice('#share='.length);
  if (!token) return false;

  try {
    const payload = await decodeSharePayload(token);
    const dialog = document.getElementById('share-import-dialog');
    const body = document.getElementById('share-import-body');
    if (!dialog || !body) return false;

    const courseCount = payload.courses.length;
    const ddlCount = Array.isArray(payload.deadlines) ? payload.deadlines.length : 0;

    body.innerHTML = `
      <h3 style="margin:0 0 6px;">发现共享课表</h3>
      <p class="card-sub" style="margin-bottom:12px;">
        <strong>${escapeHtml(payload.title || '班级共享课表')}</strong><br>
        包含 ${courseCount} 门课程${ddlCount > 0 ? `，${ddlCount} 条未完成 DDL` : ''}。
      </p>
      <div class="timeline" style="max-height:180px;overflow:auto;margin-bottom:14px;">
        ${payload.courses.slice(0, 6).map((c) => `
          <div class="list-item">
            <div>
              <div class="item-title">${escapeHtml(c.name)}</div>
              <div class="item-meta">周${escapeHtml(c.dayOfWeek)} ${escapeHtml(c.startTime || '')} · ${escapeHtml(c.location || '待定')}</div>
            </div>
          </div>
        `).join('')}
        ${courseCount > 6 ? `<div class="muted" style="text-align:center;">……等共 ${courseCount} 门课程</div>` : ''}
      </div>
      <div class="row-actions" style="justify-content:flex-end;">
        <button class="btn" id="share-cancel" type="button">忽略</button>
        <button class="btn" id="share-merge" type="button">合并追加</button>
        <button class="btn btn-primary" id="share-replace" type="button">替换当前课表</button>
      </div>
    `;

    const clearHash = () => history.replaceState(null, '', location.pathname + location.search);

    body.querySelector('#share-cancel').addEventListener('click', () => {
      clearHash();
      dialog.close();
    });

    body.querySelector('#share-merge').addEventListener('click', () => {
      const normalized = payload.courses.map((c, idx) => normalizeCourse({ ...c, id: `shr_${Date.now()}_${idx}` }, idx)).filter(Boolean);
      updateState((draft) => {
        draft.courses.push(...normalized);
        if (Array.isArray(payload.deadlines)) {
          draft.deadlines.push(...payload.deadlines.map((d, idx) => ({ ...d, id: `shrd_${Date.now()}_${idx}` })));
        }
      });
      clearHash();
      dialog.close();
      showToast(`已合并导入 ${normalized.length} 门课程`, 'success');
      actions.navigate('schedule');
    });

    body.querySelector('#share-replace').addEventListener('click', () => {
      const normalized = payload.courses.map((c, idx) => normalizeCourse(c, idx)).filter(Boolean);
      updateState((draft) => {
        draft.courses = normalized;
        if (Array.isArray(payload.deadlines)) {
          draft.deadlines = payload.deadlines;
        }
      });
      clearHash();
      dialog.close();
      showToast(`已替换为共享课表（${normalized.length} 门课程）`, 'success');
      actions.navigate('schedule');
    });

    dialog.showModal();
    return true;
  } catch (err) {
    showToast(err.message || '分享链接解析失败', 'error');
    return false;
  }
}

document.querySelectorAll('.nav-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    actions.navigate(btn.dataset.tab);
  });
});

brandHomeBtn?.addEventListener('click', () => {
  actions.navigate('dashboard');
});
brandHomeBtn?.addEventListener('keydown', (event) => {
  if (event.key === 'Enter' || event.key === ' ') {
    event.preventDefault();
    actions.navigate('dashboard');
  }
});

themeToggleBtn?.addEventListener('click', () => {
  updateState((draft) => {
    draft.theme = draft.theme === 'dark' ? 'light' : 'dark';
  });
});

appearanceBtn?.addEventListener('click', () => {
  actions.openAppearance();
});

aiAssistantBtn?.addEventListener('click', () => {
  actions.openAiAssistant('notice');
});

subscribe(() => {
  renderCurrentView();
});

renderCurrentView();
checkShareHash().then((hasShareDialog) => {
  if (!hasShareDialog) {
    openUrgentReminderDialog(getState(), { manual: false, mode: 'preview' });
  }
});
setTimeout(checkDepartureReminders, 1500);
setInterval(checkDepartureReminders, 30000);
