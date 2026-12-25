/**
 * ClassPilot 主应用入口：路由切换、主题控制、URL #share=... 压缩课表自动导入
 */
import { decodeSharePayload } from './core/shareCodec.js';
import { normalizeCourse } from './core/scheduleParser.js';
import { getState, subscribe, updateState } from './state/store.js';
import { renderDashboardView } from './ui/dashboardView.js';
import { renderRollCallView } from './ui/rollCallView.js';
import { renderScheduleView } from './ui/scheduleView.js';
import { renderStudyView } from './ui/studyView.js';
import { WALLPAPER_PRESETS, openAppearanceDialog } from './ui/appearanceModal.js';
import { openAiAssistantDialog } from './ui/aiAssistantModal.js';
import { escapeHtml, showToast } from './ui/toast.js';

let activeTab = 'dashboard';
let pendingRouteParams = {};

const appMain = document.getElementById('app-main');
const brandSubtitle = document.getElementById('brand-subtitle');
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
    root.style.removeProperty('--wp-bg');
    root.style.removeProperty('--wp-overlay');
    root.style.removeProperty('--wp-card-alpha');
    root.style.removeProperty('--wp-blur');
    return;
  }

  document.body.setAttribute('data-wallpaper', 'on');
  const bgValue = wp.type === 'image'
    ? `url("${wp.dataUrl}") center / cover no-repeat`
    : WALLPAPER_PRESETS[wp.presetId].css;

  root.style.setProperty('--wp-bg', bgValue);
  root.style.setProperty('--wp-overlay', String(wp.overlayOpacity ?? 0.25));
  root.style.setProperty('--wp-card-alpha', String(wp.cardOpacity ?? 0.88));
  root.style.setProperty('--wp-blur', `${Math.round(Number(wp.blurPx ?? 12))}px`);
}

function updateNavActive() {
  document.querySelectorAll('.nav-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.tab === activeTab);
  });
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
  else if (activeTab === 'study') renderStudyView(appMain, state, actions, params);
}

async function checkShareHash() {
  const hash = location.hash || '';
  if (!hash.startsWith('#share=')) return;
  const token = hash.slice('#share='.length);
  if (!token) return;

  try {
    const payload = await decodeSharePayload(token);
    const dialog = document.getElementById('share-import-dialog');
    const body = document.getElementById('share-import-body');
    if (!dialog || !body) return;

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
  } catch (err) {
    showToast(err.message || '分享链接解析失败', 'error');
  }
}

document.querySelectorAll('.nav-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    actions.navigate(btn.dataset.tab);
  });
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
checkShareHash();
