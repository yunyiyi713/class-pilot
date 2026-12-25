/**
 * 线下点名视图：移动端单手大热区、可解释加权公平抽点、考勤-复习联动、报告/CSV 导出
 */
import {
  ATTENDANCE_STATUS,
  PICK_STRATEGIES,
  buildAttendanceWorkbookSheets,
  summarizeAttendance,
  computeStudentWeights,
  pickWeightedStudent,
  formatAttendanceReport,
  exportAttendanceCsv
} from '../core/attendanceEngine.js';
import { buildXlsxWorkbook } from '../core/xlsxBuilder.js';
import { getCurrentAndNextCourse } from '../core/scheduleParser.js';
import { createReviewItem, formatDateKey } from '../core/studyEngine.js';
import { openImageImportDialog } from './imageImportModal.js';
import { copyText, downloadTextFile, escapeHtml, showToast } from './toast.js';

let selectedCourseId = '';
let selectedDate = formatDateKey();
let selectedStrategy = 'balanced';
let lastPicked = null;

function ensureAttendanceRecord(draft, courseId, date) {
  let record = draft.attendanceRecords.find((r) => r.courseId === courseId && r.date === date);
  if (!record) {
    record = {
      id: `rec_${courseId}_${date}`,
      courseId,
      date,
      statuses: {},
      pickedIds: []
    };
    draft.attendanceRecords.push(record);
  }
  if (!record.statuses) record.statuses = {};
  if (!Array.isArray(record.pickedIds)) record.pickedIds = [];
  return record;
}

function openRosterDialog(state, actions) {
  const dialog = document.getElementById('roster-dialog');
  const body = document.getElementById('roster-dialog-body');
  if (!dialog || !body) return;

  const lines = state.students.map((s) => `${s.no} ${s.name}`).join('\n');
  body.innerHTML = `
    <h3 style="margin:0 0 6px;">管理班级花名册</h3>
    <p class="card-sub" style="margin-bottom:12px;">每行一位同学，格式：<code>学号 姓名</code>（也支持仅输入姓名或 Tab/逗号分隔）</p>
    <div class="field" style="margin-bottom:10px;">
      <label for="roster-class-name">班级名称</label>
      <input class="input" id="roster-class-name" type="text" value="${escapeHtml(state.className || '')}" placeholder="如：软工26-1班">
    </div>
    <div class="field" style="margin-bottom:14px;">
      <label for="roster-textarea">学生列表（当前 ${state.students.length} 人）</label>
      <textarea class="textarea" id="roster-textarea" style="min-height: 200px;">${escapeHtml(lines)}</textarea>
    </div>
    <div class="row-actions" style="justify-content:flex-end;">
      <button class="btn" id="roster-cancel" type="button">取消</button>
      <button class="btn btn-primary" id="roster-save" type="button">保存花名册</button>
    </div>
  `;

  body.querySelector('#roster-cancel').addEventListener('click', () => dialog.close());
  body.querySelector('#roster-save').addEventListener('click', () => {
    const className = body.querySelector('#roster-class-name').value.trim() || '我的班级';
    const rawLines = body.querySelector('#roster-textarea').value
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean);

    const students = rawLines.map((line, index) => {
      const parts = line.split(/[\s,\t，]+/).filter(Boolean);
      const hasNo = parts.length >= 2 && /\d/.test(parts[0]);
      const no = hasNo ? parts[0] : String(index + 1).padStart(3, '0');
      const name = hasNo ? parts.slice(1).join('') : parts.join('');
      return { id: `s_${no}_${index}`, no, name };
    }).filter((item) => item.name);

    if (students.length === 0) {
      showToast('请至少保留一位同学', 'warning');
      return;
    }

    actions.updateState((draft) => {
      draft.className = className;
      draft.students = students;
    });
    dialog.close();
    showToast(`已更新花名册（${students.length} 人）`, 'success');
  });

  dialog.showModal();
}

export function renderRollCallView(container, state, actions, routeParams = {}) {
  if (routeParams.courseId) {
    selectedCourseId = routeParams.courseId;
    lastPicked = null;
  }
  if (!selectedCourseId || !state.courses.some((c) => c.id === selectedCourseId)) {
    const { current, next } = getCurrentAndNextCourse(state.courses, new Date());
    selectedCourseId = (current || next || state.courses[0])?.id || '';
  }

  const course = state.courses.find((c) => c.id === selectedCourseId) || null;
  const currentRecord = state.attendanceRecords.find((r) => r.courseId === selectedCourseId && r.date === selectedDate) || {
    statuses: {},
    pickedIds: []
  };
  const summary = summarizeAttendance(state.students, currentRecord.statuses);

  // 计算当前课程历史出勤均值
  const courseHistory = state.attendanceRecords.filter((r) => r.courseId === selectedCourseId);
  const historyAvgRate = courseHistory.length > 0
    ? Math.round(
      (courseHistory.reduce((sum, r) => sum + summarizeAttendance(state.students, r.statuses).attendanceRate, 0) / courseHistory.length) * 10
    ) / 10
    : 0;

  container.innerHTML = `
    <div class="view-stack">
      <section class="card rollcall-sticky-bar">
        <div class="card-header" style="margin-bottom: 4px;">
          <div>
            <h2 class="card-title">线下快速点名</h2>
            <p class="card-sub">单手点选状态，实时统计并导出 Excel / 群通报</p>
          </div>
          <div class="row-actions">
            <button class="btn btn-sm" id="rc-ocr-roster" type="button">图片识名单</button>
            <button class="btn btn-sm" id="rc-manage-roster" type="button">花名册 (${state.students.length})</button>
          </div>
        </div>

        <div class="grid-2" style="gap: 10px;">
          <div class="field">
            <label for="rc-course-select">点名课程</label>
            <select class="select" id="rc-course-select">
              ${state.courses.map((c) => `<option value="${escapeHtml(c.id)}" ${c.id === selectedCourseId ? 'selected' : ''}>${escapeHtml(c.name)}（${escapeHtml(c.startTime)}）</option>`).join('')}
            </select>
          </div>
          <div class="field">
            <label for="rc-date-input">考勤日期</label>
            <input class="input" id="rc-date-input" type="date" value="${escapeHtml(selectedDate)}">
          </div>
        </div>

        <div class="rollcall-summary">
          <div class="summary-pill"><strong style="color:var(--present)">${summary.present}</strong>出勤</div>
          <div class="summary-pill"><strong style="color:var(--late)">${summary.late}</strong>迟到</div>
          <div class="summary-pill"><strong style="color:var(--leave)">${summary.leave}</strong>请假</div>
          <div class="summary-pill"><strong style="color:var(--absent)">${summary.absent}</strong>缺勤</div>
        </div>

        <div class="row-actions">
          <button class="btn btn-primary" id="rc-mark-all-present" type="button">全员标到</button>
          <button class="btn" id="rc-pick-one" type="button">加权抽点</button>
          <select class="select" id="rc-strategy-select" style="width:auto;min-width:170px;">
            ${Object.entries(PICK_STRATEGIES).map(([key, label]) => `<option value="${key}" ${key === selectedStrategy ? 'selected' : ''}>${escapeHtml(label.split('（')[0])}</option>`).join('')}
          </select>
          <button class="btn" id="rc-copy-report" type="button">复制通报</button>
          <button class="btn btn-primary" id="rc-export-xlsx" type="button">导出 Excel (.xlsx)</button>
          <button class="btn" id="rc-export-csv" type="button">导出 CSV</button>
        </div>

        ${lastPicked ? `
          <div class="picked-banner">
            <div>
              <div style="font-size:12px;color:var(--text-muted);">抽中同学（权重 ${lastPicked.weight}）</div>
              <div style="font-size:17px;font-weight:800;">${escapeHtml(lastPicked.student.name)} <span class="student-no">${escapeHtml(lastPicked.student.no)}</span></div>
              <div style="font-size:12px;color:var(--text-muted);">解释：${escapeHtml(lastPicked.reason)}</div>
            </div>
            <button class="btn btn-sm" id="rc-reset-picked" type="button">重置本节抽点池</button>
          </div>
        ` : ''}
      </section>

      <section class="student-list">
        ${state.students.map((student) => {
          const currentStatus = currentRecord.statuses[student.id] || '';
          const showReviewBtn = currentStatus === 'absent' || currentStatus === 'leave';
          return `
            <div class="student-row">
              <div class="student-meta">
                <div>
                  <div class="student-name">${escapeHtml(student.name)}</div>
                  <div class="student-no">${escapeHtml(student.no)} ${currentRecord.pickedIds.includes(student.id) ? '· <span class="badge badge-leave">已抽点</span>' : ''}</div>
                </div>
                ${showReviewBtn ? `<button class="btn btn-sm" data-add-review-student="${escapeHtml(student.id)}" type="button">+ 补学任务</button>` : ''}
              </div>
              <div class="status-group" role="group" aria-label="${escapeHtml(student.name)}考勤状态">
                ${Object.entries(ATTENDANCE_STATUS).map(([key, label]) => `
                  <button
                    class="status-btn ${currentStatus === key ? `active-${key}` : ''}"
                    data-student-id="${escapeHtml(student.id)}"
                    data-status="${key}"
                    type="button"
                  >${label}</button>
                `).join('')}
              </div>
            </div>
          `;
        }).join('')}
      </section>

      <section class="card">
        <div class="card-header" style="margin-bottom: 0;">
          <div>
            <h3 class="card-title" style="font-size:15px;">本课出勤概览</h3>
            <p class="card-sub">本次出勤率 <strong>${summary.attendanceRate}%</strong>（待标 ${summary.unmarked} 人） · 历史 ${courseHistory.length} 次平均 <strong>${historyAvgRate}%</strong></p>
          </div>
        </div>
      </section>
    </div>
  `;

  container.querySelector('#rc-course-select')?.addEventListener('change', (e) => {
    selectedCourseId = e.target.value;
    lastPicked = null;
    renderRollCallView(container, state, actions);
  });

  container.querySelector('#rc-date-input')?.addEventListener('change', (e) => {
    selectedDate = e.target.value || formatDateKey();
    lastPicked = null;
    renderRollCallView(container, state, actions);
  });

  container.querySelector('#rc-strategy-select')?.addEventListener('change', (e) => {
    selectedStrategy = e.target.value;
  });

  container.querySelector('#rc-ocr-roster')?.addEventListener('click', () => {
    openImageImportDialog({ mode: 'roster', state, actions });
  });

  container.querySelector('#rc-manage-roster')?.addEventListener('click', () => {
    openRosterDialog(state, actions);
  });

  container.querySelector('#rc-mark-all-present')?.addEventListener('click', () => {
    if (!selectedCourseId) return;
    actions.updateState((draft) => {
      const record = ensureAttendanceRecord(draft, selectedCourseId, selectedDate);
      draft.students.forEach((student) => {
        record.statuses[student.id] = 'present';
      });
    });
    showToast('已将全员标记为出勤', 'success');
  });

  container.querySelector('#rc-pick-one')?.addEventListener('click', () => {
    if (!selectedCourseId) return;
    const weights = computeStudentWeights(
      state.students,
      state.attendanceRecords,
      currentRecord.pickedIds,
      selectedStrategy
    );
    const picked = pickWeightedStudent(weights);
    if (!picked) {
      showToast('本节同学已全部抽中，请重置抽点池', 'warning');
      return;
    }
    lastPicked = picked;
    actions.updateState((draft) => {
      const record = ensureAttendanceRecord(draft, selectedCourseId, selectedDate);
      record.pickedIds.push(picked.student.id);
    });
    showToast(`抽中：${picked.student.name}`, 'info');
  });

  container.querySelector('#rc-reset-picked')?.addEventListener('click', () => {
    lastPicked = null;
    actions.updateState((draft) => {
      const record = ensureAttendanceRecord(draft, selectedCourseId, selectedDate);
      record.pickedIds = [];
    });
    showToast('已重置本节抽点池', 'success');
  });

  container.querySelector('#rc-copy-report')?.addEventListener('click', () => {
    const report = formatAttendanceReport({
      courseName: course?.name || '未选课程',
      date: selectedDate,
      students: state.students,
      statusMap: currentRecord.statuses
    });
    copyText(report, '考勤通报已复制，可直接粘贴到班级群');
  });

  container.querySelector('#rc-export-xlsx')?.addEventListener('click', () => {
    const sheets = buildAttendanceWorkbookSheets({
      course,
      date: selectedDate,
      students: state.students,
      allRecords: state.attendanceRecords
    });
    const bytes = buildXlsxWorkbook(sheets);
    const blob = new Blob([bytes], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `考勤汇总_${course?.name || 'course'}_${selectedDate}.xlsx`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    showToast('已导出 3 工作表 Excel（明细/矩阵/汇总）', 'success');
  });

  container.querySelector('#rc-export-csv')?.addEventListener('click', () => {
    const csv = exportAttendanceCsv({
      courseName: course?.name || '未选课程',
      date: selectedDate,
      students: state.students,
      statusMap: currentRecord.statuses
    });
    downloadTextFile(`考勤_${course?.name || 'course'}_${selectedDate}.csv`, csv, 'text/csv;charset=utf-8');
    showToast('CSV 已导出（含 UTF-8 BOM）', 'success');
  });

  container.querySelectorAll('.status-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const { studentId, status } = btn.dataset;
      actions.updateState((draft) => {
        const record = ensureAttendanceRecord(draft, selectedCourseId, selectedDate);
        record.statuses[studentId] = status;
      });
    });
  });

  container.querySelectorAll('[data-add-review-student]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const student = state.students.find((s) => s.id === btn.dataset.addReviewStudent);
      if (!student) return;
      const reviewItem = createReviewItem({
        courseId: selectedCourseId,
        courseName: course?.name || '未命名课程',
        topic: `${selectedDate} 课堂内容补学（${student.name}）`,
        source: '考勤补学'
      });
      actions.updateState((draft) => {
        draft.reviewItems.unshift(reviewItem);
      });
      showToast('已生成补学复习任务，可在学习页查看', 'success');
    });
  });
}
