/**
 * 重要日程与提醒子页：支持通知提取、.ics 导入导出、浏览器通知授权与手动增删改
 */
import { getCurrentAndNextCourse } from '../core/scheduleParser.js';
import { formatDateKey } from '../core/studyEngine.js';
import {
  EVENT_CATEGORY_PRESETS,
  buildProactiveReminders,
  exportEventsToIcs,
  parseIcsText
} from '../core/eventEngine.js';
import { analyzeWeatherAdvice, buildManualWeather } from '../core/weatherService.js';
import { escapeHtml, showToast } from './toast.js';

let showEventForm = false;

function triggerDownloadText(content, filename, mimeType = 'text/calendar;charset=utf-8') {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function renderEventsView(container, state, actions) {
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
  const notifSupported = typeof window !== 'undefined' && 'Notification' in window;
  const notifPermission = notifSupported ? Notification.permission : 'unsupported';

  container.innerHTML = `
    <div class="view-stack">
      <section class="card">
        <div class="card-header">
          <div>
            <h2 class="card-title">重要日程与提醒</h2>
            <p class="card-sub">支持通知提取、.ics 导入导出与必带物品联动</p>
          </div>
          <div class="row-actions" style="gap:6px;">
            <button class="btn btn-sm btn-primary" id="evt-import-notice-btn" type="button">导入通知</button>
            <label class="btn btn-sm" for="evt-ics-input" style="display:inline-flex;align-items:center;">
              导入 .ics
              <input id="evt-ics-input" type="file" accept=".ics,text/calendar" style="display:none;">
            </label>
            <button class="btn btn-sm" id="evt-export-ics-btn" type="button">导出 .ics</button>
          </div>
        </div>

        ${dueTodayOrTomorrow.length > 0 ? `
          <div class="urgent-event-banner">
            <strong>⚠️ 临近重要提醒（${dueTodayOrTomorrow.length} 项）</strong>
            <div style="margin-top:4px;font-size:12.5px;">
              ${dueTodayOrTomorrow.map((evt) => `
                <div>• <strong>${escapeHtml(evt.urgencyLabel)}</strong> ${escapeHtml(evt.time || '')} ${escapeHtml(evt.title)}${evt.location ? `（${escapeHtml(evt.location)}）` : ''}${evt.requiredItems?.length ? ` — 带齐：${escapeHtml(evt.requiredItems.join('、'))}` : ''}</div>
              `).join('')}
            </div>
          </div>
        ` : ''}

        <div class="row-actions" style="justify-content:space-between;margin-bottom:8px;">
          <button class="btn btn-sm" id="evt-toggle-form-btn" type="button">${showEventForm ? '收起表单' : '+ 手动添加日程'}</button>
          <button class="btn btn-sm" id="evt-notif-btn" type="button">
            ${notifPermission === 'granted' ? '浏览器提醒已开启（点此测试）' : notifPermission === 'denied' ? '浏览器提醒已被拒绝' : '开启浏览器系统通知'}
          </button>
        </div>

        ${showEventForm ? `
          <form id="evt-add-form" class="config-panel view-stack" style="gap:8px;margin-bottom:10px;">
            <div class="grid-2" style="gap:8px;">
              <input class="input" id="evt-title" type="text" placeholder="日程标题（如：四六级考试）" required>
              <select class="select" id="evt-category">
                ${Object.entries(EVENT_CATEGORY_PRESETS).map(([k, v]) => `<option value="${k}">${v.icon} ${escapeHtml(v.label)}</option>`).join('')}
              </select>
            </div>
            <div class="grid-2" style="gap:8px;">
              <input class="input" id="evt-date" type="date" value="${escapeHtml(todayKey)}" required>
              <input class="input" id="evt-time" type="time">
            </div>
            <div class="grid-2" style="gap:8px;">
              <input class="input" id="evt-location" type="text" placeholder="地点（可选）">
              <input class="input" id="evt-items" type="text" placeholder="必带物品，逗号分隔（留空自动匹配）">
            </div>
            <button class="btn btn-sm btn-primary" type="submit">保存日程</button>
          </form>
        ` : ''}

        ${(state.importantEvents || []).length === 0
          ? `<div class="empty-state">暂无重要日程。可点「导入通知」或「导入 .ics」快速添加。</div>`
          : `<div class="timeline">
              ${(state.importantEvents || []).map((evt) => {
                const cat = EVENT_CATEGORY_PRESETS[evt.category] || EVENT_CATEGORY_PRESETS.other;
                const urgentMatch = urgentEvents.find((u) => u.id === evt.id);
                return `
                  <div class="list-item" style="align-items:flex-start;opacity:${evt.done ? '0.55' : '1'};">
                    <div style="flex:1;min-width:0;">
                      <div class="item-title" style="text-decoration:${evt.done ? 'line-through' : 'none'};">
                        ${cat.icon} ${escapeHtml(evt.title)}
                        ${urgentMatch && !evt.done ? `<span class="badge ${urgentMatch.daysLeft <= 1 ? 'badge-absent' : 'badge-leave'}">${escapeHtml(urgentMatch.urgencyLabel)}</span>` : ''}
                      </div>
                      <div class="item-meta">${escapeHtml(evt.date)}${evt.time ? ` ${escapeHtml(evt.time)}` : ''}${evt.location ? ` · ${escapeHtml(evt.location)}` : ''}</div>
                      ${evt.requiredItems?.length ? `<div class="tag-row" style="margin-top:4px;">${evt.requiredItems.map((it) => `<span class="badge">带：${escapeHtml(it)}</span>`).join('')}</div>` : ''}
                    </div>
                    <div class="row-actions" style="gap:4px;flex-wrap:nowrap;">
                      <button class="btn btn-sm" data-toggle-evt="${escapeHtml(evt.id)}" type="button">${evt.done ? '撤回' : '完成'}</button>
                      <button class="btn btn-sm btn-danger" data-del-evt="${escapeHtml(evt.id)}" type="button">删</button>
                    </div>
                  </div>
                `;
              }).join('')}
            </div>`}
      </section>
    </div>
  `;

  container.querySelector('#evt-import-notice-btn')?.addEventListener('click', () => {
    actions.openAiAssistant?.('notice');
  });

  container.querySelector('#evt-ics-input')?.addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const imported = parseIcsText(text);
      if (imported.length === 0) {
        showToast('未在 .ics 文件中解析到有效日程', 'warning');
        return;
      }
      actions.updateState((draft) => {
        draft.importantEvents = [...imported, ...(draft.importantEvents || [])];
      });
      showToast(`已导入 ${imported.length} 条 .ics 日程并匹配必带物品`, 'success');
    } catch (err) {
      showToast(`读取 .ics 失败：${err.message}`, 'error');
    }
  });

  container.querySelector('#evt-export-ics-btn')?.addEventListener('click', () => {
    const events = state.importantEvents || [];
    if (events.length === 0) {
      showToast('当前没有可导出的重要日程', 'warning');
      return;
    }
    const icsText = exportEventsToIcs(events);
    triggerDownloadText(icsText, 'classpilot-events.ics');
    showToast('已导出 .ics 日历文件（含提前提醒与必带物品）', 'success');
  });

  container.querySelector('#evt-toggle-form-btn')?.addEventListener('click', () => {
    showEventForm = !showEventForm;
    renderEventsView(container, state, actions);
  });

  container.querySelector('#evt-notif-btn')?.addEventListener('click', async () => {
    if (!notifSupported) {
      showToast('当前浏览器不支持系统通知，页内弹窗提醒仍会正常生效', 'info');
      return;
    }
    if (Notification.permission === 'granted') {
      const bodyText = dueTodayOrTomorrow.length > 0
        ? dueTodayOrTomorrow.map((e) => `${e.urgencyLabel} ${e.title}`).join('；')
        : '系统通知已开启，有今明日程时将自动提醒您。';
      new Notification('ClassPilot 重要日程提醒', { body: bodyText });
      showToast('浏览器通知已开启，已发送测试提醒', 'success');
      return;
    }
    const perm = await Notification.requestPermission();
    if (perm === 'granted') {
      showToast('已开启浏览器日程提醒', 'success');
    } else {
      showToast('未开启系统通知权限，页内弹窗仍会持续提醒', 'info');
    }
    renderEventsView(container, state, actions);
  });

  container.querySelector('#evt-add-form')?.addEventListener('submit', (event) => {
    event.preventDefault();
    const title = container.querySelector('#evt-title').value.trim();
    const category = container.querySelector('#evt-category').value;
    const date = container.querySelector('#evt-date').value;
    const time = container.querySelector('#evt-time').value;
    const location = container.querySelector('#evt-location').value.trim();
    const rawItems = container.querySelector('#evt-items').value.trim();
    if (!title || !date) return;

    const customItems = rawItems
      ? rawItems.split(/[、,，\s]+/).map((s) => s.trim()).filter(Boolean)
      : (EVENT_CATEGORY_PRESETS[category]?.defaultItems || []);

    actions.updateState((draft) => {
      draft.importantEvents = [
        {
          id: `evt_man_${Date.now()}`,
          title,
          category,
          date,
          time,
          location,
          requiredItems: customItems,
          notes: '',
          done: false
        },
        ...(draft.importantEvents || [])
      ];
    });
    showEventForm = false;
    showToast('已添加重要日程并同步至出门清单', 'success');
  });

  container.querySelectorAll('[data-toggle-evt]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.toggleEvt;
      actions.updateState((draft) => {
        const target = (draft.importantEvents || []).find((e) => e.id === id);
        if (target) target.done = !target.done;
      });
    });
  });

  container.querySelectorAll('[data-del-evt]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.delEvt;
      actions.updateState((draft) => {
        draft.importantEvents = (draft.importantEvents || []).filter((e) => e.id !== id);
      });
      showToast('已删除日程', 'info');
    });
  });
}
