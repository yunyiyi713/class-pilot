/**
 * 今日驾驶舱视图：课表时间感知入口、天气与带伞/添衣提醒、重要日程与主动出门清单、DDL 与复习提醒
 */
import { getCurrentAndNextCourse } from '../core/scheduleParser.js';
import { summarizeAttendance } from '../core/attendanceEngine.js';
import { createReviewItem, formatDateKey, getDueReviewItems, sortDeadlines } from '../core/studyEngine.js';
import {
  EVENT_CATEGORY_PRESETS,
  buildProactiveReminders,
  exportEventsToIcs,
  parseIcsText
} from '../core/eventEngine.js';
import {
  analyzeWeatherAdvice,
  buildManualWeather,
  fetchWeatherByCoords,
  searchCityCoords
} from '../core/weatherService.js';
import { escapeHtml, showToast } from './toast.js';

const WEEKDAY_NAMES = ['', '周一', '周二', '周三', '周四', '周五', '周六', '周日'];

let weatherLoading = false;
let showCityEditor = false;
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

function getToneBadgeClass(tone) {
  if (tone === 'urgent') return 'badge-absent';
  if (tone === 'weather') return 'badge-weather';
  if (tone === 'always') return 'badge-present';
  return 'badge-leave';
}

export function renderDashboardView(container, state, actions) {
  const now = new Date();
  const todayKey = formatDateKey(now);
  const currentWeek = Number(state.currentWeek) || 0;
  const { dayOfWeek, current, next, todayCourses } = getCurrentAndNextCourse(state.courses, now, currentWeek);
  const focusCourse = current || next || state.courses[0] || null;
  const dueReviews = getDueReviewItems(state.reviewItems, now);
  const sortedDeadlines = sortDeadlines(state.deadlines, now).filter((d) => !d.completed);
  const totalFocusMinutes = Object.values(state.focusMinutesByCourse || {}).reduce((sum, n) => sum + Number(n || 0), 0);

  // 天气建议解析
  const weatherState = state.weather || { city: '合肥', lat: 31.8206, lon: 117.2272, cached: null, manualMode: null };
  const rawWeather = weatherState.manualMode
    ? buildManualWeather(weatherState.manualMode, weatherState.city)
    : weatherState.cached;
  const weatherAdvice = rawWeather ? analyzeWeatherAdvice(rawWeather) : null;

  // 聚合重要日程与主动出门物品清单
  const { urgentEvents, packingChecklist } = buildProactiveReminders({
    events: state.importantEvents || [],
    todayCourses,
    weatherAdvice,
    packingItems: state.packingItems || [],
    nowDate: now
  });

  const checkedRecord = state.checkedPackingToday?.date === todayKey
    ? (state.checkedPackingToday.names || [])
    : [];
  const checkedSet = new Set(checkedRecord);
  const checkedCount = packingChecklist.filter((item) => checkedSet.has(item.name)).length;
  const dueTodayOrTomorrow = urgentEvents.filter((evt) => evt.daysLeft === 0 || evt.daysLeft === 1);

  // 计算最近一次出勤率
  const latestRate = state.attendanceRecords.length > 0
    ? summarizeAttendance(state.students, state.attendanceRecords[state.attendanceRecords.length - 1].statuses).attendanceRate
    : 100;

  const heroTitle = current
    ? `正在上课：${current.name}`
    : next
      ? `下一节：${next.name}`
      : '今日课程已全部结束';

  const heroMeta = current
    ? `${current.startTime}–${current.endTime} · ${current.location || '未设教室'} · ${current.teacher || '未填教师'}`
    : next
      ? `${next.startTime} 开始 · ${next.location || '未设教室'} · ${next.teacher || '未填教师'}`
      : `${WEEKDAY_NAMES[dayOfWeek]} · 可以复习或处理近期 DDL`;

  const weatherSourceText = !weatherAdvice
    ? '尚未拉取实时天气（免费免 Key，点击「刷新天气」或直接手动切换晴/雨/冷）'
    : weatherAdvice.isManual
      ? '当前来源：手动切换模式（离线可用）'
      : `当前来源：Open-Meteo 实时预报 · ${weatherAdvice.city}`;

  const notifSupported = typeof window !== 'undefined' && 'Notification' in window;
  const notifPermission = notifSupported ? Notification.permission : 'unsupported';

  container.innerHTML = `
    <div class="view-stack">
      <section class="card hero-card">
        <div class="card-header">
          <span class="badge badge-hero">${WEEKDAY_NAMES[dayOfWeek]}${currentWeek > 0 ? ` · 第${currentWeek}周` : ''} · ${escapeHtml(state.className || '班级')}</span>
          <span class="badge badge-hero">${current ? '课中快速入口' : next ? '即将开课' : '课后整理'}</span>
        </div>
        <h1 style="margin: 0 0 6px; font-size: 22px;">${escapeHtml(heroTitle)}</h1>
        <p class="card-sub" style="margin-bottom: 14px;">${escapeHtml(heroMeta)}</p>
        <div class="row-actions">
          ${focusCourse ? `<button class="btn btn-white" id="dash-go-rollcall" type="button">一键进入点名</button>` : ''}
          ${focusCourse ? `<button class="btn btn-ghost-white" id="dash-go-pomo" type="button">开启课程番茄钟</button>` : ''}
          <button class="btn btn-ghost-white" id="dash-open-ai" type="button">✨ 导入通知 / 物品</button>
          <button class="btn btn-ghost-white" id="dash-go-schedule" type="button">导入 / 分享课表</button>
        </div>
      </section>

      <!-- 今日天气与带伞/添衣主动提醒条 -->
      <section class="card weather-card">
        <div class="weather-main">
          <div class="weather-info">
            <span class="weather-icon" aria-hidden="true">${weatherAdvice ? weatherAdvice.icon : '🌤️'}</span>
            <div>
              <div class="weather-temp">
                ${weatherAdvice
                  ? `${escapeHtml(weatherAdvice.city)} ${weatherAdvice.tempNow}℃ · ${escapeHtml(weatherAdvice.summary)}`
                  : `${escapeHtml(weatherState.city)} · 待获取天气`}
              </div>
              <div class="item-meta">
                ${weatherAdvice
                  ? `${weatherAdvice.tempMin}℃ ~ ${weatherAdvice.tempMax}℃ · 降水概率 ${weatherAdvice.rainProb}% · ${escapeHtml(weatherAdvice.adviceList.join('；'))}`
                  : '联网可查实时天气，离线也能点右侧按钮手动模拟晴/雨/降温'}
              </div>
            </div>
          </div>
          <div class="tag-row">
            ${weatherAdvice?.needsUmbrella ? '<span class="badge badge-weather">☂ 记得带伞</span>' : ''}
            ${weatherAdvice?.needsWarmClothes ? '<span class="badge badge-late">🧥 建议添衣</span>' : ''}
          </div>
        </div>

        <div class="row-actions" style="justify-content:space-between;align-items:center;">
          <div class="row-actions" style="gap:6px;">
            <button class="btn btn-sm btn-primary" id="wx-refresh-btn" type="button" ${weatherLoading ? 'disabled' : ''}>${weatherLoading ? '获取中...' : '刷新天气'}</button>
            <button class="btn btn-sm" id="wx-city-toggle" type="button">切换城市</button>
            <button class="btn btn-sm" id="wx-locate-btn" type="button">定位</button>
            <span class="muted" style="font-size:12px;">离线切换：</span>
            <button class="btn btn-sm ${weatherState.manualMode === 'sunny' ? 'btn-primary' : ''}" data-wx-manual="sunny" type="button">晴</button>
            <button class="btn btn-sm ${weatherState.manualMode === 'rain' ? 'btn-primary' : ''}" data-wx-manual="rain" type="button">有雨</button>
            <button class="btn btn-sm ${weatherState.manualMode === 'cold' ? 'btn-primary' : ''}" data-wx-manual="cold" type="button">降温</button>
          </div>
          <span class="muted" style="font-size:11.5px;">${escapeHtml(weatherSourceText)}</span>
        </div>

        ${showCityEditor ? `
          <form id="wx-city-form" class="weather-city-form">
            <input class="input" id="wx-city-input" style="max-width:220px;" type="text" placeholder="输入城市名，如：合肥、南京、北京" value="${escapeHtml(weatherState.city)}">
            <button class="btn btn-sm btn-primary" type="submit">搜索并更新</button>
            <button class="btn btn-sm" id="wx-city-cancel" type="button">收起</button>
          </form>
        ` : ''}
      </section>

      <!-- 重要日程 & 今日出门物品清单 -->
      <div class="grid-2">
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
              ${notifPermission === 'granted' ? '浏览器提醒已开启' : notifPermission === 'denied' ? '浏览器提醒已被拒绝' : '开启浏览器提醒'}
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
            : `<div class="timeline" style="max-height:300px;overflow:auto;">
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

        <section class="card">
          <div class="card-header">
            <div>
              <h2 class="card-title">今日出门物品清单</h2>
              <p class="card-sub">已备齐 ${checkedCount}/${packingChecklist.length} 项 · 随天气与今明日程主动提醒</p>
            </div>
            <button class="btn btn-sm btn-primary" id="pack-import-btn" type="button">+ 导入 / 套用模板</button>
          </div>

          ${packingChecklist.length === 0
            ? `<div class="empty-state">今日暂无待带物品。点击「导入 / 套用模板」添加常备清单。</div>`
            : `<div class="timeline" style="max-height:300px;overflow:auto;">
                ${packingChecklist.map((item) => {
                  const isChecked = checkedSet.has(item.name);
                  return `
                    <div class="packing-item ${isChecked ? 'checked' : ''}">
                      <label class="packing-check-label">
                        <input type="checkbox" data-check-pack="${escapeHtml(item.name)}" ${isChecked ? 'checked' : ''} style="margin-top:3px;">
                        <div>
                          <div class="packing-name">${escapeHtml(item.name)}</div>
                          <div class="packing-reason">原因：${escapeHtml(item.reasons.join('、'))}</div>
                        </div>
                      </label>
                      <span class="badge ${getToneBadgeClass(item.tone)}">
                        ${item.tone === 'urgent' ? '日程必带' : item.tone === 'weather' ? '天气提醒' : item.tone === 'always' ? '每日必带' : '清单'}
                      </span>
                    </div>
                  `;
                }).join('')}
              </div>`}

          <form id="pack-quick-add-form" class="row-actions" style="margin-top:10px;flex-wrap:nowrap;">
            <input class="input" id="pack-quick-input" type="text" placeholder="快速加一项随身物品（如：学生证、充电宝）">
            <button class="btn btn-sm" type="submit">加入</button>
          </form>
        </section>
      </div>

      <section class="stat-grid">
        <div class="stat-box">
          <div class="stat-value">${todayCourses.length}</div>
          <div class="stat-label">今日课程</div>
        </div>
        <div class="stat-box">
          <div class="stat-value">${latestRate}%</div>
          <div class="stat-label">最近出勤率</div>
        </div>
        <div class="stat-box">
          <div class="stat-value">${dueReviews.length}</div>
          <div class="stat-label">今日待复习</div>
        </div>
        <div class="stat-box">
          <div class="stat-value">${totalFocusMinutes}<span style="font-size:13px;font-weight:600;">m</span></div>
          <div class="stat-label">累计专注</div>
        </div>
      </section>

      <div class="grid-2">
        <section class="card">
          <div class="card-header">
            <div>
              <h2 class="card-title">今日课程时间线</h2>
              <p class="card-sub">${WEEKDAY_NAMES[dayOfWeek]}共 ${todayCourses.length} 节课</p>
            </div>
            <button class="btn btn-sm" id="dash-view-all-schedule" type="button">查看周课表</button>
          </div>
          ${todayCourses.length === 0
            ? `<div class="empty-state">今天没有排课，适合推进实验报告或复习重点。</div>`
            : `<div class="timeline">
                ${todayCourses.map((course) => `
                  <div class="timeline-item" style="border-left-color: ${escapeHtml(course.color || '#2563eb')}">
                    <div>
                      <div style="font-weight:700;font-size:14px;">${escapeHtml(course.name)} ${current?.id === course.id ? '<span class="badge badge-present">进行中</span>' : ''}</div>
                      <div class="item-meta">${escapeHtml(course.startTime)}–${escapeHtml(course.endTime)} · ${escapeHtml(course.location || '待定教室')}</div>
                    </div>
                    <button class="btn btn-sm" data-rollcall-id="${escapeHtml(course.id)}" type="button">点名</button>
                  </div>
                `).join('')}
              </div>`}
        </section>

        <section class="card">
          <div class="card-header">
            <div>
              <h2 class="card-title">快速记录课堂重点</h2>
              <p class="card-sub">自动按艾宾浩斯 1/2/4/7/15 天调度复习</p>
            </div>
          </div>
          <form id="dash-quick-review-form" class="view-stack" style="gap: 10px;">
            <div class="field">
              <label for="dash-review-course">关联课程</label>
              <select class="select" id="dash-review-course">
                ${state.courses.map((c) => `<option value="${escapeHtml(c.id)}" ${focusCourse?.id === c.id ? 'selected' : ''}>${escapeHtml(c.name)}</option>`).join('')}
              </select>
            </div>
            <div class="field">
              <label for="dash-review-topic">难点 / 考点</label>
              <input class="input" id="dash-review-topic" type="text" placeholder="例如：Dijkstra 算法松弛条件与复杂度" required>
            </div>
            <button class="btn btn-primary" type="submit">加入复习队列</button>
          </form>
        </section>
      </div>

      <section class="card">
        <div class="card-header">
          <div>
            <h2 class="card-title">近期 DDL 提醒</h2>
            <p class="card-sub">共 ${sortedDeadlines.length} 项待完成作业</p>
          </div>
          <button class="btn btn-sm" id="dash-go-study" type="button">进入学习模块</button>
        </div>
        ${sortedDeadlines.length === 0
          ? `<div class="empty-state">暂无待提交 DDL。</div>`
          : `<div class="timeline">
              ${sortedDeadlines.slice(0, 4).map((item) => {
                const badgeClass = item.urgency === 'overdue' || item.urgency === 'urgent' ? 'badge-absent' : 'badge-leave';
                const tagText = item.daysLeft < 0 ? `逾期 ${Math.abs(item.daysLeft)} 天` : item.daysLeft === 0 ? '今天截止' : `剩 ${item.daysLeft} 天`;
                return `
                  <div class="list-item">
                    <div>
                      <div class="item-title">${escapeHtml(item.title)}</div>
                      <div class="item-meta">${escapeHtml(item.courseName || '综合')} · 截止 ${escapeHtml(item.dueDate)}</div>
                    </div>
                    <span class="badge ${badgeClass}">${tagText}</span>
                  </div>
                `;
              }).join('')}
            </div>`}
      </section>
    </div>
  `;

  // 顶部与导航快捷入口
  container.querySelector('#dash-go-rollcall')?.addEventListener('click', () => {
    actions.navigate('rollcall', { courseId: focusCourse?.id });
  });
  container.querySelector('#dash-go-pomo')?.addEventListener('click', () => {
    actions.navigate('study', { focusCourseId: focusCourse?.id });
  });
  container.querySelector('#dash-open-ai')?.addEventListener('click', () => {
    actions.openAiAssistant?.('notice');
  });
  container.querySelector('#dash-go-schedule')?.addEventListener('click', () => {
    actions.navigate('schedule');
  });
  container.querySelector('#dash-view-all-schedule')?.addEventListener('click', () => {
    actions.navigate('schedule');
  });
  container.querySelector('#dash-go-study')?.addEventListener('click', () => {
    actions.navigate('study');
  });

  // 天气刷新、定位、城市搜索与离线手动切换
  container.querySelector('#wx-refresh-btn')?.addEventListener('click', async () => {
    weatherLoading = true;
    renderDashboardView(container, state, actions);
    try {
      const cached = await fetchWeatherByCoords(weatherState.lat, weatherState.lon, weatherState.city);
      actions.updateState((draft) => {
        draft.weather = { ...(draft.weather || {}), cached, manualMode: null };
      });
      showToast(`已更新${weatherState.city}实时天气`, 'success');
    } catch (err) {
      showToast(`天气拉取失败（可改用晴/雨/降温手动切换）：${err.message}`, 'warning');
    } finally {
      weatherLoading = false;
      renderDashboardView(container, state, actions);
    }
  });

  container.querySelector('#wx-city-toggle')?.addEventListener('click', () => {
    showCityEditor = !showCityEditor;
    renderDashboardView(container, state, actions);
  });

  container.querySelector('#wx-city-cancel')?.addEventListener('click', () => {
    showCityEditor = false;
    renderDashboardView(container, state, actions);
  });

  container.querySelector('#wx-city-form')?.addEventListener('submit', async (event) => {
    event.preventDefault();
    const cityName = (container.querySelector('#wx-city-input')?.value || '').trim();
    if (!cityName) return;
    try {
      const matches = await searchCityCoords(cityName);
      if (matches.length === 0) {
        showToast(`未找到城市「${cityName}」，请尝试中文或拼音`, 'warning');
        return;
      }
      const top = matches[0];
      const cached = await fetchWeatherByCoords(top.lat, top.lon, top.name);
      showCityEditor = false;
      actions.updateState((draft) => {
        draft.weather = { city: top.name, lat: top.lat, lon: top.lon, cached, manualMode: null };
      });
      showToast(`已切换至${top.name}并更新天气`, 'success');
    } catch (err) {
      showToast(`城市搜索失败：${err.message}`, 'warning');
    }
  });

  container.querySelector('#wx-locate-btn')?.addEventListener('click', () => {
    if (!navigator.geolocation) {
      showToast('当前浏览器不支持定位，请手动切换城市', 'warning');
      return;
    }
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        try {
          const { latitude, longitude } = pos.coords;
          const cached = await fetchWeatherByCoords(latitude, longitude, '当前位置');
          actions.updateState((draft) => {
            draft.weather = { city: '当前位置', lat: latitude, lon: longitude, cached, manualMode: null };
          });
          showToast('已按定位更新天气', 'success');
        } catch (err) {
          showToast(`定位成功但天气拉取失败：${err.message}`, 'warning');
        }
      },
      () => {
        showToast('未获得定位权限，可手动输入城市或离线切换天气', 'info');
      },
      { timeout: 8000 }
    );
  });

  container.querySelectorAll('[data-wx-manual]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const mode = btn.dataset.wxManual;
      actions.updateState((draft) => {
        draft.weather = { ...(draft.weather || {}), manualMode: mode };
      });
      const label = mode === 'rain' ? '雨天（已自动提示带伞）' : mode === 'cold' ? '降温（已自动提示添衣）' : '晴朗';
      showToast(`已切换为手动天气：${label}`, 'info');
    });
  });

  // 重要日程导入/导出/增删改/提醒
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
    renderDashboardView(container, state, actions);
  });

  container.querySelector('#evt-notif-btn')?.addEventListener('click', async () => {
    if (!notifSupported) {
      showToast('当前浏览器不支持系统通知，页内倒计时横幅仍会正常提醒', 'info');
      return;
    }
    if (Notification.permission === 'granted') {
      if (dueTodayOrTomorrow.length > 0) {
        new Notification('ClassPilot 重要日程提醒', {
          body: dueTodayOrTomorrow.map((e) => `${e.urgencyLabel} ${e.title}`).join('；')
        });
      }
      showToast('浏览器通知已开启，已发送测试提醒', 'success');
      return;
    }
    const perm = await Notification.requestPermission();
    if (perm === 'granted') {
      showToast('已开启浏览器日程提醒', 'success');
    } else {
      showToast('未开启系统通知权限，页内横幅仍会持续提醒', 'info');
    }
    renderDashboardView(container, state, actions);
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

  // 出门物品清单勾选与快捷添加
  container.querySelector('#pack-import-btn')?.addEventListener('click', () => {
    actions.openAiAssistant?.('packing');
  });

  container.querySelectorAll('[data-check-pack]').forEach((checkbox) => {
    checkbox.addEventListener('change', () => {
      const name = checkbox.dataset.checkPack;
      actions.updateState((draft) => {
        const prev = draft.checkedPackingToday?.date === todayKey
          ? new Set(draft.checkedPackingToday.names || [])
          : new Set();
        if (checkbox.checked) prev.add(name);
        else prev.delete(name);
        draft.checkedPackingToday = { date: todayKey, names: Array.from(prev) };
      });
    });
  });

  container.querySelector('#pack-quick-add-form')?.addEventListener('submit', (event) => {
    event.preventDefault();
    const input = container.querySelector('#pack-quick-input');
    const name = input.value.trim();
    if (!name) return;
    actions.updateState((draft) => {
      const list = [...(draft.packingItems || [])];
      if (!list.some((item) => item.name === name)) {
        list.push({ id: `pack_q_${Date.now()}`, name, trigger: 'manual' });
      }
      draft.packingItems = list;
    });
    input.value = '';
    showToast(`已将「${name}」加入今日出门清单`, 'success');
  });

  // 今日课程快捷点名与快速记录课堂重点
  container.querySelectorAll('[data-rollcall-id]').forEach((btn) => {
    btn.addEventListener('click', () => {
      actions.navigate('rollcall', { courseId: btn.dataset.rollcallId });
    });
  });

  container.querySelector('#dash-quick-review-form')?.addEventListener('submit', (event) => {
    event.preventDefault();
    const courseId = container.querySelector('#dash-review-course').value;
    const topicInput = container.querySelector('#dash-review-topic');
    const topic = topicInput.value.trim();
    if (!topic) return;
    const course = state.courses.find((c) => c.id === courseId);
    const reviewItem = createReviewItem({
      courseId,
      courseName: course?.name || '通用课程',
      topic,
      source: '课堂重点'
    });
    actions.updateState((draft) => {
      draft.reviewItems.unshift(reviewItem);
    });
    topicInput.value = '';
    showToast('已加入艾宾浩斯复习队列', 'success');
  });
}
