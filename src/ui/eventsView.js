/**
 * 重要日程与提醒子页：内置智能口语文本实时识别、.ics 导入导出、浏览器通知授权与手动增删改
 */
import { getCurrentAndNextCourse } from '../core/scheduleParser.js';
import { formatDateKey } from '../core/studyEngine.js';
import {
  DEFAULT_REMIND_BEFORE_MIN,
  EVENT_CATEGORY_PRESETS,
  REMIND_BEFORE_OPTIONS,
  buildProactiveReminders,
  computeEventDepartureMeta,
  exportEventsToIcs,
  exportSingleEventToIcs,
  parseEventsFromText,
  parseIcsText
} from '../core/eventEngine.js';
import { analyzeWeatherAdvice, buildManualWeather } from '../core/weatherService.js';
import { escapeHtml, showToast } from './toast.js';

let showEventForm = false;
let smartDraftText = '';

function triggerDownloadText(content, filename, mimeType = 'text/calendar;charset=utf-8') {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function renderSmartPreviewHtml(text) {
  const trimmed = String(text || '').trim();
  if (!trimmed) {
    return `<div class="muted" style="font-size:12px;margin-top:8px;">输入或粘贴任意通知/口语一句话后，这里会实时拆解出日期、时间、地点与必带物品。</div>`;
  }
  const parsed = parseEventsFromText(trimmed, new Date());
  if (parsed.length === 0) {
    return `<div class="muted" style="font-size:12px;margin-top:8px;">暂未识别出日程，试试包含日期/时间/事件关键词。</div>`;
  }
  return `
    <div class="smart-preview-list">
      ${parsed.map((evt) => {
        const cat = EVENT_CATEGORY_PRESETS[evt.category] || EVENT_CATEGORY_PRESETS.other;
        return `
          <div class="smart-preview-card">
            <div class="smart-preview-head">
              <strong>${cat.icon} ${escapeHtml(evt.title)}</strong>
              <span class="badge badge-leave">${escapeHtml(cat.label)}</span>
            </div>
            <div class="item-meta">
              ${escapeHtml(evt.date || '待定日期')}${evt.time ? ` ${escapeHtml(evt.time)}` : ''}${evt.location ? ` · ${escapeHtml(evt.location)}` : ''}
            </div>
            ${evt.requiredItems?.length ? `<div class="tag-row" style="margin-top:2px;">${evt.requiredItems.map((it) => `<span class="badge">带：${escapeHtml(it)}</span>`).join('')}</div>` : ''}
          </div>
        `;
      }).join('')}
    </div>
    <div class="row-actions" style="justify-content:flex-end;margin-top:10px;">
      <button class="btn btn-sm btn-primary" id="smart-import-commit-btn" type="button">一键加入日程（${parsed.length} 项）</button>
    </div>
  `;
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
      <!-- 内置智能识别重要事项文本面板 -->
      <section class="card smart-parse-box">
        <div class="card-header" style="margin-bottom:8px;">
          <div>
            <h2 class="card-title">✨ 智能识别重要事项文本</h2>
            <p class="card-sub">直接粘贴群通知或口语一句话，本地零 Key 实时提取日期、地点与必带物品</p>
          </div>
          <div class="row-actions" style="gap:6px;">
            <button class="btn btn-sm" id="smart-fill-example-btn" type="button">填入示例</button>
            <button class="btn btn-sm" id="smart-clear-btn" type="button">清空</button>
            <button class="btn btn-sm" id="smart-open-ai-btn" type="button">AI 深度识别</button>
          </div>
        </div>
        <textarea class="textarea" id="smart-event-input" rows="3" placeholder="例如：周五下午两点半教二301考高数带学生证计算器&#10;或：明早八点科教楼A302软件工程实验答辩，记得带U盘和实验报告">${escapeHtml(smartDraftText)}</textarea>
        <div id="smart-preview-container">${renderSmartPreviewHtml(smartDraftText)}</div>
      </section>

      <section class="card">
        <div class="card-header">
          <div>
            <h2 class="card-title">重要日程与提醒</h2>
            <p class="card-sub">支持 .ics 导入导出与必带物品联动</p>
          </div>
          <div class="row-actions" style="gap:6px;">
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

        <div class="row-actions" style="justify-content:space-between;margin-bottom:8px;gap:6px;">
          <button class="btn btn-sm" id="evt-toggle-form-btn" type="button">${showEventForm ? '收起表单' : '+ 手动添加日程'}</button>
          <div class="row-actions" style="gap:6px;">
            <button class="btn btn-sm" id="evt-test-departure-btn" type="button">测试出发推送</button>
            <button class="btn btn-sm" id="evt-notif-btn" type="button">
              ${notifPermission === 'granted' ? '系统通知已开（测试）' : notifPermission === 'denied' ? '系统通知已被拒绝' : '开启系统通知'}
            </button>
          </div>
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
              <select class="select" id="evt-remind-before" title="出发前推送提醒时间">
                ${REMIND_BEFORE_OPTIONS.map((min) => `<option value="${min}" ${min === DEFAULT_REMIND_BEFORE_MIN ? 'selected' : ''}>出发前 ${min} 分钟推送</option>`).join('')}
              </select>
            </div>
            <input class="input" id="evt-items" type="text" placeholder="必带物品，逗号分隔（留空自动匹配）">
            <button class="btn btn-sm btn-primary" type="submit">保存日程并立即预览重点</button>
          </form>
        ` : ''}

        ${(state.importantEvents || []).length === 0
          ? `<div class="empty-state">暂无重要日程。可在上方直接粘贴通知识别，或导入 .ics 日历。</div>`
          : `<div class="timeline">
              ${(state.importantEvents || []).map((evt) => {
                const cat = EVENT_CATEGORY_PRESETS[evt.category] || EVENT_CATEGORY_PRESETS.other;
                const urgentMatch = urgentEvents.find((u) => u.id === evt.id);
                const meta = computeEventDepartureMeta(evt, now);
                const remindMin = meta.remindBeforeMin;
                return `
                  <div class="list-item" style="align-items:flex-start;opacity:${evt.done ? '0.55' : '1'};flex-direction:column;gap:8px;">
                    <div style="display:flex;justify-content:space-between;align-items:flex-start;width:100%;gap:8px;">
                      <div style="flex:1;min-width:0;">
                        <div class="item-title" style="text-decoration:${evt.done ? 'line-through' : 'none'};">
                          ${cat.icon} ${escapeHtml(evt.title)}
                          ${urgentMatch && !evt.done ? `<span class="badge ${urgentMatch.daysLeft <= 1 ? 'badge-absent' : 'badge-leave'}">${escapeHtml(urgentMatch.urgencyLabel)}</span>` : ''}
                          ${!evt.done ? `<span class="urgent-countdown-pill" style="font-size:11px;padding:1px 7px;">${escapeHtml(meta.countdownLabel)}</span>` : ''}
                        </div>
                        <div class="item-meta">${escapeHtml(evt.date)}${evt.time ? ` ${escapeHtml(evt.time)}` : '（全天 · 08:00 推）'}${evt.location ? ` · ${escapeHtml(evt.location)}` : ''}</div>
                        ${evt.requiredItems?.length ? `<div class="tag-row" style="margin-top:4px;">${evt.requiredItems.map((it) => `<span class="badge">带：${escapeHtml(it)}</span>`).join('')}</div>` : ''}
                      </div>
                      <div class="row-actions" style="gap:4px;flex-wrap:nowrap;">
                        <button class="btn btn-sm" data-toggle-evt="${escapeHtml(evt.id)}" type="button">${evt.done ? '撤回' : '完成'}</button>
                        <button class="btn btn-sm btn-danger" data-del-evt="${escapeHtml(evt.id)}" type="button">删</button>
                      </div>
                    </div>
                    <div class="row-actions" style="justify-content:space-between;width:100%;gap:6px;">
                      <select class="select" data-remind-evt="${escapeHtml(evt.id)}" style="width:auto;min-height:30px;padding:2px 8px;font-size:12px;" aria-label="出发前提醒提前量">
                        ${REMIND_BEFORE_OPTIONS.map((min) => `<option value="${min}" ${min === remindMin ? 'selected' : ''}>提前 ${min} 分钟推</option>`).join('')}
                      </select>
                      <button class="btn btn-sm" data-ics-evt="${escapeHtml(evt.id)}" type="button">写入日历 (.ics)</button>
                    </div>
                  </div>
                `;
              }).join('')}
            </div>`}
      </section>
    </div>
  `;

  const smartInput = container.querySelector('#smart-event-input');
  const previewContainer = container.querySelector('#smart-preview-container');

  function bindCommitButton() {
    previewContainer?.querySelector('#smart-import-commit-btn')?.addEventListener('click', () => {
      const parsed = parseEventsFromText(smartDraftText, new Date());
      if (parsed.length === 0) {
        showToast('未识别出可导入的日程', 'warning');
        return;
      }
      smartDraftText = '';
      actions.updateState((draft) => {
        draft.importantEvents = [...parsed, ...(draft.importantEvents || [])];
      });
      showToast(`已智能导入 ${parsed.length} 条重要日程并同步出门物品`, 'success');
      actions.previewImportantEvents?.(parsed, 'added');
    });
  }

  function refreshSmartPreview() {
    if (!previewContainer) return;
    previewContainer.innerHTML = renderSmartPreviewHtml(smartDraftText);
    bindCommitButton();
  }

  smartInput?.addEventListener('input', () => {
    smartDraftText = smartInput.value;
    refreshSmartPreview();
  });

  bindCommitButton();

  container.querySelector('#smart-fill-example-btn')?.addEventListener('click', () => {
    smartDraftText = '周五下午两点半教二301考高数带学生证计算器\n明早八点科教楼A302软件工程实验答辩，记得带U盘和实验报告';
    if (smartInput) smartInput.value = smartDraftText;
    refreshSmartPreview();
  });

  container.querySelector('#smart-clear-btn')?.addEventListener('click', () => {
    smartDraftText = '';
    if (smartInput) smartInput.value = '';
    refreshSmartPreview();
  });

  container.querySelector('#smart-open-ai-btn')?.addEventListener('click', () => {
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
      actions.previewImportantEvents?.(imported, 'added');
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

  container.querySelector('#evt-test-departure-btn')?.addEventListener('click', () => {
    const firstOpen = (state.importantEvents || []).find((e) => !e.done) || null;
    actions.triggerDepartureTest?.(firstOpen);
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
    const remindBeforeMin = Number(container.querySelector('#evt-remind-before')?.value) || DEFAULT_REMIND_BEFORE_MIN;
    const rawItems = container.querySelector('#evt-items').value.trim();
    if (!title || !date) return;

    const customItems = rawItems
      ? rawItems.split(/[、,，\s]+/).map((s) => s.trim()).filter(Boolean)
      : (EVENT_CATEGORY_PRESETS[category]?.defaultItems || []);

    const newEvent = {
      id: `evt_man_${Date.now()}`,
      title,
      category,
      date,
      time,
      location,
      requiredItems: customItems,
      remindBeforeMin,
      notes: '',
      done: false
    };

    actions.updateState((draft) => {
      draft.importantEvents = [newEvent, ...(draft.importantEvents || [])];
    });
    showEventForm = false;
    showToast('已添加重要日程并同步至出门清单', 'success');
    actions.previewImportantEvents?.([newEvent], 'added');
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

  container.querySelectorAll('[data-remind-evt]').forEach((sel) => {
    sel.addEventListener('change', () => {
      const id = sel.dataset.remindEvt;
      const nextMin = Number(sel.value) || DEFAULT_REMIND_BEFORE_MIN;
      actions.updateState((draft) => {
        const target = (draft.importantEvents || []).find((e) => e.id === id);
        if (target) target.remindBeforeMin = nextMin;
      });
      showToast(`已设为出发前 ${nextMin} 分钟提醒`, 'success');
    });
  });

  container.querySelectorAll('[data-ics-evt]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.icsEvt;
      const target = (state.importantEvents || []).find((e) => e.id === id);
      if (!target) return;
      triggerDownloadText(exportSingleEventToIcs(target), `classpilot-${target.date || 'event'}.ics`);
      showToast('已导出单条 .ics 日历（含出发前闹钟）', 'success');
    });
  });
}
