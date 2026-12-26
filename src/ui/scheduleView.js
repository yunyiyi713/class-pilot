/**
 * 课表协同视图：暖象牙周次滑块、自动单双周识别、柔和粉彩课程块、预设一键清空与覆盖/追加导入
 */
import {
  COURSE_COLORS,
  buildTimetableMatrix,
  computeAcademicWeek,
  getCoursePastelTheme,
  getCurrentAndNextCourse,
  getDefaultSemesterStartDate,
  getTimeRangeByPeriods,
  getWeekDates,
  parseCsvSchedule,
  parseIcsSchedule,
  parseJsonSchedule,
  parseTextSchedule
} from '../core/scheduleParser.js';
import { downloadSchedulePosterPng } from '../core/scheduleExporter.js';
import { encodeSharePayload } from '../core/shareCodec.js';
import { exportFullBackup, importFullBackup, resetToDemoState } from '../state/store.js';
import { openImageImportDialog } from './imageImportModal.js';
import { copyText, downloadTextFile, escapeHtml, showToast } from './toast.js';

const todayWeekday = (() => {
  const jsDay = new Date().getDay();
  return jsDay === 0 ? 7 : jsDay;
})();

let selectedDayMobile = todayWeekday;
let showMatrixOnMobile = true;
let parsedPreviewCourses = [];

function openCourseEditorDialog(course, actions, preset = null) {
  const dialog = document.getElementById('course-editor-dialog');
  const body = document.getElementById('course-editor-body');
  if (!dialog || !body) return;

  const isEdit = Boolean(course);
  const startP = Number(preset?.startPeriod) || 1;
  const endP = Math.min(12, Math.max(startP, Number(preset?.endPeriod) || startP + 1));
  const currentDisplayWeek = Number(preset?.displayWeek) || 1;
  const weekDatesRef = Array.isArray(preset?.weekDates) ? preset.weekDates : [];
  const data = course || {
    name: '',
    teacher: '',
    location: '',
    dayOfWeek: Number(preset?.dayOfWeek) || selectedDayMobile,
    startPeriod: startP,
    endPeriod: endP,
    weeks: '1-16',
    color: COURSE_COLORS[0]
  };

  body.innerHTML = `
    <h3 style="margin:0 0 12px;">${isEdit ? '编辑课程' : '新增课程 / 特殊单双周课'}</h3>
    <form id="course-edit-form" class="view-stack" style="gap: 10px;">
      <div class="field">
        <label for="ce-name">课程名称</label>
        <input class="input" id="ce-name" required value="${escapeHtml(data.name)}" placeholder="例如：高等数学 A (上) / 物理实验">
      </div>
      <div class="grid-2" style="gap: 10px;">
        <div class="field">
          <label for="ce-day">星期</label>
          <select class="select" id="ce-day">
            ${['周一', '周二', '周三', '周四', '周五', '周六', '周日'].map((label, idx) => `<option value="${idx + 1}" ${Number(data.dayOfWeek) === idx + 1 ? 'selected' : ''}>${label}</option>`).join('')}
          </select>
        </div>
        <div class="field">
          <label for="ce-weeks">周次（支持 1-16 / 1-15(单) / 2-16(双) / 指定周）</label>
          <input class="input" id="ce-weeks" value="${escapeHtml(data.weeks || '1-16')}" placeholder="1-16">
          <div class="row-actions" style="gap:6px;margin-top:4px;flex-wrap:wrap;">
            <button class="chip-btn" type="button" data-week-preset="1-16">全周</button>
            <button class="chip-btn" type="button" data-week-preset="1-15(单)">单周</button>
            <button class="chip-btn" type="button" data-week-preset="2-16(双)">双周</button>
            <button class="chip-btn" type="button" data-week-preset="${currentDisplayWeek}">仅第${currentDisplayWeek}周</button>
          </div>
        </div>
      </div>
      <div class="grid-2" style="gap: 10px;">
        <div class="field">
          <label for="ce-start-p">开始节次 (1-12)</label>
          <input class="input" id="ce-start-p" type="number" min="1" max="12" value="${Number(data.startPeriod) || 1}">
        </div>
        <div class="field">
          <label for="ce-end-p">结束节次 (1-12)</label>
          <input class="input" id="ce-end-p" type="number" min="1" max="12" value="${Number(data.endPeriod) || 2}">
        </div>
      </div>
      <div class="grid-2" style="gap: 10px;">
        <div class="field">
          <label for="ce-location">教室地点</label>
          <input class="input" id="ce-location" value="${escapeHtml(data.location || '')}" placeholder="敬亭学堂120">
        </div>
        <div class="field">
          <label for="ce-teacher">授课教师</label>
          <input class="input" id="ce-teacher" value="${escapeHtml(data.teacher || '')}" placeholder="张老师">
        </div>
      </div>
      <div class="special-remind-box">
        <label class="special-remind-toggle" for="ce-enable-remind">
          <input id="ce-enable-remind" type="checkbox">
          <span>同步开启课前提醒（加入重要事项，出发前推送）</span>
        </label>
        <div class="special-remind-fields" id="ce-remind-fields" hidden>
          <div class="grid-2" style="gap:8px;margin-top:8px;">
            <div class="field">
              <label for="ce-remind-before">提前多久推送</label>
              <select class="select" id="ce-remind-before">
                <option value="15">出发前 15 分钟</option>
                <option value="30" selected>出发前 30 分钟</option>
                <option value="60">出发前 60 分钟</option>
              </select>
            </div>
            <div class="field">
              <label for="ce-remind-items">必带物品（逗号分隔）</label>
              <input class="input" id="ce-remind-items" placeholder="例如：实验报告、学生证">
            </div>
          </div>
        </div>
      </div>
      <div class="row-actions" style="justify-content:space-between;margin-top:6px;">
        ${isEdit ? `<button class="btn btn-danger" id="ce-delete" type="button">删除课程</button>` : '<span></span>'}
        <div class="row-actions">
          <button class="btn" id="ce-cancel" type="button">取消</button>
          <button class="btn btn-primary" type="submit">保存</button>
        </div>
      </div>
    </form>
  `;

  body.querySelectorAll('[data-week-preset]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const weeksInput = body.querySelector('#ce-weeks');
      if (weeksInput) weeksInput.value = btn.dataset.weekPreset;
    });
  });

  const remindToggle = body.querySelector('#ce-enable-remind');
  const remindFields = body.querySelector('#ce-remind-fields');
  remindToggle?.addEventListener('change', () => {
    if (remindFields) remindFields.hidden = !remindToggle.checked;
  });

  body.querySelector('#ce-cancel')?.addEventListener('click', () => dialog.close());
  body.querySelector('#ce-delete')?.addEventListener('click', () => {
    actions.updateState((draft) => {
      draft.courses = draft.courses.filter((c) => c.id !== course.id);
    });
    dialog.close();
    showToast('已删除课程', 'success');
  });

  body.querySelector('#course-edit-form')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const name = body.querySelector('#ce-name').value.trim();
    if (!name) return;
    const dayOfWeek = Number(body.querySelector('#ce-day').value);
    const startPeriod = Number(body.querySelector('#ce-start-p').value);
    const endPeriod = Math.max(startPeriod, Number(body.querySelector('#ce-end-p').value));
    const weeks = body.querySelector('#ce-weeks').value.trim() || '1-16';
    const location = body.querySelector('#ce-location').value.trim();
    const teacher = body.querySelector('#ce-teacher').value.trim();
    const enableRemind = Boolean(remindToggle?.checked);
    const remindBeforeMin = Number(body.querySelector('#ce-remind-before')?.value) || 30;
    const remindItemsRaw = body.querySelector('#ce-remind-items')?.value || '';
    const requiredItems = remindItemsRaw.split(/[、,，\s]+/).map((s) => s.trim()).filter(Boolean);
    const range = getTimeRangeByPeriods(startPeriod, endPeriod);
    const updated = {
      id: isEdit ? course.id : `c_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      name,
      dayOfWeek,
      ...range,
      location,
      teacher,
      weeks,
      color: isEdit ? course.color : COURSE_COLORS[Math.floor(Math.random() * COURSE_COLORS.length)]
    };

    const matchedDateObj = weekDatesRef.find((wd) => wd.day === dayOfWeek);
    const fallbackDate = new Date().toISOString().slice(0, 10);
    const remindDate = matchedDateObj?.iso || fallbackDate;

    actions.updateState((draft) => {
      if (isEdit) {
        draft.courses = draft.courses.map((c) => (c.id === course.id ? updated : c));
      } else {
        draft.courses.push(updated);
      }
      if (enableRemind) {
        if (!Array.isArray(draft.importantEvents)) draft.importantEvents = [];
        draft.importantEvents.unshift({
          id: `evt_course_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
          title: `${name}（${weeks}）`,
          date: remindDate,
          time: range.startTime,
          location,
          category: /实验|上机|机房/.test(name) ? 'lab' : (/考|测验/.test(name) ? 'exam' : 'activity'),
          requiredItems,
          remindBeforeMin,
          note: `由课表同步提醒 · 第${range.startPeriod}-${range.endPeriod}节`,
          completed: false
        });
      }
      draft.isDemoSchedule = false;
    });
    dialog.close();
    showToast(enableRemind ? '已保存课程并开启出发前提醒' : (isEdit ? '课程已更新' : '已添加新课程'), 'success');
  });

  dialog.showModal();
}

function openSemesterSettingsDialog(state, actions) {
  const dialog = document.getElementById('semester-settings-dialog');
  const body = document.getElementById('semester-settings-body');
  if (!dialog || !body) return;

  const startDate = state.semesterStartDate || getDefaultSemesterStartDate();
  const academic = computeAcademicWeek(startDate);

  body.innerHTML = `
    <div class="card-header" style="margin-bottom:8px;">
      <div>
        <h3 style="margin:0;">学期与课表设置</h3>
        <p class="card-sub">设置开学第一周周一后，系统会自动计算当前第几周及单双周</p>
      </div>
      <button class="icon-btn" id="sem-close-btn" type="button" aria-label="关闭">✕</button>
    </div>

    <div class="view-stack" style="gap:12px;">
      <div class="field">
        <label for="sem-start-date">开学第一周周一日期</label>
        <input class="input" id="sem-start-date" type="date" value="${escapeHtml(startDate)}">
      </div>

      <div class="status-banner status-banner-info" id="sem-preview-tip">
        当前系统推算：<strong>第 ${academic.clampedWeek} 周（${academic.parityLabel}）</strong>
        ${academic.isBeforeStart ? ' · 尚未到开学周，已定位至第 1 周' : ''}
        ${academic.isAfterTerm ? ' · 已超过第 20 周，已定位至第 20 周' : ''}
      </div>

      <div class="row-actions" style="justify-content:space-between;flex-wrap:wrap;padding-top:6px;border-top:1px solid var(--border);">
        <div class="row-actions" style="gap:8px;">
          <button class="btn btn-sm btn-danger" id="sem-clear-courses" type="button">一键清空课表</button>
          <button class="btn btn-sm" id="sem-restore-demo" type="button">恢复示例课表</button>
        </div>
        <div class="row-actions" style="gap:8px;">
          <button class="btn btn-sm" id="sem-cancel-btn" type="button">取消</button>
          <button class="btn btn-sm btn-primary" id="sem-save-btn" type="button">保存并回到本周</button>
        </div>
      </div>
    </div>
  `;

  const dateInput = body.querySelector('#sem-start-date');
  const tipEl = body.querySelector('#sem-preview-tip');
  dateInput?.addEventListener('change', () => {
    const nextAcademic = computeAcademicWeek(dateInput.value);
    if (tipEl) {
      tipEl.innerHTML = `当前系统推算：<strong>第 ${nextAcademic.clampedWeek} 周（${nextAcademic.parityLabel}）</strong>`;
    }
  });

  body.querySelector('#sem-close-btn')?.addEventListener('click', () => dialog.close());
  body.querySelector('#sem-cancel-btn')?.addEventListener('click', () => dialog.close());

  body.querySelector('#sem-save-btn')?.addEventListener('click', () => {
    const nextStart = dateInput?.value || getDefaultSemesterStartDate();
    const nextAcademic = computeAcademicWeek(nextStart);
    actions.updateState((draft) => {
      draft.semesterStartDate = nextStart;
      draft.currentWeek = nextAcademic.clampedWeek;
    });
    dialog.close();
    showToast(`已更新为第 ${nextAcademic.clampedWeek} 周（${nextAcademic.parityLabel}）`, 'success');
  });

  body.querySelector('#sem-clear-courses')?.addEventListener('click', () => {
    actions.updateState((draft) => {
      draft.courses = [];
      draft.isDemoSchedule = false;
    });
    dialog.close();
    showToast('已清空所有课程，可直接粘贴或识图导入新课表', 'info');
  });

  body.querySelector('#sem-restore-demo')?.addEventListener('click', () => {
    resetToDemoState();
    dialog.close();
    showToast('已恢复软工示例课表（含单双周示例）', 'info');
  });

  dialog.showModal();
}

function renderMatrixHtml(matrix, weekDates, focusCourseId, activeDay) {
  return `
    <div class="timetable-matrix pastel-matrix">
      <div class="timetable-matrix-head pastel-head">
        <div class="timetable-head-time" aria-hidden="true"></div>
        ${weekDates.map((wd) => `
          <button
            class="pastel-day-col ${wd.isToday ? 'is-today' : ''} ${activeDay === wd.day ? 'is-selected' : ''}"
            data-pick-day="${wd.day}"
            type="button"
            title="点击聚焦 ${wd.shortEn} ${wd.mmdd}（${wd.label}）"
            aria-pressed="${activeDay === wd.day ? 'true' : 'false'}"
          >
            <span class="pastel-day-en">${wd.shortEn}</span>
            <span class="pastel-day-date">${wd.mmdd}</span>
          </button>
        `).join('')}
      </div>

      ${matrix.sections.map((section) => `
        <div class="timetable-section-grid pastel-section-grid">
          <div class="timetable-period-cell pastel-period-col" style="grid-column: 1; grid-row: 1 / span 4;">
            <span class="pastel-period-label">${section.label}</span>
          </div>

          ${section.periods.map((slot, rIdx) => weekDates.map((wd) => {
            const occupied = section.occupiedKeys.has(`${wd.day}-${slot.period}`);
            if (occupied) return '';
            return `<button
              class="timetable-empty-cell pastel-empty-cell ${wd.isToday ? 'is-today-col' : ''} ${activeDay === wd.day ? 'is-selected-col' : ''}"
              style="grid-column: ${wd.day + 1}; grid-row: ${rIdx + 1};"
              data-add-slot-day="${wd.day}"
              data-add-slot-period="${slot.period}"
              type="button"
              title="点击在${wd.label}第${slot.period}节新增课程"
              aria-label="在${wd.label}第${slot.period}节新增课程"
            >+</button>`;
          }).join('')).join('')}

          ${section.items.map((item) => {
            const { course, dayOfWeek, rowStart, rowSpan } = item;
            const pastel = getCoursePastelTheme(course.name);
            const isFocus = focusCourseId && course.id === focusCourseId;
            return `
              <button
                class="pastel-course-card ${isFocus ? 'is-focus-course' : ''}"
                style="grid-column: ${dayOfWeek + 1}; grid-row: ${rowStart} / span ${rowSpan}; --card-bg: ${pastel.bg}; --card-border: ${pastel.border}; --card-accent: ${pastel.accent}; --card-text: ${pastel.text};"
                data-edit-course="${escapeHtml(course.id)}"
                type="button"
              >
                <span class="pastel-card-time">${escapeHtml(course.startTime)}</span>
                <strong class="pastel-card-name">${escapeHtml(course.name)}</strong>
                <span class="pastel-card-loc">${escapeHtml(course.location || '待定教室')}</span>
                <span class="pastel-card-foot">
                  <span>${escapeHtml(course.endTime)}</span>
                  ${course.weeks && course.weeks !== '1-16' ? `<span class="pastel-weeks-tag">${escapeHtml(course.weeks)}</span>` : ''}
                </span>
              </button>
            `;
          }).join('')}
        </div>
      `).join('')}
    </div>
  `;
}

function renderMobileDayHtml(matrix, dayOfWeek, focusCourseId) {
  return `
    <div class="mobile-day-sections">
      ${matrix.sections.map((section) => {
        const dayItems = section.items
          .filter((item) => item.dayOfWeek === dayOfWeek)
          .sort((a, b) => a.rowStart - b.rowStart);
        return `
          <div class="mobile-section-card">
            <div class="mobile-section-head section-${section.key}">
              <div class="section-band-title">
                <span class="section-pill section-pill-${section.key}">${section.label}</span>
                <strong>${section.periodLabel}</strong>
                <span class="section-band-time">${section.timeLabel}</span>
              </div>
              <button class="btn btn-sm" data-add-slot-day="${dayOfWeek}" data-add-slot-period="${section.startPeriod}" type="button">+ 加课</button>
            </div>
            ${dayItems.length === 0
              ? `<div class="mobile-section-empty">该时段无课</div>`
              : dayItems.map(({ course }) => {
                const pastel = getCoursePastelTheme(course.name);
                const isFocus = focusCourseId && course.id === focusCourseId;
                return `
                  <button class="course-chip mobile-course-chip pastel-mobile-chip ${isFocus ? 'is-focus-course' : ''}"
                    style="--card-bg:${pastel.bg};--card-border:${pastel.border};--card-accent:${pastel.accent};--card-text:${pastel.text};"
                    data-edit-course="${escapeHtml(course.id)}" type="button">
                    <div class="mobile-course-row">
                      <strong>${escapeHtml(course.name)}</strong>
                      <span class="badge">${escapeHtml(course.weeks || '1-16')}</span>
                    </div>
                    <span>第${course.startPeriod}–${course.endPeriod}节 · ${escapeHtml(course.startTime)}–${escapeHtml(course.endTime)} · ${escapeHtml(course.location || '待定教室')}</span>
                  </button>
                `;
              }).join('')}
          </div>
        `;
      }).join('')}
    </div>
  `;
}

export function renderScheduleView(container, state, actions) {
  const now = new Date();
  const semesterStartDate = state.semesterStartDate || getDefaultSemesterStartDate(now);
  const academic = computeAcademicWeek(semesterStartDate, now);
  // 若 state.currentWeek 为 0 或未设置，默认定位到真实当前周（-1 代表用户显式选择「全部周」）
  const isAllWeeks = Number(state.currentWeek) === -1;
  const displayWeek = isAllWeeks
    ? academic.clampedWeek
    : (Number(state.currentWeek) > 0 ? Number(state.currentWeek) : academic.clampedWeek);
  const filterWeek = isAllWeeks ? 0 : displayWeek;
  const displayParity = displayWeek % 2 === 1 ? '单周' : '双周';

  const weekDates = getWeekDates(semesterStartDate, displayWeek, now);
  const matrix = buildTimetableMatrix(state.courses, { currentWeek: filterWeek });
  const hiddenCount = state.courses.length - matrix.visibleCourses.length;
  const { current, next } = getCurrentAndNextCourse(state.courses, now, filterWeek);
  const focusCourseId = (current || next)?.id || '';
  const isDemo = Boolean(state.isDemoSchedule);

  container.innerHTML = `
    <div class="view-stack">
      <section class="schedule-hero-bar">
        <div class="schedule-top-row">
          <button class="circle-icon-btn" id="sch-open-settings" type="button" title="学期与课表设置" aria-label="学期与课表设置">
            <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><line x1="4" y1="6" x2="20" y2="6"/><line x1="4" y1="12" x2="20" y2="12"/><line x1="4" y1="18" x2="20" y2="18"/><circle cx="9" cy="6" r="2" fill="var(--surface)"/><circle cx="15" cy="12" r="2" fill="var(--surface)"/><circle cx="8" cy="18" r="2" fill="var(--surface)"/></svg>
          </button>

          <div class="schedule-week-center">
            <button class="week-heading-btn" id="sch-toggle-all-weeks" type="button" title="点击在「单周视图」与「全部周次」间切换">
              <span class="week-heading-text">${isAllWeeks ? '全部周次' : `第 ${displayWeek} 周`}</span>
              ${isAllWeeks ? '' : `<span class="week-parity-pill">${displayParity}</span>`}
            </button>
            <button class="week-locate-btn" id="sch-back-today-week" type="button" title="回到本周（第 ${academic.clampedWeek} 周）" aria-label="回到本周">
              <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 12h4l-2-2m2 2-2 2"/><path d="M20 12h-4l2-2m-2 2 2 2"/><line x1="12" y1="5" x2="12" y2="19"/></svg>
            </button>
          </div>

          <div class="schedule-pill-actions">
            <button class="btn btn-sm" id="sch-ocr-image" type="button">识图</button>
            <button class="btn btn-sm btn-primary" id="sch-add-course" type="button">+ 加课</button>
          </div>
        </div>

        <div class="week-slider-wrap">
          <input class="gold-week-slider" id="sch-week-slider" type="range" min="1" max="20" step="1" value="${displayWeek}" aria-label="拖动切换周次">
          <div class="week-slider-meta">
            <span>第 1 周</span>
            <span>${hiddenCount > 0 ? `已隐藏 ${hiddenCount} 门非本周课程` : `当前真实周：第 ${academic.clampedWeek} 周（${academic.parityLabel}）`}</span>
            <span>第 20 周</span>
          </div>
        </div>
      </section>

      ${isDemo ? `
        <div class="demo-schedule-banner">
          <span>当前展示的是软工示例课表（含单双周样例），导入新课表前可一键清除。</span>
          <button class="btn btn-sm btn-danger" id="sch-clear-demo-top" type="button">一键清空预设</button>
        </div>
      ` : ''}

      <section class="card schedule-canvas-card">
        <div class="mobile-schedule-toolbar">
          <div class="row-actions" style="justify-content:space-between;">
            <button class="btn btn-sm" id="sch-toggle-mobile-matrix" type="button">${showMatrixOnMobile ? '切到单日卡片' : '看完整周课表'}</button>
            <div class="row-actions" style="gap:6px;">
              <button class="btn btn-sm" id="sch-export-png" type="button">导出图</button>
              <button class="btn btn-sm" id="sch-share-link" type="button">分享</button>
            </div>
          </div>
        </div>

        <div id="sch-share-result" style="display:none;margin-bottom:10px;"></div>

        <div class="schedule-mobile-only ${showMatrixOnMobile ? 'is-hidden' : ''}">
          <div class="pastel-date-strip" role="tablist" aria-label="按日期切换单日课表">
            ${weekDates.map((wd) => `
              <button
                class="pastel-day-col ${wd.isToday ? 'is-today' : ''} ${selectedDayMobile === wd.day ? 'is-selected' : ''}"
                data-pick-day="${wd.day}"
                type="button"
                aria-pressed="${selectedDayMobile === wd.day ? 'true' : 'false'}"
              >
                <span class="pastel-day-en">${wd.shortEn}</span>
                <span class="pastel-day-date">${wd.mmdd}</span>
              </button>
            `).join('')}
          </div>
          ${renderMobileDayHtml(matrix, selectedDayMobile, focusCourseId)}
        </div>

        <div class="timetable-wrap schedule-desktop-matrix ${showMatrixOnMobile ? 'is-forced-visible' : ''}">
          ${state.courses.length === 0
            ? `<div class="empty-state" style="padding:36px 12px;">
                 <div style="font-size:15px;font-weight:700;margin-bottom:6px;color:var(--text);">课表已清空</div>
                 <p class="muted" style="margin:0 0 12px;">可通过下方粘贴文本、免费 AI 识图（DeepSeek/豆包/Kimi/通义）或点击右上角「+ 加课」添加。</p>
                 <div class="row-actions" style="justify-content:center;">
                   <button class="btn btn-primary btn-sm" id="sch-empty-ocr" type="button">免费 AI 识图导入</button>
                   <button class="btn btn-sm" id="sch-empty-add" type="button">+ 手动加课</button>
                 </div>
               </div>`
            : renderMatrixHtml(matrix, weekDates, focusCourseId, selectedDayMobile)}
        </div>
      </section>

      <div class="grid-2">
        <section class="card">
          <div class="card-header">
            <div>
              <h2 class="card-title">粘贴 / 文件导入课表</h2>
              <p class="card-sub">支持 .ics / .csv / .json、教务文本及豆包/Kimi 返回的 JSON（自动识别单双周）</p>
            </div>
            <button class="btn btn-sm" id="sch-ocr-image-alt" type="button">免费识图</button>
          </div>

          <div class="view-stack" style="gap: 10px;">
            <div class="field">
              <label for="sch-file-input">从文件导入</label>
              <input class="input" id="sch-file-input" type="file" accept=".ics,.csv,.json,.txt">
            </div>

            <div class="field">
              <label for="sch-paste-text">粘贴课表文本或 JSON（每行一门课，支持单/双周）</label>
              <textarea class="textarea" id="sch-paste-text" placeholder="高等数学 周一 1-2节 敬亭学堂120 陈老师 1-16周&#10;软件测试实验 周四 3-4节 实验楼B304 1-15(单)&#10;算法竞赛实践 周二 9-10节 创新中心A201 2-16双周"></textarea>
            </div>

            <div class="row-actions" style="flex-wrap:wrap;">
              <button class="btn" id="sch-parse-text" type="button">智能解析</button>
              <button class="btn ${isDemo ? 'btn-primary' : ''}" id="sch-apply-replace" type="button" ${parsedPreviewCourses.length === 0 ? 'disabled' : ''}>覆盖替换课表（清预设）${parsedPreviewCourses.length > 0 ? `(${parsedPreviewCourses.length})` : ''}</button>
              <button class="btn ${isDemo ? '' : 'btn-primary'}" id="sch-apply-append" type="button" ${parsedPreviewCourses.length === 0 ? 'disabled' : ''}>追加到现有${parsedPreviewCourses.length > 0 ? `(${parsedPreviewCourses.length})` : ''}</button>
            </div>

            <div id="sch-import-preview">
              ${parsedPreviewCourses.length > 0 ? `
                <div class="muted" style="margin-bottom:6px;">已解析出 ${parsedPreviewCourses.length} 门课程，请选择「覆盖替换」或「追加到现有」：</div>
                <div class="timeline" style="max-height:200px;overflow:auto;">
                  ${parsedPreviewCourses.map((c) => `
                    <div class="list-item">
                      <div>
                        <div class="item-title">${escapeHtml(c.name)}</div>
                        <div class="item-meta">周${c.dayOfWeek} ${escapeHtml(c.startTime)}–${escapeHtml(c.endTime)} · ${escapeHtml(c.location || '待定')} · <strong>${escapeHtml(c.weeks || '1-16')}</strong></div>
                      </div>
                    </div>
                  `).join('')}
                </div>
              ` : ''}
            </div>
          </div>
        </section>

        <section class="card">
          <div class="card-header">
            <div>
              <h2 class="card-title">导出、分享与备份</h2>
              <p class="card-sub">纯前端 Local-First 存储，零服务器上传</p>
            </div>
          </div>
          <div class="view-stack" style="gap: 10px;">
            <div class="row-actions">
              <button class="btn btn-sm" id="sch-export-png-desk" type="button">导出课表图</button>
              <button class="btn btn-sm" id="sch-share-link-desk" type="button">生成分享链接</button>
              <button class="btn btn-sm btn-danger" id="sch-clear-all-desk" type="button">清空课表</button>
            </div>
            <button class="btn" id="sch-export-backup" type="button">导出完整 JSON 备份</button>
            <label class="btn" for="sch-import-backup" style="margin:0;">
              导入 JSON 备份文件
              <input id="sch-import-backup" type="file" accept=".json" style="display:none;">
            </label>
            <button class="btn" id="sch-reset-demo" type="button">恢复软工示例数据</button>
          </div>
        </section>
      </div>
    </div>
  `;

  const triggerClearAll = () => {
    actions.updateState((draft) => {
      draft.courses = [];
      draft.isDemoSchedule = false;
    });
    showToast('已清空课表，可直接粘贴或识图导入新课表', 'info');
  };

  const triggerExportPng = () => {
    try {
      const { fileName } = downloadSchedulePosterPng(state.courses, {
        className: state.className || 'ClassPilot',
        currentWeek: filterWeek,
        theme: state.theme
      });
      showToast(`已生成高清课表图：${fileName}`, 'success');
    } catch (err) {
      showToast(err.message || '导出课表图失败', 'error');
    }
  };

  const triggerShareLink = async () => {
    try {
      const payload = {
        title: `${state.className || '班级'} 共享课表`,
        courses: state.courses,
        deadlines: state.deadlines.filter((d) => !d.completed)
      };
      const encoded = await encodeSharePayload(payload);
      const baseUrl = `${location.origin}${location.pathname}`;
      const shareUrl = `${baseUrl}#share=${encoded.token}`;
      const ratio = encoded.rawBytes > 0 ? Math.round((encoded.compressedBytes / encoded.rawBytes) * 100) : 100;

      const box = container.querySelector('#sch-share-result');
      if (box) {
        box.style.display = 'block';
        box.innerHTML = `
          <div class="picked-banner">
            <div style="min-width:0;flex:1;">
              <div style="font-size:12px;color:var(--text-muted);">零后端压缩链接已生成（${encoded.rawBytes}B → ${encoded.compressedBytes}B，压缩率 ${ratio}%）</div>
              <input class="input" style="margin-top:6px;" readonly value="${escapeHtml(shareUrl)}">
            </div>
          </div>
        `;
      }
      await copyText(shareUrl, '分享链接已复制，发到班级群即可导入');
    } catch (err) {
      showToast(err.message || '生成分享链接失败', 'error');
    }
  };

  container.querySelector('#sch-open-settings')?.addEventListener('click', () => {
    openSemesterSettingsDialog(state, actions);
  });

  container.querySelector('#sch-toggle-all-weeks')?.addEventListener('click', () => {
    actions.updateState((draft) => {
      draft.currentWeek = isAllWeeks ? academic.clampedWeek : -1;
    });
  });

  container.querySelector('#sch-back-today-week')?.addEventListener('click', () => {
    actions.updateState((draft) => {
      draft.currentWeek = academic.clampedWeek;
    });
    showToast(`已回到本周：第 ${academic.clampedWeek} 周（${academic.parityLabel}）`, 'info');
  });

  container.querySelector('#sch-week-slider')?.addEventListener('change', (e) => {
    const nextWeek = Number(e.target.value) || academic.clampedWeek;
    actions.updateState((draft) => {
      draft.currentWeek = nextWeek;
    });
  });

  container.querySelector('#sch-week-slider')?.addEventListener('input', (e) => {
    const nextWeek = Number(e.target.value) || academic.clampedWeek;
    const textEl = container.querySelector('.week-heading-text');
    const pillEl = container.querySelector('.week-parity-pill');
    if (textEl) textEl.textContent = `第 ${nextWeek} 周`;
    if (pillEl) pillEl.textContent = nextWeek % 2 === 1 ? '单周' : '双周';
  });

  container.querySelector('#sch-clear-demo-top')?.addEventListener('click', triggerClearAll);
  container.querySelector('#sch-clear-all-desk')?.addEventListener('click', triggerClearAll);
  container.querySelector('#sch-export-png')?.addEventListener('click', triggerExportPng);
  container.querySelector('#sch-export-png-desk')?.addEventListener('click', triggerExportPng);
  container.querySelector('#sch-share-link')?.addEventListener('click', triggerShareLink);
  container.querySelector('#sch-share-link-desk')?.addEventListener('click', triggerShareLink);

  container.querySelector('#sch-toggle-mobile-matrix')?.addEventListener('click', () => {
    showMatrixOnMobile = !showMatrixOnMobile;
    renderScheduleView(container, state, actions);
  });

  const openOcr = () => openImageImportDialog({ mode: 'schedule', state, actions });
  container.querySelector('#sch-ocr-image')?.addEventListener('click', openOcr);
  container.querySelector('#sch-ocr-image-alt')?.addEventListener('click', openOcr);
  container.querySelector('#sch-empty-ocr')?.addEventListener('click', openOcr);

  const editorMeta = { displayWeek, weekDates };
  const openAdd = () => openCourseEditorDialog(null, actions, editorMeta);
  container.querySelector('#sch-add-course')?.addEventListener('click', openAdd);
  container.querySelector('#sch-empty-add')?.addEventListener('click', openAdd);

  container.querySelectorAll('[data-add-slot-day]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const dayOfWeek = Number(btn.dataset.addSlotDay);
      const startPeriod = Number(btn.dataset.addSlotPeriod) || 1;
      const endPeriod = Math.min(12, startPeriod + 1);
      openCourseEditorDialog(null, actions, { ...editorMeta, dayOfWeek, startPeriod, endPeriod });
    });
  });

  container.querySelectorAll('[data-edit-course]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const course = state.courses.find((c) => c.id === btn.dataset.editCourse);
      if (course) openCourseEditorDialog(course, actions, editorMeta);
    });
  });

  container.querySelectorAll('[data-pick-day]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const picked = Number(btn.dataset.pickDay);
      selectedDayMobile = picked;
      renderScheduleView(container, state, actions);
    });
  });

  container.querySelector('#sch-file-input')?.addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const lowerName = file.name.toLowerCase();
      if (lowerName.endsWith('.ics')) parsedPreviewCourses = parseIcsSchedule(text);
      else if (lowerName.endsWith('.csv')) parsedPreviewCourses = parseCsvSchedule(text);
      else if (lowerName.endsWith('.json')) parsedPreviewCourses = parseJsonSchedule(text);
      else parsedPreviewCourses = parseTextSchedule(text);

      if (parsedPreviewCourses.length === 0) {
        showToast('未识别到有效课程，请检查文件格式', 'warning');
      } else {
        showToast(`解析成功：共 ${parsedPreviewCourses.length} 门课程`, 'success');
      }
      renderScheduleView(container, state, actions);
    } catch (err) {
      showToast(err.message || '导入文件解析失败', 'error');
    }
  });

  container.querySelector('#sch-parse-text')?.addEventListener('click', () => {
    const raw = container.querySelector('#sch-paste-text')?.value || '';
    parsedPreviewCourses = parseTextSchedule(raw);
    if (parsedPreviewCourses.length === 0) {
      showToast('未识别出课程，请包含“课程名 星期 节次/时间”或粘贴 JSON', 'warning');
    } else {
      showToast(`已识别 ${parsedPreviewCourses.length} 门课程（含单双周）`, 'success');
    }
    renderScheduleView(container, state, actions);
  });

  const applyParsedCourses = (replaceAll) => {
    if (parsedPreviewCourses.length === 0) return;
    const count = parsedPreviewCourses.length;
    const normalized = parsedPreviewCourses.map((c, idx) => ({
      ...c,
      id: `imp_${Date.now()}_${idx}`
    }));
    actions.updateState((draft) => {
      draft.courses = replaceAll ? normalized : [...draft.courses, ...normalized];
      draft.isDemoSchedule = false;
    });
    parsedPreviewCourses = [];
    showToast(`已${replaceAll ? '覆盖替换' : '追加'} ${count} 门课程`, 'success');
  };

  container.querySelector('#sch-apply-replace')?.addEventListener('click', () => applyParsedCourses(true));
  container.querySelector('#sch-apply-append')?.addEventListener('click', () => applyParsedCourses(false));

  container.querySelector('#sch-export-backup')?.addEventListener('click', () => {
    downloadTextFile('class-pilot-backup.json', exportFullBackup(), 'application/json;charset=utf-8');
    showToast('已导出完整 JSON 备份', 'success');
  });

  container.querySelector('#sch-import-backup')?.addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      importFullBackup(text);
      showToast('备份已恢复', 'success');
    } catch (err) {
      showToast(err.message || '恢复备份失败', 'error');
    }
  });

  container.querySelector('#sch-reset-demo')?.addEventListener('click', () => {
    resetToDemoState();
    showToast('已恢复软工示例数据', 'info');
  });
}
