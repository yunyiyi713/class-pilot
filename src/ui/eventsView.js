/**
 * 重要事项视图：双列微光卡片网格 + 底部操作抽屉（添加/智能识文本/详情/提醒设置）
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

let smartDraftText = '';
let addSheetTab = 'smart';

// 分类到工具卡片微光主题与精致 SVG 图标映射
const CATEGORY_CARD_VISUALS = {
  exam: {
    theme: 'rose',
    icon: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M9 5H7a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-2"/><rect x="9" y="3" width="6" height="4" rx="1"/><path d="m9 14 2 2 4-4"/></svg>`
  },
  defense: {
    theme: 'lavender',
    icon: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/><path d="m9 10 2 2 4-4"/></svg>`
  },
  meeting: {
    theme: 'sky',
    icon: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><circle cx="9" cy="8" r="3"/><path d="M3 19c.6-3 2.8-4.8 6-4.8s5.4 1.8 6 4.8"/><circle cx="17" cy="9" r="2.2"/><path d="M18 14.3c1.6.5 2.7 1.8 3 3.7"/></svg>`
  },
  activity: {
    theme: 'amber',
    icon: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><polygon points="12 2 15.1 8.3 22 9.3 17 14.1 18.2 21 12 17.7 5.8 21 7 14.1 2 9.3 8.9 8.3 12 2"/></svg>`
  },
  deadline: {
    theme: 'rose',
    icon: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="13" r="8"/><path d="M12 9v4l2.5 2"/><path d="M5 3 2.5 5.5M19 3l2.5 2.5"/></svg>`
  },
  other: {
    theme: 'mint',
    icon: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8Z"/><path d="M14 2v6h6"/><path d="M8 13h8M8 17h5"/></svg>`
  }
};

function getCategoryVisual(category) {
  return CATEGORY_CARD_VISUALS[category] || CATEGORY_CARD_VISUALS.other;
}

function triggerDownloadText(content, filename, mimeType = 'text/calendar;charset=utf-8') {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function getSheetDialog() {
  const dialog = document.getElementById('event-sheet-dialog');
  const body = document.getElementById('event-sheet-body');
  if (!dialog || !body) return null;
  return { dialog, body };
}

function renderSmartPreviewHtml(text) {
  const trimmed = String(text || '').trim();
  if (!trimmed) {
    return `<div class="muted" style="font-size:12px;margin-top:8px;">输入或粘贴群通知/口语一句话后，这里会实时提取日期、地点与必带物品。</div>`;
  }
  const parsed = parseEventsFromText(trimmed, new Date());
  if (parsed.length === 0) {
    return `<div class="muted" style="font-size:12px;margin-top:8px;">暂未识别出日程，试试包含日期、时间或考试/答辩等关键词。</div>`;
  }
  return `
    <div class="smart-preview-list">
      ${parsed.map((evt) => {
        const cat = EVENT_CATEGORY_PRESETS[evt.category] || EVENT_CATEGORY_PRESETS.other;
        return `
          <div class="smart-preview-card">
            <div class="smart-preview-head">
              <strong>${escapeHtml(evt.title)}</strong>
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

function openEventDetailSheet(evt, state, actions) {
  const refs = getSheetDialog();
  if (!refs || !evt) return;
  const { dialog, body } = refs;
  const now = new Date();
  const cat = EVENT_CATEGORY_PRESETS[evt.category] || EVENT_CATEGORY_PRESETS.other;
  const visual = getCategoryVisual(evt.category);
  const meta = computeEventDepartureMeta(evt, now);

  body.innerHTML = `
    <div class="sheet-head">
      <div class="sheet-title-row">
        <span class="toolkit-icon-box toolkit-theme-${visual.theme}" style="width:40px;height:40px;border-radius:12px;" aria-hidden="true">${visual.icon}</span>
        <div style="min-width:0;">
          <div class="sheet-title">${escapeHtml(evt.title)}</div>
          <div class="sheet-sub">${escapeHtml(cat.label)} · ${escapeHtml(meta.countdownLabel)}</div>
        </div>
      </div>
      <button class="sheet-close-btn" id="evt-sheet-close" type="button" aria-label="关闭">✕</button>
    </div>

    <div class="sheet-info-block">
      <div class="sheet-kv">
        <span>时间</span>
        <strong>${escapeHtml(evt.date)}${evt.time ? ` ${escapeHtml(evt.time)}` : '（全天 · 08:00 提醒）'}</strong>
      </div>
      ${evt.location ? `
        <div class="sheet-kv">
          <span>地点</span>
          <strong>${escapeHtml(evt.location)}</strong>
        </div>
      ` : ''}
      <div class="sheet-kv">
        <span>出发提醒</span>
        <select class="select" id="evt-sheet-remind" style="width:auto;min-height:34px;padding:4px 10px;font-size:13px;">
          ${REMIND_BEFORE_OPTIONS.map((min) => `<option value="${min}" ${min === meta.remindBeforeMin ? 'selected' : ''}>提前 ${min} 分钟推送</option>`).join('')}
        </select>
      </div>
    </div>

    ${evt.requiredItems?.length ? `
      <div class="sheet-section">
        <div class="sheet-section-label">必带物品</div>
        <div class="tag-row">
          ${evt.requiredItems.map((it) => `<span class="badge badge-present">${escapeHtml(it)}</span>`).join('')}
        </div>
      </div>
    ` : ''}

    <div class="sheet-action-grid">
      <button class="btn btn-sm" id="evt-sheet-ics" type="button">写入日历 (.ics)</button>
      <button class="btn btn-sm" id="evt-sheet-test-push" type="button">测试出发推送</button>
      <button class="btn btn-sm btn-primary" id="evt-sheet-toggle-done" type="button">${evt.done ? '撤回为待办' : '标记已完成'}</button>
      <button class="btn btn-sm btn-danger" id="evt-sheet-delete" type="button">删除日程</button>
    </div>
  `;

  body.querySelector('#evt-sheet-close')?.addEventListener('click', () => dialog.close());
  body.querySelector('#evt-sheet-remind')?.addEventListener('change', (e) => {
    const nextMin = Number(e.target.value) || DEFAULT_REMIND_BEFORE_MIN;
    actions.updateState((draft) => {
      const target = (draft.importantEvents || []).find((item) => item.id === evt.id);
      if (target) target.remindBeforeMin = nextMin;
    });
    showToast(`已设为出发前 ${nextMin} 分钟提醒`, 'success');
  });
  body.querySelector('#evt-sheet-ics')?.addEventListener('click', () => {
    triggerDownloadText(exportSingleEventToIcs(evt), `classpilot-${evt.date || 'event'}.ics`);
    showToast('已导出单条 .ics 日历（含出发前闹钟）', 'success');
  });
  body.querySelector('#evt-sheet-test-push')?.addEventListener('click', () => {
    dialog.close();
    actions.triggerDepartureTest?.(evt);
  });
  body.querySelector('#evt-sheet-toggle-done')?.addEventListener('click', () => {
    actions.updateState((draft) => {
      const target = (draft.importantEvents || []).find((item) => item.id === evt.id);
      if (target) target.done = !target.done;
    });
    dialog.close();
    showToast(evt.done ? '已恢复为待办事项' : '已标记为完成', 'success');
  });
  body.querySelector('#evt-sheet-delete')?.addEventListener('click', () => {
    actions.updateState((draft) => {
      draft.importantEvents = (draft.importantEvents || []).filter((item) => item.id !== evt.id);
    });
    dialog.close();
    showToast('已删除日程', 'info');
  });

  dialog.showModal();
}

function openAddEventSheet(state, actions) {
  const refs = getSheetDialog();
  if (!refs) return;
  const { dialog, body } = refs;
  const todayKey = formatDateKey(new Date());

  const renderBody = () => {
    body.innerHTML = `
      <div class="sheet-head">
        <div>
          <div class="sheet-title">添加重要事项</div>
          <div class="sheet-sub">支持口语通知实时提取、手动填写与 .ics 导入</div>
        </div>
        <button class="sheet-close-btn" id="evt-add-close" type="button" aria-label="关闭">✕</button>
      </div>

      <div class="sheet-seg-tabs" role="tablist">
        <button type="button" class="sheet-seg-btn ${addSheetTab === 'smart' ? 'active' : ''}" data-add-tab="smart">粘贴智能识别</button>
        <button type="button" class="sheet-seg-btn ${addSheetTab === 'manual' ? 'active' : ''}" data-add-tab="manual">手动填写 / .ics</button>
      </div>

      ${addSheetTab === 'smart' ? `
        <div class="view-stack" style="gap:8px;">
          <textarea class="textarea" id="smart-event-input" rows="4" placeholder="例如：周五下午两点半教二301考高数带学生证计算器&#10;或：明早八点科教楼A302软件工程实验答辩，记得带U盘和实验报告">${escapeHtml(smartDraftText)}</textarea>
          <div class="row-actions" style="justify-content:space-between;gap:6px;">
            <div class="row-actions" style="gap:6px;">
              <button class="btn btn-sm" id="smart-fill-example-btn" type="button">填入示例</button>
              <button class="btn btn-sm" id="smart-clear-btn" type="button">清空</button>
            </div>
            <button class="btn btn-sm" id="smart-open-ai-btn" type="button">AI 深度识别</button>
          </div>
          <div id="smart-preview-container">${renderSmartPreviewHtml(smartDraftText)}</div>
        </div>
      ` : `
        <form id="evt-add-form" class="view-stack" style="gap:10px;">
          <div class="grid-2" style="gap:8px;">
            <input class="input" id="evt-title" type="text" placeholder="日程标题（如：四六级考试）" required>
            <select class="select" id="evt-category">
              ${Object.entries(EVENT_CATEGORY_PRESETS).map(([k, v]) => `<option value="${k}">${escapeHtml(v.label)}</option>`).join('')}
            </select>
          </div>
          <div class="grid-2" style="gap:8px;">
            <input class="input" id="evt-date" type="date" value="${escapeHtml(todayKey)}" required>
            <input class="input" id="evt-time" type="time">
          </div>
          <div class="grid-2" style="gap:8px;">
            <input class="input" id="evt-location" type="text" placeholder="地点（可选）">
            <select class="select" id="evt-remind-before" title="出发前推送提醒时间">
              ${REMIND_BEFORE_OPTIONS.map((min) => `<option value="${min}" ${min === DEFAULT_REMIND_BEFORE_MIN ? 'selected' : ''}>提前 ${min} 分钟推</option>`).join('')}
            </select>
          </div>
          <input class="input" id="evt-items" type="text" placeholder="必带物品，逗号分隔（留空自动匹配）">
          <div class="row-actions" style="justify-content:space-between;gap:8px;">
            <label class="btn btn-sm" for="evt-ics-input" style="display:inline-flex;align-items:center;">
              导入 .ics 文件
              <input id="evt-ics-input" type="file" accept=".ics,text/calendar" style="display:none;">
            </label>
            <button class="btn btn-sm btn-primary" type="submit">保存并立即预览重点</button>
          </div>
        </form>
      `}
    `;

    body.querySelector('#evt-add-close')?.addEventListener('click', () => dialog.close());
    body.querySelectorAll('[data-add-tab]').forEach((tabBtn) => {
      tabBtn.addEventListener('click', () => {
        addSheetTab = tabBtn.dataset.addTab;
        renderBody();
      });
    });

    if (addSheetTab === 'smart') {
      const smartInput = body.querySelector('#smart-event-input');
      const previewContainer = body.querySelector('#smart-preview-container');

      const bindCommit = () => {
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
          dialog.close();
          showToast(`已智能导入 ${parsed.length} 条重要日程`, 'success');
          actions.previewImportantEvents?.(parsed, 'added');
        });
      };

      const refreshPreview = () => {
        if (!previewContainer) return;
        previewContainer.innerHTML = renderSmartPreviewHtml(smartDraftText);
        bindCommit();
      };

      smartInput?.addEventListener('input', () => {
        smartDraftText = smartInput.value;
        refreshPreview();
      });
      bindCommit();

      body.querySelector('#smart-fill-example-btn')?.addEventListener('click', () => {
        smartDraftText = '周五下午两点半教二301考高数带学生证计算器\n明早八点科教楼A302软件工程实验答辩，记得带U盘和实验报告';
        if (smartInput) smartInput.value = smartDraftText;
        refreshPreview();
      });
      body.querySelector('#smart-clear-btn')?.addEventListener('click', () => {
        smartDraftText = '';
        if (smartInput) smartInput.value = '';
        refreshPreview();
      });
      body.querySelector('#smart-open-ai-btn')?.addEventListener('click', () => {
        dialog.close();
        actions.openAiAssistant?.('notice');
      });
    } else {
      body.querySelector('#evt-ics-input')?.addEventListener('change', async (e) => {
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
          dialog.close();
          showToast(`已导入 ${imported.length} 条 .ics 日程`, 'success');
          actions.previewImportantEvents?.(imported, 'added');
        } catch (err) {
          showToast(`读取 .ics 失败：${err.message}`, 'error');
        }
      });

      body.querySelector('#evt-add-form')?.addEventListener('submit', (event) => {
        event.preventDefault();
        const title = body.querySelector('#evt-title').value.trim();
        const category = body.querySelector('#evt-category').value;
        const date = body.querySelector('#evt-date').value;
        const time = body.querySelector('#evt-time').value;
        const location = body.querySelector('#evt-location').value.trim();
        const remindBeforeMin = Number(body.querySelector('#evt-remind-before')?.value) || DEFAULT_REMIND_BEFORE_MIN;
        const rawItems = body.querySelector('#evt-items').value.trim();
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
        dialog.close();
        showToast('已添加重要日程并同步出门清单', 'success');
        actions.previewImportantEvents?.([newEvent], 'added');
      });
    }
  };

  renderBody();
  dialog.showModal();
}

function openNotifySettingsSheet(state, actions, dueTodayOrTomorrow) {
  const refs = getSheetDialog();
  if (!refs) return;
  const { dialog, body } = refs;
  const notifSupported = typeof window !== 'undefined' && 'Notification' in window;
  const notifPermission = notifSupported ? Notification.permission : 'unsupported';

  body.innerHTML = `
    <div class="sheet-head">
      <div>
        <div class="sheet-title">提醒与日历设置</div>
        <div class="sheet-sub">出发前系统通知、页内弹窗与 .ics 日历备份</div>
      </div>
      <button class="sheet-close-btn" id="evt-notify-close" type="button" aria-label="关闭">✕</button>
    </div>

    <div class="view-stack" style="gap:10px;">
      <button class="sheet-list-btn" id="evt-notif-btn" type="button">
        <span>
          <strong>${notifPermission === 'granted' ? '系统通知已开启' : notifPermission === 'denied' ? '系统通知已被拒绝' : '开启浏览器系统通知'}</strong>
          <small>${notifPermission === 'granted' ? '点击发送一条测试通知' : '授权后将在出发前弹出系统横幅'}</small>
        </span>
        <span class="sheet-chevron">›</span>
      </button>

      <button class="sheet-list-btn" id="evt-test-departure-btn" type="button">
        <span>
          <strong>测试出发前强提醒</strong>
          <small>预览速览卡与轻柔双音提示</small>
        </span>
        <span class="sheet-chevron">›</span>
      </button>

      <button class="sheet-list-btn" id="evt-export-ics-btn" type="button">
        <span>
          <strong>导出全部日程 (.ics)</strong>
          <small>写入手机系统日历，关掉网页也能响闹钟</small>
        </span>
        <span class="sheet-chevron">›</span>
      </button>
    </div>
  `;

  body.querySelector('#evt-notify-close')?.addEventListener('click', () => dialog.close());
  body.querySelector('#evt-test-departure-btn')?.addEventListener('click', () => {
    dialog.close();
    const firstOpen = (state.importantEvents || []).find((e) => !e.done) || null;
    actions.triggerDepartureTest?.(firstOpen);
  });
  body.querySelector('#evt-export-ics-btn')?.addEventListener('click', () => {
    const events = state.importantEvents || [];
    if (events.length === 0) {
      showToast('当前没有可导出的重要日程', 'warning');
      return;
    }
    triggerDownloadText(exportEventsToIcs(events), 'classpilot-events.ics');
    showToast('已导出 .ics 日历文件（含提前提醒与必带物品）', 'success');
  });
  body.querySelector('#evt-notif-btn')?.addEventListener('click', async () => {
    if (!notifSupported) {
      showToast('当前浏览器不支持系统通知，页内弹窗仍会正常生效', 'info');
      return;
    }
    if (Notification.permission === 'granted') {
      const bodyText = dueTodayOrTomorrow.length > 0
        ? dueTodayOrTomorrow.map((e) => `${e.urgencyLabel} ${e.title}`).join('；')
        : '系统通知已开启，有今明日程时将自动提醒您。';
      new Notification('ClassPilot 重要日程提醒', { body: bodyText });
      showToast('已发送测试通知', 'success');
      return;
    }
    const perm = await Notification.requestPermission();
    if (perm === 'granted') {
      showToast('已开启浏览器日程提醒', 'success');
    } else {
      showToast('未开启系统通知权限，页内弹窗仍会持续提醒', 'info');
    }
    dialog.close();
  });

  dialog.showModal();
}

export function renderEventsView(container, state, actions) {
  const now = new Date();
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
  const allEvents = Array.isArray(state.importantEvents) ? state.importantEvents : [];

  // 未完成事项按临近程度/日期排序，让重要且即将到期的卡片永远靠前
  const activeEvents = allEvents
    .filter((evt) => !evt.done)
    .slice()
    .sort((a, b) => {
      const keyA = `${a.date || '9999-99-99'} ${a.time || '23:59'}`;
      const keyB = `${b.date || '9999-99-99'} ${b.time || '23:59'}`;
      return keyA.localeCompare(keyB);
    });
  const doneEvents = allEvents.filter((evt) => evt.done);

  container.innerHTML = `
    <div class="view-stack events-page">
      <header class="page-hero-head">
        <div>
          <h1 class="toolkit-title">重要事项</h1>
          <div class="toolkit-underline" aria-hidden="true"></div>
          <div class="toolkit-eyebrow">IMPORTANT EVENTS</div>
        </div>
        <div class="page-hero-actions">
          <button class="btn btn-sm" id="evt-open-notify-sheet" type="button">提醒设置</button>
          <button class="btn btn-sm btn-primary" id="evt-open-add-sheet" type="button">+ 添加</button>
        </div>
      </header>

      ${dueTodayOrTomorrow.length > 0 ? `
        <button type="button" class="hub-urgent-strip events-urgent-pill" id="evt-open-quick-preview">
          <div class="hub-urgent-text">
            <strong>${dueTodayOrTomorrow.length} 项临近</strong>
            <span>${escapeHtml(dueTodayOrTomorrow[0].urgencyLabel)} ${escapeHtml(dueTodayOrTomorrow[0].title)} · 点击查看重点</span>
          </div>
          <span class="sheet-chevron">›</span>
        </button>
      ` : ''}

      ${activeEvents.length === 0
        ? `
          <div class="toolkit-empty-card">
            <div class="toolkit-empty-title">暂无待办重要事项</div>
            <p class="toolkit-empty-desc">点击右上角「+ 添加」，直接粘贴群通知即可自动提取时间、地点与必带物品。</p>
            <button class="btn btn-sm btn-primary" id="evt-empty-add-btn" type="button">立即添加事项</button>
          </div>
        `
        : `
          <section class="toolkit-grid event-card-grid" aria-label="重要事项卡片">
            ${activeEvents.map((evt) => {
              const visual = getCategoryVisual(evt.category);
              const meta = computeEventDepartureMeta(evt, now);
              const urgentMatch = urgentEvents.find((u) => u.id === evt.id);
              const isHot = urgentMatch && urgentMatch.daysLeft <= 1;
              const itemsText = evt.requiredItems?.length
                ? `带：${evt.requiredItems.slice(0, 3).join('、')}${evt.requiredItems.length > 3 ? '…' : ''}`
                : '';

              return `
                <button type="button" class="toolkit-card event-card toolkit-theme-${visual.theme}" data-open-evt="${escapeHtml(evt.id)}">
                  <div class="event-card-top">
                    <span class="toolkit-icon-box" aria-hidden="true">${visual.icon}</span>
                    <span class="event-card-countdown ${isHot ? 'is-urgent' : ''}">${escapeHtml(urgentMatch ? urgentMatch.urgencyLabel : meta.countdownLabel)}</span>
                  </div>
                  <span class="toolkit-card-title event-card-title">${escapeHtml(evt.title)}</span>
                  <span class="event-card-meta">${escapeHtml(evt.date)}${evt.time ? ` ${escapeHtml(evt.time)}` : ''}${evt.location ? ` · ${escapeHtml(evt.location)}` : ''}</span>
                  ${itemsText ? `<span class="event-card-items">${escapeHtml(itemsText)}</span>` : ''}
                </button>
              `;
            }).join('')}
          </section>
        `}

      ${doneEvents.length > 0 ? `
        <details class="completed-events-fold">
          <summary>已完成事项（${doneEvents.length}）</summary>
          <div class="completed-events-list">
            ${doneEvents.map((evt) => `
              <div class="completed-event-row" data-open-evt="${escapeHtml(evt.id)}" role="button" tabindex="0">
                <div style="min-width:0;flex:1;">
                  <div class="completed-event-title">${escapeHtml(evt.title)}</div>
                  <div class="item-meta">${escapeHtml(evt.date)}${evt.time ? ` ${escapeHtml(evt.time)}` : ''}</div>
                </div>
                <span class="sheet-chevron">›</span>
              </div>
            `).join('')}
          </div>
        </details>
      ` : ''}
    </div>
  `;

  container.querySelector('#evt-open-add-sheet')?.addEventListener('click', () => {
    addSheetTab = 'smart';
    openAddEventSheet(state, actions);
  });
  container.querySelector('#evt-empty-add-btn')?.addEventListener('click', () => {
    addSheetTab = 'smart';
    openAddEventSheet(state, actions);
  });
  container.querySelector('#evt-open-notify-sheet')?.addEventListener('click', () => {
    openNotifySettingsSheet(state, actions, dueTodayOrTomorrow);
  });
  container.querySelector('#evt-open-quick-preview')?.addEventListener('click', () => {
    actions.openUrgentReminder?.();
  });

  container.querySelectorAll('[data-open-evt]').forEach((el) => {
    const open = () => {
      const target = allEvents.find((item) => item.id === el.dataset.openEvt);
      if (target) openEventDetailSheet(target, state, actions);
    };
    el.addEventListener('click', open);
    el.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        open();
      }
    });
  });
}
