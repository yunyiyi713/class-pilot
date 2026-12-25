/**
 * 专注学习视图：课程 DDL 清单 + 班级通知、艾宾浩斯复习队列、课程绑定番茄钟
 */
import {
  EBBINGHAUS_INTERVALS,
  advanceReviewItem,
  createReviewItem,
  formatDateKey,
  formatDeadlineNotice,
  getDueReviewItems,
  sortDeadlines
} from '../core/studyEngine.js';
import { copyText, escapeHtml, showToast } from './toast.js';

let pomoMinutes = 25;
let pomoRemainingSec = 25 * 60;
let pomoRunning = false;
let pomoTimerId = null;
let pomoCourseId = '';

function formatMmSs(totalSeconds) {
  const m = String(Math.floor(totalSeconds / 60)).padStart(2, '0');
  const s = String(totalSeconds % 60).padStart(2, '0');
  return `${m}:${s}`;
}

export function renderStudyView(container, state, actions, routeParams = {}) {
  if (routeParams.focusCourseId) {
    pomoCourseId = routeParams.focusCourseId;
  }
  if (!pomoCourseId || !state.courses.some((c) => c.id === pomoCourseId)) {
    pomoCourseId = state.courses[0]?.id || '';
  }

  const courseMap = Object.fromEntries(state.courses.map((c) => [c.id, c]));
  const sortedDeadlines = sortDeadlines(state.deadlines);
  const dueReviews = getDueReviewItems(state.reviewItems);
  const upcomingReviews = state.reviewItems.filter((item) => !item.mastered && !dueReviews.some((d) => d.id === item.id));
  const masteredCount = state.reviewItems.filter((item) => item.mastered).length;
  const courseFocusMin = state.focusMinutesByCourse?.[pomoCourseId] || 0;

  container.innerHTML = `
    <div class="view-stack">
      <div class="grid-2">
        <section class="card">
          <div class="card-header">
            <div>
              <h2 class="card-title">课程绑定番茄钟</h2>
              <p class="card-sub">当前课程累计专注 <strong>${courseFocusMin} 分钟</strong></p>
            </div>
            <div class="row-actions">
              <button class="btn btn-sm ${pomoMinutes === 25 ? 'btn-primary' : ''}" data-pomo-min="25" type="button">25m</button>
              <button class="btn btn-sm ${pomoMinutes === 45 ? 'btn-primary' : ''}" data-pomo-min="45" type="button">45m</button>
            </div>
          </div>

          <div class="field" style="margin-bottom: 12px;">
            <label for="pomo-course-select">专注课程</label>
            <select class="select" id="pomo-course-select">
              ${state.courses.map((c) => `<option value="${escapeHtml(c.id)}" ${c.id === pomoCourseId ? 'selected' : ''}>${escapeHtml(c.name)}</option>`).join('')}
            </select>
          </div>

          <div class="pomodoro-display">
            <div class="pomodoro-time" id="pomo-time-text">${formatMmSs(pomoRemainingSec)}</div>
            <div class="row-actions" style="justify-content:center;margin-top:12px;">
              <button class="btn btn-primary" id="pomo-toggle" type="button">${pomoRunning ? '暂停专注' : '开始专注'}</button>
              <button class="btn" id="pomo-reset" type="button">重置</button>
            </div>
          </div>
        </section>

        <section class="card">
          <div class="card-header">
            <div>
              <h2 class="card-title">艾宾浩斯复习队列</h2>
              <p class="card-sub">今日到期 <strong>${dueReviews.length}</strong> 项 · 即将复习 ${upcomingReviews.length} · 已掌握 ${masteredCount}</p>
            </div>
          </div>

          <form id="study-add-review-form" class="row-actions" style="margin-bottom: 12px;">
            <input class="input" id="study-review-topic" style="flex:1;min-width:160px;" placeholder="新增复习主题，如：B+树分裂规则" required>
            <button class="btn btn-primary" type="submit">添加</button>
          </form>

          ${dueReviews.length === 0
            ? `<div class="empty-state">今日到期复习已清空！</div>`
            : `<div class="timeline">
                ${dueReviews.map((item) => `
                  <div class="list-item" style="flex-direction:column;gap:8px;">
                    <div style="width:100%;">
                      <div class="item-title">${escapeHtml(item.topic)}</div>
                      <div class="item-meta">${escapeHtml(item.courseName)} · ${escapeHtml(item.source)} · 阶段 ${item.stage + 1}/${EBBINGHAUS_INTERVALS.length}</div>
                    </div>
                    <div class="row-actions">
                      <button class="btn btn-sm btn-primary" data-rev-pass="${escapeHtml(item.id)}" type="button">已掌握（推进）</button>
                      <button class="btn btn-sm" data-rev-reset="${escapeHtml(item.id)}" type="button">需重学（明天）</button>
                    </div>
                  </div>
                `).join('')}
              </div>`}
        </section>
      </div>

      <section class="card">
        <div class="card-header">
          <div>
            <h2 class="card-title">课程 DDL 作业清单</h2>
            <p class="card-sub">一键生成班级群作业提醒文案</p>
          </div>
          <button class="btn btn-sm" id="study-copy-ddl-notice" type="button">复制群通知</button>
        </div>

        <form id="study-add-ddl-form" class="grid-2" style="gap: 10px; margin-bottom: 14px;">
          <input class="input" id="ddl-title" placeholder="作业标题，例如：操作系统进程调度实验" required>
          <div class="row-actions">
            <select class="select" id="ddl-course" style="flex:1;min-width:120px;">
              ${state.courses.map((c) => `<option value="${escapeHtml(c.id)}">${escapeHtml(c.name)}</option>`).join('')}
            </select>
            <input class="input" id="ddl-date" type="date" style="width:150px;" value="${formatDateKey()}" required>
            <button class="btn btn-primary" type="submit">添加</button>
          </div>
        </form>

        ${sortedDeadlines.length === 0
          ? `<div class="empty-state">暂无 DDL 作业。</div>`
          : `<div class="timeline">
              ${sortedDeadlines.map((item) => {
                const badgeClass = item.completed ? 'badge-present' : item.urgency === 'overdue' || item.urgency === 'urgent' ? 'badge-absent' : 'badge-leave';
                const tagText = item.completed ? '已完成' : item.daysLeft < 0 ? `逾期 ${Math.abs(item.daysLeft)} 天` : item.daysLeft === 0 ? '今天截止' : `剩 ${item.daysLeft} 天`;
                return `
                  <div class="list-item ${item.completed ? 'completed' : ''}">
                    <label style="display:flex;align-items:flex-start;gap:10px;flex:1;cursor:pointer;">
                      <input type="checkbox" data-ddl-toggle="${escapeHtml(item.id)}" ${item.completed ? 'checked' : ''} style="margin-top:4px;width:18px;height:18px;">
                      <div>
                        <div class="item-title">${escapeHtml(item.title)}</div>
                        <div class="item-meta">${escapeHtml(item.courseName || courseMap[item.courseId]?.name || '综合')} · 截止 ${escapeHtml(item.dueDate)}</div>
                      </div>
                    </label>
                    <div class="row-actions">
                      <span class="badge ${badgeClass}">${tagText}</span>
                      <button class="btn btn-sm btn-danger" data-ddl-del="${escapeHtml(item.id)}" type="button">删</button>
                    </div>
                  </div>
                `;
              }).join('')}
            </div>`}
      </section>
    </div>
  `;

  container.querySelector('#pomo-course-select')?.addEventListener('change', (e) => {
    pomoCourseId = e.target.value;
    renderStudyView(container, state, actions);
  });

  container.querySelectorAll('[data-pomo-min]').forEach((btn) => {
    btn.addEventListener('click', () => {
      pomoMinutes = Number(btn.dataset.pomoMin);
      pomoRunning = false;
      clearInterval(pomoTimerId);
      pomoRemainingSec = pomoMinutes * 60;
      renderStudyView(container, state, actions);
    });
  });

  container.querySelector('#pomo-toggle')?.addEventListener('click', () => {
    if (pomoRunning) {
      pomoRunning = false;
      clearInterval(pomoTimerId);
      renderStudyView(container, state, actions);
      return;
    }
    pomoRunning = true;
    pomoTimerId = setInterval(() => {
      pomoRemainingSec -= 1;
      const el = document.getElementById('pomo-time-text');
      if (el) el.textContent = formatMmSs(Math.max(0, pomoRemainingSec));
      if (pomoRemainingSec <= 0) {
        clearInterval(pomoTimerId);
        pomoRunning = false;
        pomoRemainingSec = pomoMinutes * 60;
        actions.updateState((draft) => {
          if (!draft.focusMinutesByCourse) draft.focusMinutesByCourse = {};
          draft.focusMinutesByCourse[pomoCourseId] = (draft.focusMinutesByCourse[pomoCourseId] || 0) + pomoMinutes;
        });
        showToast(`专注完成！已为当前课程累计 ${pomoMinutes} 分钟`, 'success');
      }
    }, 1000);
    renderStudyView(container, state, actions);
  });

  container.querySelector('#pomo-reset')?.addEventListener('click', () => {
    pomoRunning = false;
    clearInterval(pomoTimerId);
    pomoRemainingSec = pomoMinutes * 60;
    renderStudyView(container, state, actions);
  });

  container.querySelector('#study-add-review-form')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const input = container.querySelector('#study-review-topic');
    const topic = input.value.trim();
    if (!topic) return;
    const course = courseMap[pomoCourseId];
    actions.updateState((draft) => {
      draft.reviewItems.unshift(createReviewItem({
        courseId: pomoCourseId,
        courseName: course?.name || '通用课程',
        topic,
        source: '主动添加'
      }));
    });
    showToast('已加入艾宾浩斯复习队列', 'success');
  });

  container.querySelectorAll('[data-rev-pass]').forEach((btn) => {
    btn.addEventListener('click', () => {
      actions.updateState((draft) => {
        draft.reviewItems = draft.reviewItems.map((item) => (
          item.id === btn.dataset.revPass ? advanceReviewItem(item, true) : item
        ));
      });
      showToast('已推进到下一复习周期', 'success');
    });
  });

  container.querySelectorAll('[data-rev-reset]').forEach((btn) => {
    btn.addEventListener('click', () => {
      actions.updateState((draft) => {
        draft.reviewItems = draft.reviewItems.map((item) => (
          item.id === btn.dataset.revReset ? advanceReviewItem(item, false) : item
        ));
      });
      showToast('已安排明天重新复习', 'info');
    });
  });

  container.querySelector('#study-add-ddl-form')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const title = container.querySelector('#ddl-title').value.trim();
    const courseId = container.querySelector('#ddl-course').value;
    const dueDate = container.querySelector('#ddl-date').value;
    if (!title || !dueDate) return;
    actions.updateState((draft) => {
      draft.deadlines.push({
        id: `ddl_${Date.now()}`,
        courseId,
        courseName: courseMap[courseId]?.name || '综合',
        title,
        dueDate,
        completed: false
      });
    });
    showToast('已添加 DDL 作业', 'success');
  });

  container.querySelectorAll('[data-ddl-toggle]').forEach((checkbox) => {
    checkbox.addEventListener('change', () => {
      const id = checkbox.dataset.ddlToggle;
      actions.updateState((draft) => {
        draft.deadlines = draft.deadlines.map((d) => (
          d.id === id ? { ...d, completed: checkbox.checked } : d
        ));
      });
    });
  });

  container.querySelectorAll('[data-ddl-del]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.ddlDel;
      actions.updateState((draft) => {
        draft.deadlines = draft.deadlines.filter((d) => d.id !== id);
      });
      showToast('已删除该条 DDL', 'info');
    });
  });

  container.querySelector('#study-copy-ddl-notice')?.addEventListener('click', () => {
    const notice = formatDeadlineNotice(state.deadlines, courseMap);
    copyText(notice, '班级群作业提醒文案已复制');
  });
}
