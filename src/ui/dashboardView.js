/**
 * 工作台首页：紧凑状态条 + 临近重要日程提醒条 + 6 张核心功能卡片入口
 */
import { getCurrentAndNextCourse } from '../core/scheduleParser.js';
import { summarizeAttendance } from '../core/attendanceEngine.js';
import { formatDateKey, getDueReviewItems, sortDeadlines } from '../core/studyEngine.js';
import { buildProactiveReminders } from '../core/eventEngine.js';
import { analyzeWeatherAdvice, buildManualWeather } from '../core/weatherService.js';
import { escapeHtml } from './toast.js';

const WEEKDAY_NAMES = ['', '周一', '周二', '周三', '周四', '周五', '周六', '周日'];
const AI_CONFIG_STORAGE_KEY = 'classpilot_ai_config_v1';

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
  const currentWeek = Number(state.currentWeek) || 0;
  const { dayOfWeek, current, next, todayCourses } = getCurrentAndNextCourse(state.courses, now, currentWeek);
  const focusCourse = current || next || state.courses[0] || null;
  const dueReviews = getDueReviewItems(state.reviewItems, now);
  const openDeadlines = sortDeadlines(state.deadlines, now).filter((d) => !d.completed);
  const totalFocusMinutes = Object.values(state.focusMinutesByCourse || {}).reduce((sum, n) => sum + Number(n || 0), 0);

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
  const nextPendingEvent = urgentEvents[0] || (state.importantEvents || []).find((e) => !e.done) || null;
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
    ? `${current.startTime}–${current.endTime} · ${current.location || '未设教室'}`
    : next
      ? `${next.startTime} 开始 · ${next.location || '未设教室'}`
      : `${WEEKDAY_NAMES[dayOfWeek]} · 可以专注复习或整理明日日程`;

  const schedulePreview = todayCourses.length > 0
    ? todayCourses.slice(0, 2).map((c) => c.name).join('、') + (todayCourses.length > 2 ? ` 等 ${todayCourses.length} 节` : '')
    : '今日无排课 · 支持上午/下午切分与海报导出';

  const eventsSummary = nextPendingEvent
    ? `${nextPendingEvent.urgencyLabel ? `${nextPendingEvent.urgencyLabel}：` : ''}${nextPendingEvent.title}${nextPendingEvent.location ? ` · ${nextPendingEvent.location}` : ''}`
    : '点击添加考试、答辩或导入 .ics 日历';

  const weatherBadgeText = weatherAdvice?.needsUmbrella
    ? '☂ 带伞'
    : weatherAdvice?.needsWarmClothes
      ? '🧥 添衣'
      : `备齐 ${checkedCount}/${packingChecklist.length}`;
  const weatherBadgeClass = weatherAdvice?.needsUmbrella
    ? 'badge-weather'
    : weatherAdvice?.needsWarmClothes
      ? 'badge-late'
      : 'badge-present';
  const weatherDesc = weatherAdvice
    ? `${weatherAdvice.city} ${weatherAdvice.tempNow}℃ ${weatherAdvice.summary} · 已备齐 ${checkedCount}/${packingChecklist.length} 项`
    : `${weatherState.city} 待获取天气 · 已备齐 ${checkedCount}/${packingChecklist.length} 项`;

  const aiEnabled = hasCustomAiKey();
  const topUrgent = dueTodayOrTomorrow[0];

  container.innerHTML = `
    <div class="view-stack">
      <section class="card hero-card hub-hero">
        <div class="hub-hero-main">
          <div>
            <div class="row-actions" style="gap:6px;margin-bottom:6px;">
              <span class="badge badge-hero">${WEEKDAY_NAMES[dayOfWeek]}${currentWeek > 0 ? ` · 第${currentWeek}周` : ''} · ${escapeHtml(state.className || '班级')}</span>
              <span class="badge badge-hero">${current ? '课中' : next ? '即将开课' : '课后'}</span>
            </div>
            <h1 class="hub-hero-title">${escapeHtml(heroTitle)}</h1>
            <p class="card-sub" style="margin:0;">${escapeHtml(heroMeta)}</p>
          </div>
          <div class="row-actions" style="gap:8px;">
            ${focusCourse
              ? `<button class="btn btn-white" id="dash-primary-cta" type="button">${current || next ? '一键点名' : '查看课表'}</button>`
              : `<button class="btn btn-white" id="dash-primary-cta" type="button">查看课表</button>`}
          </div>
        </div>
      </section>

      ${topUrgent ? `
        <section class="hub-urgent-strip" role="alert">
          <div class="hub-urgent-text">
            <strong>⚠️ ${dueTodayOrTomorrow.length} 项临近日程：</strong>
            <span>${escapeHtml(topUrgent.urgencyLabel)} ${escapeHtml(topUrgent.time || '')} ${escapeHtml(topUrgent.title)}${topUrgent.requiredItems?.length ? `（带齐：${escapeHtml(topUrgent.requiredItems.slice(0, 3).join('、'))}）` : ''}</span>
          </div>
          <div class="row-actions" style="gap:6px;flex-wrap:nowrap;">
            <button class="btn btn-sm" id="hub-open-urgent-modal" type="button">查看提醒</button>
            <button class="btn btn-sm btn-primary" id="hub-go-events" type="button">进入日程</button>
          </div>
        </section>
      ` : ''}

      <section class="hub-grid" aria-label="功能入口">
        <button type="button" class="hub-card" data-hub-action="rollcall">
          <div class="hub-card-top">
            <span class="hub-card-icon hub-icon-blue" aria-hidden="true">✓</span>
            <span class="badge ${current ? 'badge-present' : 'badge-leave'}">${current ? '进行中' : `出勤 ${latestRate}%`}</span>
          </div>
          <div>
            <div class="hub-card-title">课堂点名</div>
            <div class="hub-card-desc">${escapeHtml(focusCourse ? `${focusCourse.name} · 共 ${state.students.length} 人` : `共 ${state.students.length} 名学生 · 导出表格`)}</div>
          </div>
          <div class="hub-card-foot">
            <span>进入点名与随机提问</span>
            <span aria-hidden="true">→</span>
          </div>
        </button>

        <button type="button" class="hub-card" data-hub-action="schedule">
          <div class="hub-card-top">
            <span class="hub-card-icon hub-icon-cyan" aria-hidden="true">▦</span>
            <span class="badge badge-present">今日 ${todayCourses.length} 节</span>
          </div>
          <div>
            <div class="hub-card-title">班级课表</div>
            <div class="hub-card-desc">${escapeHtml(schedulePreview)}</div>
          </div>
          <div class="hub-card-foot">
            <span>上午/下午切分 · 海报导出</span>
            <span aria-hidden="true">→</span>
          </div>
        </button>

        <button type="button" class="hub-card" data-hub-action="events">
          <div class="hub-card-top">
            <span class="hub-card-icon hub-icon-rose" aria-hidden="true">⏰</span>
            <span class="badge ${dueTodayOrTomorrow.length > 0 ? 'badge-absent' : 'badge-leave'}">${dueTodayOrTomorrow.length > 0 ? `${dueTodayOrTomorrow.length} 项临近` : `共 ${(state.importantEvents || []).length} 项`}</span>
          </div>
          <div>
            <div class="hub-card-title">重要日程</div>
            <div class="hub-card-desc">${escapeHtml(eventsSummary)}</div>
          </div>
          <div class="hub-card-foot">
            <span>通知提取 · .ics 提醒联动</span>
            <span aria-hidden="true">→</span>
          </div>
        </button>

        <button type="button" class="hub-card" data-hub-action="packing">
          <div class="hub-card-top">
            <span class="hub-card-icon hub-icon-amber" aria-hidden="true">${weatherAdvice ? weatherAdvice.icon : '🌤️'}</span>
            <span class="badge ${weatherBadgeClass}">${escapeHtml(weatherBadgeText)}</span>
          </div>
          <div>
            <div class="hub-card-title">出门与天气</div>
            <div class="hub-card-desc">${escapeHtml(weatherDesc)}</div>
          </div>
          <div class="hub-card-foot">
            <span>带伞/添衣与随身清单</span>
            <span aria-hidden="true">→</span>
          </div>
        </button>

        <button type="button" class="hub-card" data-hub-action="study">
          <div class="hub-card-top">
            <span class="hub-card-icon hub-icon-violet" aria-hidden="true">◷</span>
            <span class="badge ${dueReviews.length > 0 ? 'badge-late' : 'badge-present'}">待复习 ${dueReviews.length}</span>
          </div>
          <div>
            <div class="hub-card-title">学习与复习</div>
            <div class="hub-card-desc">待办 DDL ${openDeadlines.length} 项 · 累计专注 ${totalFocusMinutes} 分钟</div>
          </div>
          <div class="hub-card-foot">
            <span>番茄钟 · 艾宾浩斯 · 绩点</span>
            <span aria-hidden="true">→</span>
          </div>
        </button>

        <button type="button" class="hub-card" data-hub-action="ai">
          <div class="hub-card-top">
            <span class="hub-card-icon hub-icon-emerald" aria-hidden="true">✨</span>
            <span class="badge ${aiEnabled ? 'badge-present' : 'badge-leave'}">${aiEnabled ? 'AI 已启用' : '本地免 Key'}</span>
          </div>
          <div>
            <div class="hub-card-title">AI 快捷助手</div>
            <div class="hub-card-desc">粘贴通知提日程、导入物品、图片识课表/名单</div>
          </div>
          <div class="hub-card-foot">
            <span>打开助手面板</span>
            <span aria-hidden="true">→</span>
          </div>
        </button>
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
      } else if (target === 'rollcall') {
        actions.navigate('rollcall', { courseId: focusCourse?.id });
      } else {
        actions.navigate(target);
      }
    });
  });
}
