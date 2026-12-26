/**
 * ClassPilot 主应用入口：卡片工作台路由、子页返回栏、主题/壁纸控制、临近日程自动弹窗提醒与 URL 分享导入
 */
import { decodeSharePayload } from './core/shareCodec.js';
import { getCurrentAndNextCourse, normalizeCourse } from './core/scheduleParser.js';
import { formatDateKey } from './core/studyEngine.js';
import { buildProactiveReminders } from './core/eventEngine.js';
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
    openUrgentReminderDialog(getState(), { manual: true });
  }
};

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

function updateNavActive() {
  document.querySelectorAll('.nav-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.tab === activeTab);
  });
}

function prependSubpageBar() {
  if (TOP_LEVEL_TABS.has(activeTab)) return;
  const bar = document.createElement('div');
  bar.className = 'subpage-bar';
  bar.innerHTML = `
    <button class="btn btn-sm" id="subpage-back-btn" type="button">← 返回工具</button>
    <span class="subpage-title">${escapeHtml(SUBPAGE_TITLES[activeTab] || '功能详情')}</span>
    <span style="width: 84px;" aria-hidden="true"></span>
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
  updateNavActive();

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
}

function openUrgentReminderDialog(state, { manual = false } = {}) {
  const now = new Date();
  const todayKey = formatDateKey(now);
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

  const dueTodayOrTomorrow = urgentEvents.filter((evt) => evt.daysLeft === 0 || evt.daysLeft === 1);
  if (dueTodayOrTomorrow.length === 0) {
    if (manual) showToast('今明两天暂无临近重要日程', 'info');
    return;
  }

  // 若用户已授权浏览器系统通知，每天自动推送一次
  const notifSupported = typeof window !== 'undefined' && 'Notification' in window;
  if (!manual && notifSupported && Notification.permission === 'granted' && state.notifiedReminderDate !== todayKey) {
    try {
      new Notification('ClassPilot 临近重要日程提醒', {
        body: dueTodayOrTomorrow.map((e) => `${e.urgencyLabel} ${e.title}`).join('；')
      });
      updateState((draft) => {
        draft.notifiedReminderDate = todayKey;
      });
    } catch {
      // 忽略系统通知被拦截时的异常
    }
  }

  if (!manual && state.dismissedReminderDate === todayKey) return;

  const dialog = document.getElementById('urgent-reminder-dialog');
  const body = document.getElementById('urgent-reminder-body');
  if (!dialog || !body) return;

  const notifPermission = notifSupported ? Notification.permission : 'unsupported';
  const weatherTip = weatherAdvice && (weatherAdvice.needsUmbrella || weatherAdvice.needsWarmClothes)
    ? `<div class="status-banner status-banner-info" style="margin-top:10px;">
        <strong>天气联动提醒：</strong>${escapeHtml(weatherAdvice.city)} ${escapeHtml(weatherAdvice.summary)}（${weatherAdvice.tempMin}℃ ~ ${weatherAdvice.tempMax}℃）· ${escapeHtml(weatherAdvice.adviceList.join('；'))}
      </div>`
    : '';

  body.innerHTML = `
    <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:8px;">
      <h3 style="margin:0;">⚠️ 临近重要日程提醒（${dueTodayOrTomorrow.length} 项）</h3>
      <button class="btn btn-sm" id="urgent-close-x" type="button" aria-label="关闭">✕</button>
    </div>
    <p class="card-sub" style="margin-bottom:10px;">今天与明天有需要提前准备的重要安排，请确认带齐物品。</p>
    <div class="timeline" style="max-height:260px;overflow:auto;">
      ${dueTodayOrTomorrow.map((evt) => `
        <div class="list-item" style="align-items:flex-start;">
          <div style="flex:1;min-width:0;">
            <div class="item-title">
              <span class="badge badge-absent">${escapeHtml(evt.urgencyLabel)}</span>
              ${escapeHtml(evt.title)}
            </div>
            <div class="item-meta">${escapeHtml(evt.date)}${evt.time ? ` ${escapeHtml(evt.time)}` : ''}${evt.location ? ` · ${escapeHtml(evt.location)}` : ''}</div>
            ${evt.requiredItems?.length ? `<div class="tag-row" style="margin-top:5px;">${evt.requiredItems.map((it) => `<span class="badge">带：${escapeHtml(it)}</span>`).join('')}</div>` : ''}
          </div>
        </div>
      `).join('')}
    </div>
    ${weatherTip}
    ${notifSupported && notifPermission !== 'granted' ? `
      <div class="row-actions" style="justify-content:space-between;align-items:center;margin-top:10px;">
        <span class="muted" style="font-size:12px;">授权后可接收浏览器系统通知提醒</span>
        <button class="btn btn-sm" id="urgent-enable-notif" type="button">${notifPermission === 'denied' ? '通知已被拒绝' : '开启系统通知'}</button>
      </div>
    ` : ''}
    <div class="row-actions" style="justify-content:flex-end;margin-top:14px;">
      <button class="btn btn-sm" id="urgent-go-packing" type="button">查看出门清单</button>
      <button class="btn btn-sm" id="urgent-go-events" type="button">管理日程</button>
      <button class="btn btn-sm btn-primary" id="urgent-dismiss-today" type="button">今日不再提醒</button>
    </div>
  `;

  body.querySelector('#urgent-close-x')?.addEventListener('click', () => dialog.close());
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
    showToast('已确认提醒，今日不再自动弹出', 'info');
  });
  body.querySelector('#urgent-enable-notif')?.addEventListener('click', async () => {
    if (!notifSupported) return;
    const perm = await Notification.requestPermission();
    if (perm === 'granted') {
      showToast('已开启浏览器日程系统通知', 'success');
      updateState((draft) => {
        draft.notifiedReminderDate = todayKey;
      });
      dialog.close();
    } else {
      showToast('未获得通知权限，仍将在页内弹窗提醒您', 'info');
    }
  });

  if (!dialog.open) dialog.showModal();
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
    openUrgentReminderDialog(getState(), { manual: false });
  }
});
