/**
 * 课表协同视图：周课表可视化、手动增改删、全能导入(.ics/.csv/.json/文本)、零后端压缩链接分享
 */
import {
  COURSE_COLORS,
  getTimeRangeByPeriods,
  parseCsvSchedule,
  parseIcsSchedule,
  parseJsonSchedule,
  parseTextSchedule,
  timeToMinutes
} from '../core/scheduleParser.js';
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

let selectedDayMobile = (() => {
  const jsDay = new Date().getDay();
  return jsDay === 0 ? 7 : jsDay;
})();
let parsedPreviewCourses = [];

function openCourseEditorDialog(course, actions) {
  const dialog = document.getElementById('course-editor-dialog');
  const body = document.getElementById('course-editor-body');
  if (!dialog || !body) return;

  const isEdit = Boolean(course);
  const data = course || {
    name: '',
    teacher: '',
    location: '',
    dayOfWeek: selectedDayMobile,
    startPeriod: 1,
    endPeriod: 2,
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
          <label for="ce-weeks">周次</label>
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

export function renderScheduleView(container, state, actions) {
  const byDay = (day) => state.courses
    .filter((c) => Number(c.dayOfWeek) === day)
    .slice()
    .sort((a, b) => timeToMinutes(a.startTime) - timeToMinutes(b.startTime));

  container.innerHTML = `
    <div class="view-stack">
      <section class="card">
        <div class="card-header">
          <div>
            <h2 class="card-title">周课表（共 ${state.courses.length} 门）</h2>
            <p class="card-sub">点击任意课程可编辑或删除</p>
          </div>
          <div class="row-actions">
            <button class="btn btn-sm" id="sch-ocr-image" type="button">图片识课表</button>
            <button class="btn btn-primary btn-sm" id="sch-add-course" type="button">+ 新增课程</button>
            <button class="btn btn-sm" id="sch-share-link" type="button">生成分享链接</button>
          </div>
        </div>

        <div id="sch-share-result" style="display:none;margin-bottom:12px;"></div>

        <div class="day-tabs" aria-label="移动端星期切换">
          ${WEEKDAYS.map((w) => `
            <button class="day-tab ${selectedDayMobile === w.day ? 'active' : ''}" data-day-tab="${w.day}" type="button">${w.label}</button>
          `).join('')}
        </div>

        <div class="timetable-wrap" style="margin-top: 12px;">
          <div class="timetable-grid">
            ${WEEKDAYS.map((w) => {
              const items = byDay(w.day);
              return `
                <div class="timetable-col">
                  <div class="timetable-col-head">${w.label}</div>
                  ${items.length === 0
                    ? `<div class="empty-state" style="padding:12px 4px;font-size:12px;">无课</div>`
                    : items.map((course) => `
                      <button class="course-chip" style="border-left-color:${escapeHtml(course.color || '#2563eb')}" data-edit-course="${escapeHtml(course.id)}" type="button">
                        <strong>${escapeHtml(course.name)}</strong>
                        <span>${escapeHtml(course.startTime)}–${escapeHtml(course.endTime)}</span>
                        <span>${escapeHtml(course.location || '待定教室')}</span>
                      </button>
                    `).join('')}
                </div>
              `;
            }).join('')}
          </div>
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

  container.querySelector('#sch-ocr-image')?.addEventListener('click', () => {
    openImageImportDialog({ mode: 'schedule', state, actions });
  });

  container.querySelector('#sch-ocr-image-alt')?.addEventListener('click', () => {
    openImageImportDialog({ mode: 'schedule', state, actions });
  });

  container.querySelector('#sch-add-course')?.addEventListener('click', () => {
    openCourseEditorDialog(null, actions);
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
