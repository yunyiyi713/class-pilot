/**
 * 极简手机签到表视图：单手秒点状态胶囊（到/迟/假/缺）、状态筛选、可解释加权抽点、覆盖/追加花名册与 Excel 导出
 */
import {
  ATTENDANCE_STATUS,
  PICK_STRATEGIES,
  buildAttendanceWorkbookSheets,
  summarizeAttendance,
  computeStudentWeights,
  pickWeightedStudent,
  formatAttendanceReport,
  exportAttendanceCsv,
  parseStudentRosterText
} from '../core/attendanceEngine.js';
import { buildXlsxWorkbook } from '../core/xlsxBuilder.js';
import { getCurrentAndNextCourse } from '../core/scheduleParser.js';
import { createReviewItem, formatDateKey } from '../core/studyEngine.js';
import { openImageImportDialog } from './imageImportModal.js';
import { copyText, downloadTextFile, escapeHtml, showToast } from './toast.js';

let selectedCourseId = '';
let selectedDate = formatDateKey();
let selectedStrategy = 'balanced';
let activeStatusFilter = 'all';
let lastPicked = null;

// 手机单手签到表使用的单字状态标签
const SHORT_STATUS_LABELS = {
  present: '到',
  late: '迟',
  leave: '假',
  absent: '缺'
};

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

  const isDemoRoster = Boolean(state.isDemoRoster);
  const currentLines = state.students.map((s) => `${s.no} ${s.name}`).join('\n');
  const initialText = isDemoRoster ? '' : currentLines;

  body.innerHTML = `
    <div class="sheet-head">
      <div>
        <div class="sheet-title">管理班级花名册</div>
        <div class="sheet-sub">每行一位同学，支持学号+姓名、纯姓名或 Excel 粘贴</div>
      </div>
      <button class="sheet-close-btn" id="roster-close-x" type="button" aria-label="关闭">✕</button>
    </div>
    <div class="field" style="margin-bottom:10px;">
      <label for="roster-class-name">班级名称</label>
      <input class="input" id="roster-class-name" type="text" value="${escapeHtml(state.className || '')}" placeholder="如：软工26-1班">
    </div>
    <div class="field" style="margin-bottom:14px;">
      <div class="row-actions" style="justify-content:space-between;align-items:center;">
        <label for="roster-textarea">学生列表（当前 ${state.students.length} 人${isDemoRoster ? ' · 演示预设' : ''}）</label>
        <div class="row-actions" style="gap:6px;">
          ${state.students.length > 0 ? `<button class="btn btn-sm" id="roster-load-current" type="button">填入当前名单</button>` : ''}
          <button class="btn btn-sm" id="roster-clear-input" type="button">清空输入框</button>
        </div>
      </div>
      <textarea class="textarea" id="roster-textarea" style="min-height: 180px;" placeholder="直接粘贴班级花名册，每行一位同学，支持学号+姓名、纯姓名或表格复制内容…">${escapeHtml(initialText)}</textarea>
    </div>
    <div class="row-actions" style="justify-content:flex-end;flex-wrap:wrap;gap:8px;">
      <button class="btn btn-sm" id="roster-cancel" type="button">取消</button>
      <button class="btn btn-sm ${isDemoRoster ? '' : 'btn-primary'}" id="roster-append" type="button">追加到现有名单</button>
      <button class="btn btn-sm ${isDemoRoster ? 'btn-primary' : ''}" id="roster-replace" type="button">覆盖替换名单（清预设）</button>
    </div>
  `;

  const textarea = body.querySelector('#roster-textarea');
  body.querySelector('#roster-cancel').addEventListener('click', () => dialog.close());
  body.querySelector('#roster-close-x')?.addEventListener('click', () => dialog.close());
  body.querySelector('#roster-clear-input')?.addEventListener('click', () => {
    if (textarea) {
      textarea.value = '';
      textarea.focus();
    }
  });
  body.querySelector('#roster-load-current')?.addEventListener('click', () => {
    if (textarea) textarea.value = currentLines;
  });

  function parseRosterFromTextarea() {
    const rawText = textarea?.value || '';
    const parsed = parseStudentRosterText(rawText);
    if (parsed.length > 0) {
      return parsed.map((item, index) => ({
        id: `s_${Date.now()}_${index}`,
        no: item.no || String(index + 1).padStart(3, '0'),
        name: item.name
      }));
    }
    return [];
  }

  body.querySelector('#roster-append')?.addEventListener('click', () => {
    const className = body.querySelector('#roster-class-name').value.trim() || '我的班级';
    const incoming = parseRosterFromTextarea();
    if (incoming.length === 0) {
      showToast('未识别到有效姓名，请先粘贴花名册', 'warning');
      return;
    }

    let addedCount = 0;
    actions.updateState((draft) => {
      draft.className = className;
      const existingKeys = new Set(draft.students.map((s) => `${String(s.no || '').trim()}|${String(s.name || '').trim()}`));
      const existingNames = new Set(draft.students.map((s) => String(s.name || '').trim()));
      const toAdd = incoming.filter((item) => {
        const key = `${item.no}|${item.name}`;
        if (existingKeys.has(key) || (item.no.length <= 3 && existingNames.has(item.name))) {
          return false;
        }
        existingKeys.add(key);
        existingNames.add(item.name);
        return true;
      });
      addedCount = toAdd.length;
      draft.students = [...draft.students, ...toAdd];
      draft.isDemoRoster = false;
    });
    dialog.close();
    showToast(`已追加 ${addedCount} 位同学（自动去重）`, 'success');
  });

  body.querySelector('#roster-replace')?.addEventListener('click', () => {
    const className = body.querySelector('#roster-class-name').value.trim() || '我的班级';
    const students = parseRosterFromTextarea();
    if (students.length === 0) {
      showToast('请至少输入一位同学再覆盖替换', 'warning');
      return;
    }

    actions.updateState((draft) => {
      draft.className = className;
      draft.students = students;
      draft.isDemoRoster = false;
    });
    activeStatusFilter = 'all';
    dialog.close();
    showToast(`已覆盖替换为 ${students.length} 位同学`, 'success');
  });

  dialog.showModal();
}

function openRollCallMoreSheet(state, actions, course, currentRecord) {
  const dialog = document.getElementById('rollcall-more-dialog');
  const body = document.getElementById('rollcall-more-body');
  if (!dialog || !body) return;

  body.innerHTML = `
    <div class="sheet-head">
      <div>
        <div class="sheet-title">签到更多工具</div>
        <div class="sheet-sub">${escapeHtml(course?.name || '当前课程')} · ${escapeHtml(selectedDate)}</div>
      </div>
      <button class="sheet-close-btn" id="rc-more-close" type="button" aria-label="关闭">✕</button>
    </div>

    <div class="sheet-info-block">
      <div class="sheet-kv">
        <span>抽点权重策略</span>
        <select class="select" id="rc-strategy-select" style="width:auto;min-height:34px;padding:4px 10px;font-size:13px;">
          ${Object.entries(PICK_STRATEGIES).map(([key, label]) => `<option value="${key}" ${key === selectedStrategy ? 'selected' : ''}>${escapeHtml(label.split('（')[0])}</option>`).join('')}
        </select>
      </div>
    </div>

    <div class="view-stack" style="gap:10px;">
      <button class="sheet-list-btn" id="rc-ocr-roster" type="button">
        <span>
          <strong>图片识别花名册</strong>
          <small>上传名单截图或拍照，支持覆盖/追加导入</small>
        </span>
        <span class="sheet-chevron">›</span>
      </button>

      <button class="sheet-list-btn" id="rc-copy-report" type="button">
        <span>
          <strong>复制考勤群通报</strong>
          <small>自动统计实到、迟到、请假、缺勤名单</small>
        </span>
        <span class="sheet-chevron">›</span>
      </button>

      <button class="sheet-list-btn" id="rc-export-csv" type="button">
        <span>
          <strong>导出 CSV 表格</strong>
          <small>含 UTF-8 BOM，WPS/Excel 打开不乱码</small>
        </span>
        <span class="sheet-chevron">›</span>
      </button>

      <button class="sheet-list-btn" id="rc-reset-picked-sheet" type="button">
        <span>
          <strong>重置本节抽点池</strong>
          <small>当前已抽点 ${currentRecord.pickedIds.length} 人</small>
        </span>
        <span class="sheet-chevron">›</span>
      </button>
    </div>
  `;

  body.querySelector('#rc-more-close')?.addEventListener('click', () => dialog.close());
  body.querySelector('#rc-strategy-select')?.addEventListener('change', (e) => {
    selectedStrategy = e.target.value;
    showToast('已切换抽点权重策略', 'info');
  });
  body.querySelector('#rc-ocr-roster')?.addEventListener('click', () => {
    dialog.close();
    openImageImportDialog({ mode: 'roster', state, actions });
  });
  body.querySelector('#rc-copy-report')?.addEventListener('click', () => {
    const report = formatAttendanceReport({
      courseName: course?.name || '未选课程',
      date: selectedDate,
      students: state.students,
      statusMap: currentRecord.statuses
    });
    copyText(report, '考勤通报已复制，可直接粘贴到班级群');
    dialog.close();
  });
  body.querySelector('#rc-export-csv')?.addEventListener('click', () => {
    const csv = exportAttendanceCsv({
      courseName: course?.name || '未选课程',
      date: selectedDate,
      students: state.students,
      statusMap: currentRecord.statuses
    });
    downloadTextFile(`考勤_${course?.name || 'course'}_${selectedDate}.csv`, csv, 'text/csv;charset=utf-8');
    showToast('CSV 已导出（含 UTF-8 BOM）', 'success');
    dialog.close();
  });
  body.querySelector('#rc-reset-picked-sheet')?.addEventListener('click', () => {
    lastPicked = null;
    actions.updateState((draft) => {
      const record = ensureAttendanceRecord(draft, selectedCourseId, selectedDate);
      record.pickedIds = [];
    });
    dialog.close();
    showToast('已重置本节抽点池', 'success');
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

  // 按状态筛选学生名单
  const visibleStudents = activeStatusFilter === 'all'
    ? state.students
    : state.students.filter((student) => {
      const st = currentRecord.statuses[student.id] || 'unmarked';
      return st === activeStatusFilter;
    });

  const statItems = [
    { key: 'present', label: '出勤', count: summary.present, colorVar: 'var(--present)' },
    { key: 'late', label: '迟到', count: summary.late, colorVar: 'var(--late)' },
    { key: 'leave', label: '请假', count: summary.leave, colorVar: 'var(--leave)' },
    { key: 'absent', label: '缺勤', count: summary.absent, colorVar: 'var(--absent)' }
  ];

  container.innerHTML = `
    <div class="view-stack checkin-page">
      <header class="page-hero-head">
        <div>
          <h1 class="toolkit-title">课堂签到</h1>
          <div class="toolkit-underline" aria-hidden="true"></div>
          <div class="toolkit-eyebrow">ATTENDANCE</div>
        </div>
        <div class="page-hero-actions">
          <button class="btn btn-sm" id="rc-manage-roster" type="button">名册 (${state.students.length})</button>
          <button class="btn btn-sm" id="rc-open-more" type="button">更多</button>
        </div>
      </header>

      <section class="card checkin-control-card">
        <div class="checkin-meta-row">
          <select class="select checkin-pill-input" id="rc-course-select" aria-label="选择点名课程">
            ${state.courses.map((c) => `<option value="${escapeHtml(c.id)}" ${c.id === selectedCourseId ? 'selected' : ''}>${escapeHtml(c.name)}（${escapeHtml(c.startTime)}）</option>`).join('')}
          </select>
          <input class="input checkin-pill-input" id="rc-date-input" type="date" value="${escapeHtml(selectedDate)}" aria-label="考勤日期">
        </div>

        <div class="rollcall-summary checkin-stats" role="group" aria-label="按考勤状态筛选">
          ${statItems.map((item) => `
            <button
              type="button"
              class="summary-pill checkin-stat-pill ${activeStatusFilter === item.key ? 'is-active' : ''}"
              data-filter-status="${item.key}"
            >
              <strong style="color:${item.colorVar}">${item.count}</strong>
              <span>${item.label}</span>
            </button>
          `).join('')}
        </div>

        <div class="checkin-rate-line">
          <span>本次出勤 <strong>${summary.attendanceRate}%</strong> · 待标 ${summary.unmarked} 人</span>
          <span>历史 ${courseHistory.length} 次均值 <strong>${historyAvgRate}%</strong></span>
        </div>

        <div class="checkin-primary-actions">
          <button class="btn btn-sm btn-primary" id="rc-mark-all-present" type="button">全员标到</button>
          <button class="btn btn-sm" id="rc-pick-one" type="button">加权抽点</button>
          <button class="btn btn-sm" id="rc-export-xlsx" type="button">导出 Excel</button>
        </div>

        ${state.isDemoRoster && state.students.length > 0 ? `
          <div class="demo-preset-banner">
            <span>演示花名册（${state.students.length} 人），粘贴或识图可直接覆盖</span>
            <button class="btn btn-sm" id="rc-clear-demo-roster" type="button">清除预设</button>
          </div>
        ` : ''}

        ${lastPicked ? `
          <div class="picked-banner checkin-picked-banner">
            <div style="min-width:0;">
              <div style="font-size:11.5px;color:var(--text-muted);">抽中同学 · 权重 ${lastPicked.weight}</div>
              <div style="font-size:16px;font-weight:800;">${escapeHtml(lastPicked.student.name)} <span class="student-no">${escapeHtml(lastPicked.student.no)}</span></div>
              <div style="font-size:11.5px;color:var(--text-muted);">${escapeHtml(lastPicked.reason)}</div>
            </div>
            <button class="btn btn-sm" id="rc-reset-picked" type="button">重置池</button>
          </div>
        ` : ''}
      </section>

      ${activeStatusFilter !== 'all' ? `
        <div class="checkin-filter-tip">
          <span>当前筛选：<strong>${escapeHtml(ATTENDANCE_STATUS[activeStatusFilter] || '未标记')}</strong>（${visibleStudents.length} 人）</span>
          <button class="btn btn-sm" id="rc-clear-filter" type="button">显示全部</button>
        </div>
      ` : ''}

      <section class="checkin-sheet" aria-label="学生签到表">
        ${state.students.length === 0
          ? `<div class="empty-state" style="padding:28px 16px;">暂无点名名单，请点击右上角「名册」粘贴导入或「更多 → 图片识别」。</div>`
          : visibleStudents.length === 0
            ? `<div class="empty-state" style="padding:24px 16px;">该状态下暂无同学。</div>`
            : visibleStudents.map((student) => {
              const globalIdx = state.students.findIndex((s) => s.id === student.id) + 1;
              const currentStatus = currentRecord.statuses[student.id] || '';
              const showReviewBtn = currentStatus === 'absent' || currentStatus === 'leave';
              const isPicked = currentRecord.pickedIds.includes(student.id);

              return `
                <div class="checkin-row">
                  <div class="checkin-student-info">
                    <span class="checkin-index">${String(globalIdx).padStart(2, '0')}</span>
                    <div class="checkin-name-wrap">
                      <div class="checkin-name-line">
                        <span class="checkin-name">${escapeHtml(student.name)}</span>
                        ${isPicked ? `<span class="checkin-picked-dot" title="本节已抽点">已抽</span>` : ''}
                      </div>
                      <div class="checkin-no-line">
                        <span class="student-no">${escapeHtml(student.no)}</span>
                        ${showReviewBtn ? `<button class="checkin-review-chip" data-add-review-student="${escapeHtml(student.id)}" type="button">+ 补学</button>` : ''}
                      </div>
                    </div>
                  </div>
                  <div class="checkin-status-pills" role="group" aria-label="${escapeHtml(student.name)}签到状态">
                    ${Object.keys(ATTENDANCE_STATUS).map((key) => `
                      <button
                        class="checkin-pill ${currentStatus === key ? `active-${key}` : ''}"
                        data-student-id="${escapeHtml(student.id)}"
                        data-status="${key}"
                        type="button"
                        aria-label="${escapeHtml(ATTENDANCE_STATUS[key])}"
                      >${SHORT_STATUS_LABELS[key]}</button>
                    `).join('')}
                  </div>
                </div>
              `;
            }).join('')}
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

  container.querySelector('#rc-manage-roster')?.addEventListener('click', () => {
    openRosterDialog(state, actions);
  });

  container.querySelector('#rc-open-more')?.addEventListener('click', () => {
    openRollCallMoreSheet(state, actions, course, currentRecord);
  });

  container.querySelector('#rc-clear-filter')?.addEventListener('click', () => {
    activeStatusFilter = 'all';
    renderRollCallView(container, state, actions);
  });

  container.querySelectorAll('[data-filter-status]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const next = btn.dataset.filterStatus;
      activeStatusFilter = activeStatusFilter === next ? 'all' : next;
      renderRollCallView(container, state, actions);
    });
  });

  container.querySelector('#rc-clear-demo-roster')?.addEventListener('click', () => {
    actions.updateState((draft) => {
      draft.students = [];
      draft.isDemoRoster = false;
    });
    lastPicked = null;
    activeStatusFilter = 'all';
    showToast('已清除演示花名册，可随时粘贴或识图导入新名单', 'info');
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

  container.querySelectorAll('.checkin-pill').forEach((btn) => {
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
