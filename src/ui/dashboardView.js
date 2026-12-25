/**
 * 今日驾驶舱视图：课表时间感知入口、今日课程时间线、DDL 与复习提醒
 */
import { getCurrentAndNextCourse } from '../core/scheduleParser.js';
import { summarizeAttendance } from '../core/attendanceEngine.js';
import { createReviewItem, getDueReviewItems, sortDeadlines } from '../core/studyEngine.js';
import { escapeHtml, showToast } from './toast.js';

const WEEKDAY_NAMES = ['', '周一', '周二', '周三', '周四', '周五', '周六', '周日'];

export function renderDashboardView(container, state, actions) {
  const now = new Date();
  const currentWeek = Number(state.currentWeek) || 0;
  const { dayOfWeek, current, next, todayCourses } = getCurrentAndNextCourse(state.courses, now, currentWeek);
  const focusCourse = current || next || state.courses[0] || null;
  const dueReviews = getDueReviewItems(state.reviewItems, now);
  const sortedDeadlines = sortDeadlines(state.deadlines, now).filter((d) => !d.completed);
  const totalFocusMinutes = Object.values(state.focusMinutesByCourse || {}).reduce((sum, n) => sum + Number(n || 0), 0);

  // 计算整体历史出勤率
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
          <button class="btn btn-ghost-white" id="dash-go-schedule" type="button">导入 / 分享课表</button>
        </div>
      </section>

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

  container.querySelector('#dash-go-rollcall')?.addEventListener('click', () => {
    actions.navigate('rollcall', { courseId: focusCourse?.id });
  });
  container.querySelector('#dash-go-pomo')?.addEventListener('click', () => {
    actions.navigate('study', { focusCourseId: focusCourse?.id });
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
