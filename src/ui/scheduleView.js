/**
 * 课表协同视图：上午/下午/晚上经典时间轴矩阵、周次与单双周过滤、高清课表图导出、全能导入与零后端压缩链接分享
 */
import {
  COURSE_COLORS,
  buildTimetableMatrix,
  getTimeRangeByPeriods,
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

const WEEKDAYS = [
  { day: 1, label: '周一' },
  { day: 2, label: '周二' },
  { day: 3, label: '周三' },
  { day: 4, label: '周四' },
  { day: 5, label: '周五' },
  { day: 6, label: '周六' },
  { day: 7, label: '周日' }
];

const todayWeekday = (() => {
  const jsDay = new Date().getDay();
  return jsDay === 0 ? 7 : jsDay;
})();

let selectedDayMobile = todayWeekday;
let showMatrixOnMobile = false;
let parsedPreviewCourses = [];

function openCourseEditorDialog(course, actions, preset = null) {
  const dialog = document.getElementById('course-editor-dialog');
  const body = document.getElementById('course-editor-body');
  if (!dialog || !body) return;

  const isEdit = Boolean(course);
  const startP = Number(preset?.startPeriod) || 1;
  const endP = Math.min(12, Math.max(startP, Number(preset?.endPeriod) || startP + 1));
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
    <h3 style="margin:0 0 12px;">${isEdit ? '编辑课程' : '新增课程'}</h3>
    <form id="course-edit-form" class="view-stack" style="gap: 10px;">
      <div class="field">
        <label for="ce-name">课程名称</label>
        <input class="input" id="ce-name" required value="${escapeHtml(data.name)}" placeholder="例如：计算机组成原理">
      </div>
      <div class="grid-2" style="gap: 10px;">
        <div class="field">
          <label for="ce-day">星期</label>
          <select class="select" id="ce-day">
            ${WEEKDAYS.map((w) => `<option value="${w.day}" ${Number(data.dayOfWeek) === w.day ? 'selected' : ''}>${w.label}</option>`).join('')}
          </select>
        </div>
        <div class="field">
          <label for="ce-weeks">周次（支持 1-16(单) / 2-16(双)）</label>
          <input class="input" id="ce-weeks" value="${escapeHtml(data.weeks || '1-16')}" placeholder="1-16">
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
          <input class="input" id="ce-location" value="${escapeHtml(data.location || '')}" placeholder="科教楼A302">
        </div>
        <div class="field">
          <label for="ce-teacher">授课教师</label>
          <input class="input" id="ce-teacher" value="${escapeHtml(data.teacher || '')}" placeholder="张老师">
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

  body.querySelector('#ce-cancel').addEventListener('click', () => dialog.close());
  body.querySelector('#ce-delete')?.addEventListener('click', () => {
    actions.updateState((draft) => {
      draft.courses = draft.courses.filter((c) => c.id !== course.id);
    });
    dialog.close();
    showToast('已删除课程', 'success');
  });

  body.querySelector('#course-edit-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const name = body.querySelector('#ce-name').value.trim();
    if (!name) return;
    const dayOfWeek = Number(body.querySelector('#ce-day').value);
    const startPeriod = Number(body.querySelector('#ce-start-p').value);
    const endPeriod = Math.max(startPeriod, Number(body.querySelector('#ce-end-p').value));
    const range = getTimeRangeByPeriods(startPeriod, endPeriod);
    const updated = {
      id: isEdit ? course.id : `c_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      name,
      dayOfWeek,
      ...range,
      location: body.querySelector('#ce-location').value.trim(),
      teacher: body.querySelector('#ce-teacher').value.trim(),
      weeks: body.querySelector('#ce-weeks').value.trim() || '1-16',
      color: isEdit ? course.color : COURSE_COLORS[Math.floor(Math.random() * COURSE_COLORS.length)]
    };

    actions.updateState((draft) => {
      if (isEdit) {
        draft.courses = draft.courses.map((c) => (c.id === course.id ? updated : c));
      } else {
        draft.courses.push(updated);
      }
    });
    dialog.close();
    showToast(isEdit ? '课程已更新' : '已添加新课程', 'success');
  });

  dialog.showModal();
}

function renderMatrixHtml(matrix) {
  return `
    <div class="timetable-matrix">
      <div class="timetable-matrix-head">
        <div class="timetable-head-time">节次</div>
        ${WEEKDAYS.map((w) => `
          <div class="timetable-head-day ${w.day === todayWeekday ? 'timetable-today-col' : ''}">
            <span>${w.label}</span>
            ${w.day === todayWeekday ? '<span class="today-dot">今</span>' : ''}
          </div>
        `).join('')}
      </div>

      ${matrix.sections.map((section) => `
        <div class="timetable-section-band section-${section.key}">
          <div class="section-band-title">
            <span class="section-pill section-pill-${section.key}">${section.label}</span>
            <strong>${section.periodLabel}</strong>
            <span class="section-band-time">${section.timeLabel}</span>
          </div>
          <span class="section-band-count">${section.hasCourses ? `${section.items.length} 节课程` : '本时段暂无排课'}</span>
        </div>

        <div class="timetable-section-grid">
          ${section.periods.map((slot, rIdx) => `
            <div class="timetable-period-cell" style="grid-column: 1; grid-row: ${rIdx + 1};">
              <strong>第${slot.period}节</strong>
              <span>${slot.start}</span>
              <span>${slot.end}</span>
            </div>
            ${WEEKDAYS.map((w) => {
              const occupied = section.occupiedKeys.has(`${w.day}-${slot.period}`);
              if (occupied) return '';
              return `<button
                class="timetable-empty-cell ${w.day === todayWeekday ? 'timetable-today-cell' : ''}"
                style="grid-column: ${w.day + 1}; grid-row: ${rIdx + 1};"
                data-add-slot-day="${w.day}"
                data-add-slot-period="${slot.period}"
                type="button"
                title="点击在${w.label}第${slot.period}节新增课程"
                aria-label="在${w.label}第${slot.period}节新增课程"
              >+</button>`;
            }).join('')}
          `).join('')}

          ${section.items.map((item) => {
            const { course, dayOfWeek, rowStart, rowSpan } = item;
            const color = escapeHtml(course.color || '#2563eb');
            return `
              <button
                class="matrix-course-card"
                style="grid-column: ${dayOfWeek + 1}; grid-row: ${rowStart} / span ${rowSpan}; --course-color: ${color};"
                data-edit-course="${escapeHtml(course.id)}"
                type="button"
              >
                <strong class="matrix-course-name">${escapeHtml(course.name)}</strong>
                <span class="matrix-course-meta">${escapeHtml(course.location || '待定教室')}</span>
                <span class="matrix-course-meta">${escapeHtml(course.startTime)}–${escapeHtml(course.endTime)}</span>
                <span class="matrix-course-weeks">${escapeHtml(course.weeks || '1-16')}</span>
              </button>
            `;
          }).join('')}
        </div>

        ${section.breakAfter ? `<div class="timetable-break-band">${section.breakAfter}</div>` : ''}
      `).join('')}
    </div>
  `;
}

function renderMobileDayHtml(matrix, dayOfWeek) {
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
              : dayItems.map(({ course }) => `
                <button class="course-chip mobile-course-chip" style="border-left-color:${escapeHtml(course.color || '#2563eb')}" data-edit-course="${escapeHtml(course.id)}" type="button">
                  <div class="mobile-course-row">
                    <strong>${escapeHtml(course.name)}</strong>
                    <span class="badge">${escapeHtml(course.weeks || '1-16')}</span>
                  </div>
                  <span>第${course.startPeriod}–${course.endPeriod}节 · ${escapeHtml(course.startTime)}–${escapeHtml(course.endTime)} · ${escapeHtml(course.location || '待定教室')}</span>
                </button>
              `).join('')}
          </div>
        `;
      }).join('')}
    </div>
  `;
}

export function renderScheduleView(container, state, actions) {
  const currentWeek = Number(state.currentWeek) || 0;
  const matrix = buildTimetableMatrix(state.courses, { currentWeek });
  const hiddenCount = state.courses.length - matrix.visibleCourses.length;
  const weekOptions = [
    `<option value="0" ${currentWeek === 0 ? 'selected' : ''}>全部周次</option>`,
    ...Array.from({ length: 20 }, (_, i) => {
      const w = i + 1;
      const parity = w % 2 === 1 ? '单周' : '双周';
      return `<option value="${w}" ${currentWeek === w ? 'selected' : ''}>第 ${w} 周（${parity}）</option>`;
    })
  ].join('');

  container.innerHTML = `
    <div class="view-stack">
      <section class="card">
        <div class="card-header">
          <div>
            <h2 class="card-title">周课表（${currentWeek > 0 ? `第 ${currentWeek} 周 · ${matrix.visibleCourses.length} 门` : `全部 · ${state.courses.length} 门`}）</h2>
            <p class="card-sub">按「上午 / 下午 / 晚上」直观分区${hiddenCount > 0 ? `，已自动隐藏 ${hiddenCount} 门非本周课程` : '，点击课程可编辑，点击空格可加课'}</p>
          </div>
          <div class="row-actions">
            <div class="week-switcher" aria-label="周次切换">
              <button class="btn btn-sm" id="sch-week-prev" type="button" title="上一周">‹</button>
              <select class="select week-select" id="sch-week-select" aria-label="选择周次">${weekOptions}</select>
              <button class="btn btn-sm" id="sch-week-next" type="button" title="下一周">›</button>
            </div>
            <button class="btn btn-sm" id="sch-export-png" type="button">导出课表图</button>
            <button class="btn btn-sm" id="sch-ocr-image" type="button">图片识课表</button>
            <button class="btn btn-primary btn-sm" id="sch-add-course" type="button">+ 新增课程</button>
            <button class="btn btn-sm" id="sch-share-link" type="button">生成分享链接</button>
          </div>
        </div>

        <div id="sch-share-result" style="display:none;margin-bottom:12px;"></div>

        <div class="mobile-schedule-toolbar">
          <div class="day-tabs" aria-label="移动端星期切换">
            ${WEEKDAYS.map((w) => `
              <button class="day-tab ${selectedDayMobile === w.day ? 'active' : ''}" data-day-tab="${w.day}" type="button">${w.label}${w.day === todayWeekday ? '·今' : ''}</button>
            `).join('')}
          </div>
          <button class="btn btn-sm" id="sch-toggle-mobile-matrix" type="button">${showMatrixOnMobile ? '切回单日分段' : '看完整周矩阵'}</button>
        </div>

        <div class="schedule-mobile-only ${showMatrixOnMobile ? 'is-hidden' : ''}">
          ${renderMobileDayHtml(matrix, selectedDayMobile)}
        </div>

        <div class="timetable-wrap schedule-desktop-matrix ${showMatrixOnMobile ? 'is-forced-visible' : ''}" style="margin-top: 12px;">
          ${renderMatrixHtml(matrix)}
        </div>
      </section>

      <div class="grid-2">
        <section class="card">
          <div class="card-header">
            <div>
              <h2 class="card-title">全能导入课表</h2>
              <p class="card-sub">支持上传 .ics / .csv / .json，或粘贴教务文本</p>
            </div>
          </div>

          <div class="view-stack" style="gap: 10px;">
            <div class="field">
              <label for="sch-file-input">从文件导入</label>
              <input class="input" id="sch-file-input" type="file" accept=".ics,.csv,.json,.txt">
            </div>

            <div class="field">
              <label for="sch-paste-text">或粘贴教务文本（每行一门课）</label>
              <textarea class="textarea" id="sch-paste-text" placeholder="数据结构 周一 1-2节 科教楼A302 张老师 1-16周&#10;计算机网络 周三 14:00-15:40 实验楼B201 李老师"></textarea>
            </div>

            <div class="row-actions">
              <button class="btn" id="sch-ocr-image-alt" type="button">拍照/截图识课表</button>
              <button class="btn" id="sch-parse-text" type="button">智能解析文本</button>
              <button class="btn btn-primary" id="sch-apply-import" type="button" ${parsedPreviewCourses.length === 0 ? 'disabled' : ''}>导入预览结果 (${parsedPreviewCourses.length})</button>
            </div>

            <div id="sch-import-preview">
              ${parsedPreviewCourses.length > 0 ? `
                <div class="muted" style="margin-bottom:6px;">已解析出 ${parsedPreviewCourses.length} 门课程，点击“导入预览结果”追加到课表：</div>
                <div class="timeline" style="max-height:180px;overflow:auto;">
                  ${parsedPreviewCourses.map((c) => `<div class="list-item"><div><div class="item-title">${escapeHtml(c.name)}</div><div class="item-meta">周${c.dayOfWeek} ${escapeHtml(c.startTime)}–${escapeHtml(c.endTime)} · ${escapeHtml(c.location || '待定')}</div></div></div>`).join('')}
                </div>
              ` : ''}
            </div>
          </div>
        </section>

        <section class="card">
          <div class="card-header">
            <div>
              <h2 class="card-title">数据备份与恢复</h2>
              <p class="card-sub">所有数据均保存在浏览器本地（Local-First）</p>
            </div>
          </div>
          <div class="view-stack" style="gap: 10px;">
            <button class="btn" id="sch-export-backup" type="button">导出完整 JSON 备份</button>
            <label class="btn" for="sch-import-backup" style="margin:0;">
              导入 JSON 备份文件
              <input id="sch-import-backup" type="file" accept=".json" style="display:none;">
            </label>
            <button class="btn btn-danger" id="sch-reset-demo" type="button">重置为软工示例数据</button>
            <p class="muted" style="margin:4px 0 0;">零后端分享原理：使用浏览器原生 <code>CompressionStream('deflate-raw')</code> 将课表与 DDL 压缩后编码进 URL <code>#share=...</code>，发到班级群即可一键导入。</p>
          </div>
        </section>
      </div>
    </div>
  `;

  container.querySelector('#sch-week-select')?.addEventListener('change', (e) => {
    const nextWeek = Number(e.target.value) || 0;
    actions.updateState((draft) => {
      draft.currentWeek = nextWeek;
    });
  });

  container.querySelector('#sch-week-prev')?.addEventListener('click', () => {
    const nextWeek = currentWeek <= 1 ? 0 : currentWeek - 1;
    actions.updateState((draft) => {
      draft.currentWeek = nextWeek;
    });
  });

  container.querySelector('#sch-week-next')?.addEventListener('click', () => {
    const nextWeek = currentWeek >= 20 ? 20 : currentWeek + 1;
    actions.updateState((draft) => {
      draft.currentWeek = nextWeek;
    });
  });

  container.querySelector('#sch-export-png')?.addEventListener('click', () => {
    try {
      const { fileName } = downloadSchedulePosterPng(state.courses, {
        className: state.className || 'ClassPilot',
        currentWeek,
        theme: state.theme
      });
      showToast(`已生成高清课表图：${fileName}`, 'success');
    } catch (err) {
      showToast(err.message || '导出课表图失败', 'error');
    }
  });

  container.querySelector('#sch-toggle-mobile-matrix')?.addEventListener('click', () => {
    showMatrixOnMobile = !showMatrixOnMobile;
    renderScheduleView(container, state, actions);
  });

  container.querySelector('#sch-ocr-image')?.addEventListener('click', () => {
    openImageImportDialog({ mode: 'schedule', state, actions });
  });

  container.querySelector('#sch-ocr-image-alt')?.addEventListener('click', () => {
    openImageImportDialog({ mode: 'schedule', state, actions });
  });

  container.querySelector('#sch-add-course')?.addEventListener('click', () => {
    openCourseEditorDialog(null, actions);
  });

  container.querySelectorAll('[data-add-slot-day]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const dayOfWeek = Number(btn.dataset.addSlotDay);
      const startPeriod = Number(btn.dataset.addSlotPeriod) || 1;
      const endPeriod = Math.min(12, startPeriod + 1);
      openCourseEditorDialog(null, actions, { dayOfWeek, startPeriod, endPeriod });
    });
  });

  container.querySelectorAll('[data-edit-course]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const course = state.courses.find((c) => c.id === btn.dataset.editCourse);
      if (course) openCourseEditorDialog(course, actions);
    });
  });

  container.querySelectorAll('[data-day-tab]').forEach((btn) => {
    btn.addEventListener('click', () => {
      selectedDayMobile = Number(btn.dataset.dayTab);
      renderScheduleView(container, state, actions);
    });
  });

  container.querySelector('#sch-share-link')?.addEventListener('click', async () => {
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
      showToast('未识别出课程，请包含“课程名 星期 节次/时间”', 'warning');
    } else {
      showToast(`已识别 ${parsedPreviewCourses.length} 门课程`, 'success');
    }
    renderScheduleView(container, state, actions);
  });

  container.querySelector('#sch-apply-import')?.addEventListener('click', () => {
    if (parsedPreviewCourses.length === 0) return;
    const count = parsedPreviewCourses.length;
    actions.updateState((draft) => {
      draft.courses.push(...parsedPreviewCourses.map((c, idx) => ({
        ...c,
        id: `imp_${Date.now()}_${idx}`
      })));
    });
    parsedPreviewCourses = [];
    showToast(`已导入 ${count} 门课程`, 'success');
  });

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
    showToast('已重置为软工示例数据', 'info');
  });
}
