/**
 * 工具台首页：暖象牙极简标题 + 当前周次状态条 + 柔和光晕工具卡片网格
 */
import { computeAcademicWeek, getCurrentAndNextCourse } from '../core/scheduleParser.js';
import { summarizeAttendance } from '../core/attendanceEngine.js';
import { formatDateKey, getDueReviewItems, sortDeadlines } from '../core/studyEngine.js';
import { buildProactiveReminders } from '../core/eventEngine.js';
import { analyzeWeatherAdvice, buildManualWeather } from '../core/weatherService.js';
import { escapeHtml } from './toast.js';

const AI_CONFIG_STORAGE_KEY = 'class-pilot-vision-config';

function hasCustomAiKey() {
  try {
    const raw = localStorage.getItem(AI_CONFIG_STORAGE_KEY);
    if (!raw) return false;
    const parsed = JSON.parse(raw);
    return Boolean((parsed?.apiKey || '').trim());
  } catch {
    return false;
  }
}

export function renderDashboardView(container, state, actions) {
  const now = new Date();
  const todayKey = formatDateKey(now);
  const academic = computeAcademicWeek(state.semesterStartDate, now);
  const effectiveWeek = Number(state.currentWeek) > 0 ? Number(state.currentWeek) : academic.clampedWeek;
  const { current, next, todayCourses } = getCurrentAndNextCourse(state.courses, now, effectiveWeek);
  const focusCourse = current || next || state.courses[0] || null;
  const dueReviews = getDueReviewItems(state.reviewItems, now);
  const openDeadlines = sortDeadlines(state.deadlines, now).filter((d) => !d.completed);

  const weatherState = state.weather || { city: '合肥', lat: 31.8206, lon: 117.2272, cached: null, manualMode: null };
  const rawWeather = weatherState.manualMode
    ? buildManualWeather(weatherState.manualMode, weatherState.city)
    : weatherState.cached;
  const weatherAdvice = rawWeather ? analyzeWeatherAdvice(rawWeather) : null;

  const { urgentEvents, packingChecklist } = buildProactiveReminders({
    events: state.importantEvents || [],
    todayCourses,
    weatherAdvice,
    packingItems: state.packingItems || [],
    nowDate: now
  });

  const dueTodayOrTomorrow = urgentEvents.filter((evt) => evt.daysLeft === 0 || evt.daysLeft === 1);
  const checkedRecord = state.checkedPackingToday?.date === todayKey
    ? (state.checkedPackingToday.names || [])
    : [];
  const checkedSet = new Set(checkedRecord);
  const checkedCount = packingChecklist.filter((item) => checkedSet.has(item.name)).length;

  const latestRate = state.attendanceRecords.length > 0
    ? summarizeAttendance(state.students, state.attendanceRecords[state.attendanceRecords.length - 1].statuses).attendanceRate
    : 100;

  const heroTitle = current
    ? `正在上课：${current.name}`
    : next
      ? `下一节：${next.name}`
      : '今日课程已全部结束';
  const heroMeta = current
    ? `第${academic.clampedWeek}周（${academic.parityLabel}） · ${current.startTime}–${current.endTime} · ${current.location || '待定教室'}`
    : next
      ? `第${academic.clampedWeek}周（${academic.parityLabel}） · ${next.startTime} 开始 · ${next.location || '待定教室'}`
      : `第${academic.clampedWeek}周（${academic.parityLabel}） · 今日共 ${todayCourses.length} 节课程`;

  const topUrgent = dueTodayOrTomorrow[0];
  const aiEnabled = hasCustomAiKey();

  const toolCards = [
    {
      action: 'rollcall',
      title: '课堂点名',
      desc: `出勤 ${latestRate}% · ${state.students.length} 人名册与导表`,
      theme: 'lavender',
      icon: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><circle cx="9" cy="8" r="3"/><path d="M3.5 19c.5-3 2.7-4.8 5.5-4.8s5 1.8 5.5 4.8"/><polyline points="15.5 12 17.5 14 21.5 9.5"/></svg>`
    },
    {
      action: 'schedule',
      title: '班级课表',
      desc: `第${academic.clampedWeek}周${academic.parityLabel} · 今日 ${todayCourses.length} 节`,
      theme: 'sky',
      icon: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="17" rx="3"/><line x1="8" y1="2.5" x2="8" y2="6"/><line x1="16" y1="2.5" x2="16" y2="6"/><line x1="3" y1="9.5" x2="21" y2="9.5"/></svg>`
    },
    {
      action: 'events',
      title: '重要日程',
      desc: dueTodayOrTomorrow.length > 0 ? `${dueTodayOrTomorrow.length} 项临近 · 考试与通知提取` : `共 ${(state.importantEvents || []).length} 项 · 智能提日程`,
      theme: 'rose',
      icon: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="13" r="8"/><path d="M12 9v4l2.5 2"/><path d="M5 3 2.5 5.5M19 3l2.5 2.5"/></svg>`
    },
    {
      action: 'packing',
      title: '出门与天气',
      desc: weatherAdvice?.needsUmbrella ? '今日有雨记得带伞' : `已备齐 ${checkedCount}/${packingChecklist.length} 项随身物品`,
      theme: 'amber',
      icon: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v2"/><path d="M12 19a3 3 0 0 0 3-3H9a3 3 0 0 0 3 3Z"/><path d="M19 14c0-3.9-3.1-7-7-7s-7 3.1-7 7Z"/></svg>`
    },
    {
      action: 'study',
      title: '学习与复习',
      desc: `待复习 ${dueReviews.length} · 待办 DDL ${openDeadlines.length} 项`,
      theme: 'mint',
      icon: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H12v18H6.5A2.5 2.5 0 0 1 4 18.5Z"/><path d="M20 5.5A2.5 2.5 0 0 0 17.5 3H12v18h5.5a2.5 2.5 0 0 0 2.5-2.5Z"/></svg>`
    },
    {
      action: 'ai',
      title: 'AI 快捷助手',
      desc: aiEnabled ? '已连接视觉模型 · 0 Key 也可识图' : '豆包/Kimi 一键识课表与提日程',
      theme: 'sage',
      icon: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3l1.9 5.3L19 10l-5.1 1.7L12 17l-1.9-5.3L5 10l5.1-1.7Z"/><path d="M19 16l.8 2.2L22 19l-2.2.8L19 22l-.8-2.2L16 19l2.2-.8Z"/></svg>`
    },
    {
      action: 'appearance',
      title: '外观与壁纸',
      desc: '导入自定义壁纸与明暗磨砂自适应',
      theme: 'gold',
      icon: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="16" rx="3"/><circle cx="9" cy="10" r="1.7"/><path d="M21 16l-5.5-5.5L6 20"/></svg>`
    }
  ];

  container.innerHTML = `
    <div class="view-stack toolkit-view">
      <div class="toolkit-heading">
        <h1 class="toolkit-title">工具</h1>
        <div class="toolkit-underline" aria-hidden="true"></div>
        <div class="toolkit-eyebrow">TOOLKIT</div>
      </div>

      <section class="toolkit-status-bar">
        <div style="min-width:0;flex:1;">
          <div class="toolkit-status-title">${escapeHtml(heroTitle)}</div>
          <div class="toolkit-status-meta">${escapeHtml(heroMeta)}</div>
        </div>
        <button class="btn btn-sm btn-primary" id="dash-primary-cta" type="button">${current || next ? '一键点名' : '打开课表'}</button>
      </section>

      ${topUrgent ? `
        <section class="hub-urgent-strip" role="alert">
          <div class="hub-urgent-text">
            <strong>提醒：</strong>
            <span>${escapeHtml(topUrgent.urgencyLabel)} ${escapeHtml(topUrgent.time || '')} ${escapeHtml(topUrgent.title)}${topUrgent.requiredItems?.length ? `（带：${escapeHtml(topUrgent.requiredItems.slice(0, 3).join('、'))}）` : ''}</span>
          </div>
          <div class="row-actions" style="gap:6px;flex-wrap:nowrap;">
            <button class="btn btn-sm" id="hub-open-urgent-modal" type="button">详情</button>
            <button class="btn btn-sm btn-primary" id="hub-go-events" type="button">日程</button>
          </div>
        </section>
      ` : ''}

      <section class="toolkit-grid" aria-label="工具入口">
        ${toolCards.map((card) => `
          <button type="button" class="toolkit-card toolkit-theme-${card.theme}" data-hub-action="${card.action}">
            <span class="toolkit-icon-box" aria-hidden="true">${card.icon}</span>
            <span class="toolkit-card-title">${escapeHtml(card.title)}</span>
            <span class="toolkit-card-desc">${escapeHtml(card.desc)}</span>
          </button>
        `).join('')}
      </section>
    </div>
  `;

  container.querySelector('#dash-primary-cta')?.addEventListener('click', () => {
    if (current || next) {
      actions.navigate('rollcall', { courseId: focusCourse?.id });
    } else {
      actions.navigate('schedule');
    }
  });

  container.querySelector('#hub-open-urgent-modal')?.addEventListener('click', () => {
    actions.openUrgentReminder?.();
  });

  container.querySelector('#hub-go-events')?.addEventListener('click', () => {
    actions.navigate('events');
  });

  container.querySelectorAll('[data-hub-action]').forEach((card) => {
    card.addEventListener('click', () => {
      const target = card.dataset.hubAction;
      if (target === 'ai') {
        actions.openAiAssistant?.('notice');
      } else if (target === 'appearance') {
        actions.openAppearance?.();
      } else if (target === 'rollcall') {
        actions.navigate('rollcall', { courseId: focusCourse?.id });
      } else {
        actions.navigate(target);
      }
    });
  });
}
