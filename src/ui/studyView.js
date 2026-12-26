/**
 * 专注学习视图：课程绑定番茄钟、闪卡主动回忆（艾宾浩斯打通）、GPA 绩点与期末保分反推、DDL 作业清单
 */
import {
  EBBINGHAUS_INTERVALS,
  advanceReviewItem,
  calculateRequiredFinalScore,
  calculateWeightedGpa,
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
let revealedCardIds = new Set();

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

  const gpaScale = state.gpaScale === '5.0' ? '5.0' : '4.0';
  const gradeItems = Array.isArray(state.gradeItems) ? state.gradeItems : [];
  const gpaSummary = calculateWeightedGpa(gradeItems, gpaScale);

  container.innerHTML = `
    <div class="view-stack study-page">
      <header class="page-hero-head">
        <div>
          <h1 class="toolkit-title">学习与专注</h1>
          <div class="toolkit-underline" aria-hidden="true"></div>
          <div class="toolkit-eyebrow">STUDY HUB</div>
        </div>
      </header>
      <div class="grid-2">
        <section class="card study-pomo-card">
          <div class="card-header">
            <div class="card-title-with-icon">
              <span class="toolkit-icon-box toolkit-theme-amber card-icon-box" aria-hidden="true">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="13" r="8"/><path d="M12 9v4l2.5 2"/><path d="M9 2h6M12 2v3"/></svg>
              </span>
              <div style="min-width:0;">
                <h2 class="card-title">课程绑定番茄钟</h2>
                <p class="card-sub">当前课程累计专注 <strong>${courseFocusMin} 分钟</strong></p>
              </div>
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

        <section class="card study-flash-card">
          <div class="card-header">
            <div class="card-title-with-icon">
              <span class="toolkit-icon-box toolkit-theme-lavender card-icon-box" aria-hidden="true">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="5" width="14" height="14" rx="2.5"/><path d="M7 5V4a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2h-1"/><path d="M7 11h6M7 15h4"/></svg>
              </span>
              <div style="min-width:0;">
                <h2 class="card-title">闪卡主动回忆 · 艾宾浩斯</h2>
                <p class="card-sub">今日到期 <strong>${dueReviews.length}</strong> · 即将 ${upcomingReviews.length} · 已掌握 ${masteredCount}</p>
              </div>
            </div>
          </div>

          <form id="study-add-review-form" class="view-stack" style="gap: 8px; margin-bottom: 12px;">
            <input class="input" id="study-review-topic" placeholder="正面问题 / 考点，如：B+树与B树的区别" required>
            <div class="row-actions">
              <input class="input" id="study-review-answer" style="flex:1;min-width:160px;" placeholder="背面答案 / 解析（可选，用于翻卡自测）">
              <button class="btn btn-primary" type="submit">添加</button>
            </div>
          </form>

          ${dueReviews.length === 0
            ? `<div class="empty-state">今日到期闪卡已全部自测完成！</div>`
            : `<div class="timeline">
                ${dueReviews.map((item) => {
                  const isRevealed = revealedCardIds.has(item.id);
                  const hasAnswer = Boolean(item.answer && item.answer.trim());
                  return `
                    <div class="flashcard">
                      <div>
                        <div class="item-title">${escapeHtml(item.topic)}</div>
                        <div class="item-meta">${escapeHtml(item.courseName)} · ${escapeHtml(item.source)} · 阶段 ${item.stage + 1}/${EBBINGHAUS_INTERVALS.length}</div>
                      </div>
                      ${isRevealed
                        ? `<div class="flashcard-answer">${hasAnswer ? escapeHtml(item.answer) : '（未填写背面解析，可凭回忆自评掌握情况）'}</div>`
                        : ''}
                      <div class="row-actions">
                        ${!isRevealed
                          ? `<button class="btn btn-sm" data-card-reveal="${escapeHtml(item.id)}" type="button">${hasAnswer ? '翻看答案' : '展开自评'}</button>`
                          : `
                            <button class="btn btn-sm btn-primary" data-rev-pass="${escapeHtml(item.id)}" type="button">已掌握（推进）</button>
                            <button class="btn btn-sm" data-rev-reset="${escapeHtml(item.id)}" type="button">需重学（明天）</button>
                          `}
                      </div>
                    </div>
                  `;
                }).join('')}
              </div>`}
        </section>
      </div>

      <section class="card study-gpa-card">
        <div class="card-header">
          <div class="card-title-with-icon">
            <span class="toolkit-icon-box toolkit-theme-mint card-icon-box" aria-hidden="true">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M3 3v18h18"/><path d="m7 15 4-4 4 4 5-6"/></svg>
            </span>
            <div style="min-width:0;">
              <h2 class="card-title">GPA 绩点与期末保分反推</h2>
              <p class="card-sub">录入平时分与占比，自动计算“期末至少考多少分”</p>
            </div>
          </div>
          <div class="row-actions">
            <select class="select" id="gpa-scale-select" style="width:auto;">
              <option value="4.0" ${gpaScale === '4.0' ? 'selected' : ''}>4.0 分段制</option>
              <option value="5.0" ${gpaScale === '5.0' ? 'selected' : ''}>5.0 换算制</option>
            </select>
            <button class="btn btn-sm" id="gpa-sync-courses" type="button">同步课表课程</button>
          </div>
        </div>

        <div class="gpa-summary-bar">
          <div class="stat-box">
            <div class="stat-value" style="color:var(--primary)">${gpaSummary.weightedGpa.toFixed(2)}</div>
            <div class="stat-label">预计加权 GPA</div>
          </div>
          <div class="stat-box">
            <div class="stat-value">${gpaSummary.weightedScore.toFixed(1)}</div>
            <div class="stat-label">预计加权均分</div>
          </div>
          <div class="stat-box">
            <div class="stat-value">${gpaSummary.totalCredits}</div>
            <div class="stat-label">总学分（${gpaSummary.count}门）</div>
          </div>
        </div>

        <form id="gpa-add-form" class="gpa-add-grid">
          <input class="input gpa-add-name" id="gpa-name" placeholder="课程名" required>
          <input class="input" id="gpa-credit" type="number" step="0.5" min="0.5" max="12" placeholder="学分" value="3">
          <input class="input" id="gpa-reg" type="number" min="0" max="100" placeholder="平时分" value="88">
          <input class="input" id="gpa-weight" type="number" min="0" max="95" placeholder="占比%" value="40">
          <input class="input" id="gpa-target" type="number" min="0" max="100" placeholder="目标分" value="85">
          <button class="btn btn-sm btn-primary" type="submit">添加</button>
        </form>

        ${gradeItems.length === 0
          ? `<div class="empty-state">暂无课程，点击右上角“同步课表课程”或手动添加。</div>`
          : `<div class="timeline">
              ${gradeItems.map((item) => {
                const req = calculateRequiredFinalScore({
                  regularScore: item.regularScore,
                  regularWeight: item.regularWeight,
                  targetTotal: item.targetTotal
                });
                const badgeClass = req.status === 'alreadyMet'
                  ? 'badge-present'
                  : req.status === 'impossible'
                    ? 'badge-absent'
                    : 'badge-leave';
                const labelText = req.status === 'alreadyMet'
                  ? '已锁定目标'
                  : req.status === 'impossible'
                    ? `需考 ${req.requiredScore}（超满分）`
                    : `期末需 ≥ ${req.requiredScore}`;

                return `
                  <div class="gpa-row">
                    <div>
                      <div class="item-title">${escapeHtml(item.courseName)}</div>
                      <div class="item-meta">期末占比 ${req.finalWeightPercent}% · <span class="badge ${badgeClass}">${labelText}</span></div>
                    </div>
                    <div class="gpa-inputs">
                      <label class="field"><span>学分</span><input class="input input-xs" type="number" step="0.5" min="0.5" data-gpa-id="${escapeHtml(item.id)}" data-gpa-field="credit" value="${Number(item.credit) || 0}"></label>
                      <label class="field"><span>平时</span><input class="input input-xs" type="number" min="0" max="100" data-gpa-id="${escapeHtml(item.id)}" data-gpa-field="regularScore" value="${Number(item.regularScore) || 0}"></label>
                      <label class="field"><span>占比%</span><input class="input input-xs" type="number" min="0" max="95" data-gpa-id="${escapeHtml(item.id)}" data-gpa-field="regularWeight" value="${Number(item.regularWeight) || 0}"></label>
                      <label class="field"><span>目标</span><input class="input input-xs" type="number" min="0" max="100" data-gpa-id="${escapeHtml(item.id)}" data-gpa-field="targetTotal" value="${Number(item.targetTotal) || 0}"></label>
                    </div>
                    <button class="btn btn-sm btn-danger" data-gpa-del="${escapeHtml(item.id)}" type="button">删</button>
                  </div>
                `;
              }).join('')}
            </div>`}
      </section>

      <section class="card study-ddl-card">
        <div class="card-header">
          <div class="card-title-with-icon">
            <span class="toolkit-icon-box toolkit-theme-rose card-icon-box" aria-hidden="true">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="13" r="8"/><path d="M12 9v4l2.5 2"/><path d="M5 3 2.5 5.5M19 3l2.5 2.5"/></svg>
            </span>
            <div style="min-width:0;">
              <h2 class="card-title">课程 DDL 作业清单</h2>
              <p class="card-sub">一键生成班级群作业提醒文案</p>
            </div>
          </div>
          <button class="btn btn-sm" id="study-copy-ddl-notice" type="button">复制群通知</button>
        </div>

        <form id="study-add-ddl-form" class="ddl-add-grid">
          <input class="input ddl-add-title" id="ddl-title" placeholder="作业标题，例如：操作系统进程调度实验" required>
          <select class="select" id="ddl-course">
            ${state.courses.map((c) => `<option value="${escapeHtml(c.id)}">${escapeHtml(c.name)}</option>`).join('')}
          </select>
          <input class="input" id="ddl-date" type="date" value="${formatDateKey()}" required>
          <button class="btn btn-sm btn-primary ddl-add-submit" type="submit">添加</button>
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
    const topicInput = container.querySelector('#study-review-topic');
    const answerInput = container.querySelector('#study-review-answer');
    const topic = topicInput.value.trim();
    const answer = answerInput.value.trim();
    if (!topic) return;
    const course = courseMap[pomoCourseId];
    actions.updateState((draft) => {
      draft.reviewItems.unshift(createReviewItem({
        courseId: pomoCourseId,
        courseName: course?.name || '通用课程',
        topic,
        answer,
        source: '闪卡自建'
      }));
    });
    showToast('已添加闪卡并加入艾宾浩斯队列', 'success');
  });

  container.querySelectorAll('[data-card-reveal]').forEach((btn) => {
    btn.addEventListener('click', () => {
      revealedCardIds.add(btn.dataset.cardReveal);
      renderStudyView(container, state, actions);
    });
  });

  container.querySelectorAll('[data-rev-pass]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.revPass;
      revealedCardIds.delete(id);
      actions.updateState((draft) => {
        draft.reviewItems = draft.reviewItems.map((item) => (
          item.id === id ? advanceReviewItem(item, true) : item
        ));
      });
      showToast('已推进到下一复习周期', 'success');
    });
  });

  container.querySelectorAll('[data-rev-reset]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.revReset;
      revealedCardIds.delete(id);
      actions.updateState((draft) => {
        draft.reviewItems = draft.reviewItems.map((item) => (
          item.id === id ? advanceReviewItem(item, false) : item
        ));
      });
      showToast('已安排明天重新复习', 'info');
    });
  });

  container.querySelector('#gpa-scale-select')?.addEventListener('change', (e) => {
    actions.updateState((draft) => {
      draft.gpaScale = e.target.value;
    });
  });

  container.querySelector('#gpa-sync-courses')?.addEventListener('click', () => {
    actions.updateState((draft) => {
      if (!Array.isArray(draft.gradeItems)) draft.gradeItems = [];
      const existingNames = new Set(draft.gradeItems.map((g) => g.courseName));
      let added = 0;
      draft.courses.forEach((course) => {
        if (!existingNames.has(course.name)) {
          existingNames.add(course.name);
          draft.gradeItems.push({
            id: `g_${course.id}_${Date.now()}`,
            courseName: course.name,
            credit: 3,
            regularScore: 88,
            regularWeight: 40,
            targetTotal: 85
          });
          added += 1;
        }
      });
      if (added > 0) showToast(`已同步 ${added} 门课程到保分计算器`, 'success');
      else showToast('课表课程已全部在列表中', 'info');
    });
  });

  container.querySelector('#gpa-add-form')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const courseName = container.querySelector('#gpa-name').value.trim();
    if (!courseName) return;
    actions.updateState((draft) => {
      if (!Array.isArray(draft.gradeItems)) draft.gradeItems = [];
      draft.gradeItems.push({
        id: `g_${Date.now()}`,
        courseName,
        credit: Number(container.querySelector('#gpa-credit').value) || 3,
        regularScore: Number(container.querySelector('#gpa-reg').value) || 0,
        regularWeight: Number(container.querySelector('#gpa-weight').value) || 40,
        targetTotal: Number(container.querySelector('#gpa-target').value) || 85
      });
    });
    showToast('已添加保分计算课程', 'success');
  });

  container.querySelectorAll('[data-gpa-id]').forEach((input) => {
    input.addEventListener('change', () => {
      const id = input.dataset.gpaId;
      const field = input.dataset.gpaField;
      actions.updateState((draft) => {
        draft.gradeItems = (draft.gradeItems || []).map((item) => (
          item.id === id ? { ...item, [field]: Number(input.value) || 0 } : item
        ));
      });
    });
  });

  container.querySelectorAll('[data-gpa-del]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.gpaDel;
      actions.updateState((draft) => {
        draft.gradeItems = (draft.gradeItems || []).filter((item) => item.id !== id);
      });
      showToast('已删除该课程保分条目', 'info');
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
