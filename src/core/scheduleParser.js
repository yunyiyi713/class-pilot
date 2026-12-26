/**
 * 课表解析与时间感知调度核心模块（纯函数、零依赖）
 * 支持 .ics / .csv / 教务系统粘贴文本 / .json 四种输入格式
 */

// 默认 12 节次时间表（常见高校作息，导入后可按需调整）
export const DEFAULT_PERIOD_TIMES = [
  { period: 1, start: '08:00', end: '08:45' },
  { period: 2, start: '08:55', end: '09:40' },
  { period: 3, start: '10:00', end: '10:45' },
  { period: 4, start: '10:55', end: '11:40' },
  { period: 5, start: '14:00', end: '14:45' },
  { period: 6, start: '14:55', end: '15:40' },
  { period: 7, start: '16:00', end: '16:45' },
  { period: 8, start: '16:55', end: '17:40' },
  { period: 9, start: '19:00', end: '19:45' },
  { period: 10, start: '19:55', end: '20:40' },
  { period: 11, start: '20:50', end: '21:35' },
  { period: 12, start: '21:45', end: '22:30' }
];

// 课表三大时段分区定义
export const SCHEDULE_SECTIONS = [
  {
    key: 'morning',
    label: '上午',
    periodLabel: '1–4 节',
    startPeriod: 1,
    endPeriod: 4,
    timeLabel: '08:00–11:40',
    breakAfter: '午休时间 · 11:40 – 14:00'
  },
  {
    key: 'afternoon',
    label: '下午',
    periodLabel: '5–8 节',
    startPeriod: 5,
    endPeriod: 8,
    timeLabel: '14:00–17:40',
    breakAfter: '晚间休息 · 17:40 – 19:00'
  },
  {
    key: 'evening',
    label: '晚上',
    periodLabel: '9–12 节',
    startPeriod: 9,
    endPeriod: 12,
    timeLabel: '19:00–22:30',
    breakAfter: ''
  }
];

// 学院风柔和课程配色池（兼容旧引用）
export const COURSE_COLORS = [
  '#2563eb',
  '#0891b2',
  '#059669',
  '#7c3aed',
  '#d97706',
  '#e11d48',
  '#4f46e5',
  '#0d9488'
];

// 暖象牙风格柔和粉彩卡片色板（浅底高对比文字）
export const PASTEL_PALETTE = [
  { bg: '#e3f4f2', border: '#9fd7d1', accent: '#1e6e68', text: '#1d4d49' }, // 薄荷青
  { bg: '#fdf4dc', border: '#ecd088', accent: '#9e7414', text: '#6e510e' }, // 奶油黄
  { bg: '#e5f2fb', border: '#a3cfee', accent: '#1d5d8a', text: '#184768' }, // 天空蓝
  { bg: '#edeafb', border: '#c2b9ec', accent: '#4d3ea0', text: '#3a2e78' }, // 淡薰衣草
  { bg: '#fce9ef', border: '#eab5c6', accent: '#9e3657', text: '#73263e' }, // 樱花粉
  { bg: '#e9f4e6', border: '#b3d7ab', accent: '#336b2a', text: '#26501f' }  // 鼠尾草绿
];

const SHORT_EN_WEEKDAYS = ['', 'MON.', 'TUE.', 'WED.', 'THU.', 'FRI.', 'SAT.', 'SUN.'];
const ZH_WEEKDAYS = ['', '周一', '周二', '周三', '周四', '周五', '周六', '周日'];

function formatLocalIsoDate(dateObj) {
  const y = dateObj.getFullYear();
  const m = String(dateObj.getMonth() + 1).padStart(2, '0');
  const d = String(dateObj.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function parseLocalIsoDate(isoStr) {
  const match = String(isoStr || '').trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return null;
  const dateObj = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  dateObj.setHours(0, 0, 0, 0);
  return dateObj;
}

function findFirstMondayOfMonth(year, monthIndex) {
  const d = new Date(year, monthIndex, 1);
  d.setHours(0, 0, 0, 0);
  const jsDay = d.getDay();
  const offset = jsDay === 1 ? 0 : (jsDay === 0 ? 1 : 8 - jsDay);
  d.setDate(1 + offset);
  return d;
}

/**
 * 根据当前日期推算默认「开学第一周周一」日期（YYYY-MM-DD）
 * 8–12 月取当年 9 月第一个周一；1 月取上一年 9 月第一个周一；2–7 月取当年 3 月第一个周一
 */
export function getDefaultSemesterStartDate(nowDate = new Date()) {
  const year = nowDate.getFullYear();
  const month = nowDate.getMonth() + 1;
  if (month >= 8) {
    return formatLocalIsoDate(findFirstMondayOfMonth(year, 8));
  }
  if (month === 1) {
    return formatLocalIsoDate(findFirstMondayOfMonth(year - 1, 8));
  }
  return formatLocalIsoDate(findFirstMondayOfMonth(year, 2));
}

/**
 * 根据开学第一周周一日期与指定日期计算当前周次与单双周
 */
export function computeAcademicWeek(semesterStartDate, nowDate = new Date()) {
  const start = parseLocalIsoDate(semesterStartDate) || parseLocalIsoDate(getDefaultSemesterStartDate(nowDate));
  const today = new Date(nowDate.getFullYear(), nowDate.getMonth(), nowDate.getDate());
  today.setHours(0, 0, 0, 0);

  const diffDays = Math.floor((today.getTime() - start.getTime()) / 86400000);
  const rawWeek = Math.floor(diffDays / 7) + 1;
  const clampedWeek = Math.min(20, Math.max(1, rawWeek));
  const isOdd = clampedWeek % 2 === 1;

  return {
    weekNumber: rawWeek,
    clampedWeek,
    parity: isOdd ? 'odd' : 'even',
    parityLabel: isOdd ? '单周' : '双周',
    isBeforeStart: rawWeek < 1,
    isAfterTerm: rawWeek > 20
  };
}

/**
 * 计算指定周次的周一至周日日期数组
 */
export function getWeekDates(semesterStartDate, weekNumber, nowDate = new Date()) {
  const start = parseLocalIsoDate(semesterStartDate) || parseLocalIsoDate(getDefaultSemesterStartDate(nowDate));
  const safeWeek = Math.min(20, Math.max(1, Number(weekNumber) || 1));
  const todayIso = formatLocalIsoDate(new Date(nowDate.getFullYear(), nowDate.getMonth(), nowDate.getDate()));
  const result = [];

  for (let day = 1; day <= 7; day += 1) {
    const d = new Date(start.getTime());
    d.setDate(start.getDate() + (safeWeek - 1) * 7 + (day - 1));
    const iso = formatLocalIsoDate(d);
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const dd = String(d.getDate()).padStart(2, '0');
    result.push({
      day,
      shortEn: SHORT_EN_WEEKDAYS[day],
      label: ZH_WEEKDAYS[day],
      mmdd: `${mm}/${dd}`,
      iso,
      isToday: iso === todayIso
    });
  }
  return result;
}

/**
 * 根据课程名稳定映射到柔和粉彩色板，避免同一门课跨天不同色
 */
export function getCoursePastelTheme(courseName) {
  const text = String(courseName || '').trim();
  if (!text) return PASTEL_PALETTE[0];
  let hash = 0;
  for (let i = 0; i < text.length; i += 1) {
    hash = (hash * 31 + text.charCodeAt(i)) >>> 0;
  }
  return PASTEL_PALETTE[hash % PASTEL_PALETTE.length];
}

const WEEKDAY_CHAR_MAP = {
  一: 1,
  二: 2,
  三: 3,
  四: 4,
  五: 5,
  六: 6,
  日: 7,
  天: 7,
  '1': 1,
  '2': 2,
  '3': 3,
  '4': 4,
  '5': 5,
  '6': 6,
  '7': 7
};

/**
 * 将 "HH:MM" 转为当天分钟数
 */
export function timeToMinutes(timeStr) {
  if (!timeStr || typeof timeStr !== 'string') return 0;
  const match = timeStr.trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!match) return 0;
  return Number(match[1]) * 60 + Number(match[2]);
}

/**
 * 根据节次范围推导默认起止时间
 */
export function getTimeRangeByPeriods(startPeriod, endPeriod) {
  const safeStart = Math.min(Math.max(Number(startPeriod) || 1, 1), DEFAULT_PERIOD_TIMES.length);
  const safeEnd = Math.min(Math.max(Number(endPeriod) || safeStart, safeStart), DEFAULT_PERIOD_TIMES.length);
  return {
    startPeriod: safeStart,
    endPeriod: safeEnd,
    startTime: DEFAULT_PERIOD_TIMES[safeStart - 1].start,
    endTime: DEFAULT_PERIOD_TIMES[safeEnd - 1].end
  };
}

/**
 * 根据起止时间反推最接近的节次范围
 */
export function inferPeriodsFromTimes(startTime, endTime) {
  const startMin = timeToMinutes(startTime);
  const endMin = timeToMinutes(endTime);
  let startPeriod = 1;
  let minStartDiff = Infinity;
  let endPeriod = 2;
  let minEndDiff = Infinity;

  for (const slot of DEFAULT_PERIOD_TIMES) {
    const startDiff = Math.abs(timeToMinutes(slot.start) - startMin);
    if (startDiff < minStartDiff) {
      minStartDiff = startDiff;
      startPeriod = slot.period;
    }
    const endDiff = Math.abs(timeToMinutes(slot.end) - endMin);
    if (endDiff < minEndDiff) {
      minEndDiff = endDiff;
      endPeriod = slot.period;
    }
  }
  if (endPeriod < startPeriod) endPeriod = startPeriod;
  return { startPeriod, endPeriod };
}

/**
 * 解析星期文本（如 "周三" / "星期五" / "3" / "Wed"）为 1..7
 */
export function parseDayOfWeek(rawDay) {
  if (typeof rawDay === 'number' && rawDay >= 1 && rawDay <= 7) return rawDay;
  const text = String(rawDay || '').trim();
  const zhMatch = text.match(/(?:星期|周)([一二三四五六日天1-7])/);
  if (zhMatch) return WEEKDAY_CHAR_MAP[zhMatch[1]] || 1;
  if (/^[1-7]$/.test(text)) return Number(text);
  const lower = text.toLowerCase();
  const enMap = { mon: 1, tue: 2, wed: 3, thu: 4, fri: 5, sat: 6, sun: 7 };
  for (const key of Object.keys(enMap)) {
    if (lower.startsWith(key)) return enMap[key];
  }
  return null;
}

/**
 * 规范化单个课程对象，补齐缺失字段
 */
export function normalizeCourse(raw, index = 0) {
  const name = String(raw?.name || '').trim();
  if (!name) return null;

  const dayOfWeek = parseDayOfWeek(raw?.dayOfWeek) || 1;
  let startPeriod = Number(raw?.startPeriod) || 0;
  let endPeriod = Number(raw?.endPeriod) || 0;
  let startTime = raw?.startTime ? String(raw.startTime).trim() : '';
  let endTime = raw?.endTime ? String(raw.endTime).trim() : '';

  if (startPeriod > 0) {
    const derived = getTimeRangeByPeriods(startPeriod, endPeriod || startPeriod);
    startPeriod = derived.startPeriod;
    endPeriod = derived.endPeriod;
    if (!startTime) startTime = derived.startTime;
    if (!endTime) endTime = derived.endTime;
  } else if (startTime && endTime) {
    const inferred = inferPeriodsFromTimes(startTime, endTime);
    startPeriod = inferred.startPeriod;
    endPeriod = inferred.endPeriod;
  } else {
    const fallback = getTimeRangeByPeriods(1, 2);
    startPeriod = fallback.startPeriod;
    endPeriod = fallback.endPeriod;
    startTime = fallback.startTime;
    endTime = fallback.endTime;
  }

  return {
    id: String(raw?.id || `course_${dayOfWeek}_${startPeriod}_${index}_${name}`).replace(/\s+/g, '_'),
    name,
    teacher: String(raw?.teacher || '').trim(),
    location: String(raw?.location || '').trim(),
    dayOfWeek,
    startPeriod,
    endPeriod,
    startTime,
    endTime,
    weeks: String(raw?.weeks || '1-16').trim(),
    color: raw?.color || COURSE_COLORS[index % COURSE_COLORS.length]
  };
}

/**
 * 解除 iCalendar 文本折行并转义常见字符
 */
function unfoldIcsText(raw) {
  return String(raw || '').replace(/\r?\n[ \t]/g, '');
}

function unescapeIcsValue(value) {
  return String(value || '')
    .replace(/\\n/gi, '\n')
    .replace(/\\,/g, ',')
    .replace(/\\;/g, ';')
    .replace(/\\\\/g, '\\')
    .trim();
}

/**
 * 解析 iCalendar 时间戳（如 20261012T080000 或 20261012T000000Z）
 */
function parseIcsDateTime(value) {
  const match = String(value || '').match(/^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})?(Z)?)?/);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]) - 1;
  const day = Number(match[3]);
  const hour = Number(match[4] || 8);
  const minute = Number(match[5] || 0);
  const dateObj = match[7] === 'Z'
    ? new Date(Date.UTC(year, month, day, hour, minute))
    : new Date(year, month, day, hour, minute);

  const jsDay = dateObj.getDay();
  const dayOfWeek = jsDay === 0 ? 7 : jsDay;
  const hh = String(dateObj.getHours()).padStart(2, '0');
  const mm = String(dateObj.getMinutes()).padStart(2, '0');
  return { dayOfWeek, time: `${hh}:${mm}` };
}

/**
 * 解析 .ics 日历课表文本
 */
export function parseIcsSchedule(icsText) {
  const unfolded = unfoldIcsText(icsText);
  const blocks = unfolded.match(/BEGIN:VEVENT[\s\S]*?END:VEVENT/gi) || [];
  const courses = [];
  const dedupeKeys = new Set();

  blocks.forEach((block) => {
    const lines = block.split(/\r?\n/);
    let summary = '';
    let location = '';
    let description = '';
    let dtStart = '';
    let dtEnd = '';

    for (const line of lines) {
      const colonIdx = line.indexOf(':');
      if (colonIdx === -1) continue;
      const propKey = line.slice(0, colonIdx).split(';')[0].toUpperCase();
      const propValue = unescapeIcsValue(line.slice(colonIdx + 1));
      if (propKey === 'SUMMARY') summary = propValue;
      else if (propKey === 'LOCATION') location = propValue;
      else if (propKey === 'DESCRIPTION') description = propValue;
      else if (propKey === 'DTSTART') dtStart = propValue;
      else if (propKey === 'DTEND') dtEnd = propValue;
    }

    if (!summary || !dtStart) return;
    const startParsed = parseIcsDateTime(dtStart);
    if (!startParsed) return;
    const endParsed = dtEnd ? parseIcsDateTime(dtEnd) : null;

    // 尝试从描述中提取教师与周次
    let teacher = '';
    let weeks = '1-16';
    const teacherMatch = description.match(/(?:教师|老师|teacher)[：:\s]*([^\n,;]+)/i);
    if (teacherMatch) teacher = teacherMatch[1].trim();
    const weeksMatch = description.match(/(\d+\s*[-~～]\s*\d+\s*周|\d+\s*-\s*\d+)/);
    if (weeksMatch) weeks = weeksMatch[1].replace(/\s+/g, '');

    const startTime = startParsed.time;
    const endTime = endParsed ? endParsed.time : getTimeRangeByPeriods(inferPeriodsFromTimes(startTime, startTime).startPeriod, inferPeriodsFromTimes(startTime, startTime).startPeriod + 1).endTime;
    const dedupeKey = `${summary}|${startParsed.dayOfWeek}|${startTime}|${location}`;
    if (dedupeKeys.has(dedupeKey)) return;
    dedupeKeys.add(dedupeKey);

    const course = normalizeCourse({
      name: summary,
      teacher,
      location,
      dayOfWeek: startParsed.dayOfWeek,
      startTime,
      endTime,
      weeks
    }, courses.length);
    if (course) courses.push(course);
  });

  return courses;
}

/**
 * 解析单行 CSV/TSV（支持双引号包裹字段与转义双引号）
 */
function splitDelimitedLine(line, delimiter) {
  const result = [];
  let current = '';
  let inQuotes = false;

  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === delimiter && !inQuotes) {
      result.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  result.push(current.trim());
  return result;
}

/**
 * 解析 CSV 课表（兼容中文/英文表头及无表头固定顺序）
 */
export function parseCsvSchedule(csvText) {
  const cleaned = String(csvText || '').replace(/^\uFEFF/, '').trim();
  if (!cleaned) return [];
  const lines = cleaned.split(/\r?\n/).filter((line) => line.trim());
  if (lines.length === 0) return [];

  const delimiter = lines[0].includes('\t') ? '\t' : ',';
  const rows = lines.map((line) => splitDelimitedLine(line, delimiter));
  const firstRowJoined = rows[0].join('|').toLowerCase();
  const hasHeader = /课程|name|course|星期|day|节次|period/.test(firstRowJoined);

  const headerIndex = {};
  let dataStart = 0;
  if (hasHeader) {
    dataStart = 1;
    rows[0].forEach((col, idx) => {
      const normalized = col.toLowerCase().trim();
      if (/课程|name|course|科目/.test(normalized)) headerIndex.name = idx;
      else if (/星期|周几|day|weekday/.test(normalized)) headerIndex.day = idx;
      else if (/开始节|startperiod|start_period|起始节/.test(normalized)) headerIndex.startPeriod = idx;
      else if (/结束节|endperiod|end_period|终止节/.test(normalized)) headerIndex.endPeriod = idx;
      else if (/节次|period/.test(normalized)) headerIndex.periodRange = idx;
      else if (/开始时间|starttime|start_time/.test(normalized)) headerIndex.startTime = idx;
      else if (/结束时间|endtime|end_time/.test(normalized)) headerIndex.endTime = idx;
      else if (/地点|教室|location|room/.test(normalized)) headerIndex.location = idx;
      else if (/教师|老师|teacher/.test(normalized)) headerIndex.teacher = idx;
      else if (/周次|weeks?/.test(normalized)) headerIndex.weeks = idx;
    });
  }

  const courses = [];
  for (let i = dataStart; i < rows.length; i += 1) {
    const row = rows[i];
    if (row.length < 2) continue;

    let name = '';
    let dayRaw = '';
    let startPeriod = '';
    let endPeriod = '';
    let startTime = '';
    let endTime = '';
    let location = '';
    let teacher = '';
    let weeks = '1-16';

    if (hasHeader) {
      name = row[headerIndex.name ?? 0] || '';
      dayRaw = row[headerIndex.day ?? 1] || '';
      if (headerIndex.periodRange !== undefined) {
        const rangeMatch = (row[headerIndex.periodRange] || '').match(/(\d+)\s*[-~～]\s*(\d+)/);
        if (rangeMatch) {
          startPeriod = rangeMatch[1];
          endPeriod = rangeMatch[2];
        } else {
          startPeriod = row[headerIndex.periodRange] || '';
          endPeriod = startPeriod;
        }
      } else {
        startPeriod = row[headerIndex.startPeriod] || '';
        endPeriod = row[headerIndex.endPeriod] || startPeriod;
      }
      startTime = headerIndex.startTime !== undefined ? row[headerIndex.startTime] || '' : '';
      endTime = headerIndex.endTime !== undefined ? row[headerIndex.endTime] || '' : '';
      location = headerIndex.location !== undefined ? row[headerIndex.location] || '' : '';
      teacher = headerIndex.teacher !== undefined ? row[headerIndex.teacher] || '' : '';
      weeks = headerIndex.weeks !== undefined ? row[headerIndex.weeks] || '1-16' : '1-16';
    } else {
      // 无表头默认列顺序：课程, 星期, 开始节次, 结束节次, 地点, 教师, 周次
      [name, dayRaw, startPeriod, endPeriod, location = '', teacher = '', weeks = '1-16'] = row;
    }

    const course = normalizeCourse({
      name,
      dayOfWeek: dayRaw,
      startPeriod,
      endPeriod,
      startTime,
      endTime,
      location,
      teacher,
      weeks
    }, courses.length);
    if (course) courses.push(course);
  }

  return courses;
}

/**
 * 智能解析从教务系统/聊天记录粘贴的多行文本课表（若为 JSON 数组/对象则自动解析）
 * 示例：数据结构 周一 1-2节 科教楼A302 张老师 1-16周(单)
 */
export function parseTextSchedule(rawText) {
  const trimmedAll = String(rawText || '').trim();
  if (!trimmedAll) return [];

  // 若直接粘贴 JSON 数组或对象（如豆包/Kimi/通义识别结果），自动按 JSON 解析
  if (trimmedAll.startsWith('[') || trimmedAll.startsWith('{')) {
    try {
      return parseJsonSchedule(trimmedAll);
    } catch {
      // 不是合法 JSON 时继续按普通文本行解析
    }
  }

  const lines = trimmedAll
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);

  // 支持完整周次格式：1-16周 / 1-15(单) / 2-16双周 / 第1-8,10-16周 / 1,3,5周(单)
  const weeksPatternStr = '(?:第\\s*)?\\d{1,2}(?:\\s*[-~～]\\s*\\d{1,2})?(?:\\s*[,，、]\\s*\\d{1,2}(?:\\s*[-~～]\\s*\\d{1,2})?)*\\s*(?:周\\s*(?:[（(]?\\s*[单双]\\s*周?\\s*[)）]?)?|[（(]\\s*[单双]\\s*周?\\s*[)）]|[单双]\\s*周)';
  const weeksRegex = new RegExp(weeksPatternStr);
  const weeksTokenRegex = new RegExp(`^${weeksPatternStr}$`);
  const bareParityRangeRegex = /(\d{1,2}\s*[-~～]\s*\d{1,2})\s*[（(]?\s*([单双])\s*[)）]?/;

  const courses = [];
  let currentDayOfWeek = null;
  let inSummarySection = false;

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;

    // 命中末尾总结/备注段落后直接跳过后续行，避免误抓说明文字
    if (/^(?:总结|小结|备注|说明|提示)[：:]?/.test(line)) {
      inSummarySection = true;
      continue;
    }
    if (inSummarySection) continue;

    // 跳过表头行、总览寒暄行和空课提示行
    if (/^课程/.test(line) && /星期|节次|时间/.test(line)) continue;
    if (/(?:这是|以下|如下).*课程表|具体安排如下/.test(line)) continue;
    if (/无课程安排|全天休息|暂无课程|今日无课/.test(line)) continue;

    // 识别按星期分组的标题行（例如：周一（12/21）、## 星期二、周日：）
    const headingCandidate = line.replace(/^[\s#*·•●▪▫\-–—+]+/, '').trim();
    const hasTimeOrPeriod = /\d{1,2}:\d{2}\s*[-~～—–]\s*\d{1,2}:\d{2}/.test(headingCandidate)
      || /第?\s*\d{1,2}(?:\s*[-~～]\s*\d{1,2})?\s*节/.test(headingCandidate);
    if (!hasTimeOrPeriod) {
      const groupDayMatch = headingCandidate.match(/^(?:星期|周)([一二三四五六日天1-7])(?:\s*[（(][^）)]*[）)])?\s*[：:]?$/);
      if (groupDayMatch) {
        currentDayOfWeek = parseDayOfWeek(groupDayMatch[0]);
        continue;
      }
    }

    // 剥离行首项目符号与编号
    const cleanedLine = line
      .replace(/^[\s·•●▪▫\-–—*+]+/, '')
      .replace(/^\d+[\.、\)）]\s*/, '')
      .trim();
    if (!cleanedLine) continue;

    // 优先尝试结构化分隔（Tab / 竖线 / 多空格）
    const tokens = cleanedLine.split(/\t|\||｜|\s{2,}/).map((item) => item.trim()).filter(Boolean);
    const workingText = tokens.join(' ');

    const dayMatch = workingText.match(/(?:星期|周)[一二三四五六日天1-7]/);
    const timeRangeMatch = workingText.match(/(\d{1,2}:\d{2})\s*[-~～—–]\s*(\d{1,2}:\d{2})/);
    const periodMatch = workingText.match(/第?\s*(\d{1,2})\s*[-~～—–]\s*(\d{1,2})\s*节/);
    const singlePeriodMatch = !periodMatch ? workingText.match(/第\s*(\d{1,2})\s*节/) : null;

    // 有效课程行必须至少包含时间段或节次
    if (!timeRangeMatch && !periodMatch && !singlePeriodMatch) continue;

    // 提取显式中文标签（如「地点：敬亭学堂428」「老师：张明远」「周次：1-16周」）
    let explicitLocation = '';
    let explicitTeacher = '';
    let explicitWeeks = '';
    const locLabelMatch = workingText.match(/(?:地点|教室|上课地点|位置)\s*[：:]\s*([^，,；;|｜\t]+)/);
    if (locLabelMatch) explicitLocation = locLabelMatch[1].trim();
    const teacherLabelMatch = workingText.match(/(?:教师|老师|任课教师|授课教师)\s*[：:]\s*([^，,；;|｜\t]+)/);
    if (teacherLabelMatch) explicitTeacher = teacherLabelMatch[1].trim();
    const weeksLabelMatch = workingText.match(/(?:周次|上课周次)\s*[：:]\s*([^，,；;|｜\t]+)/);
    if (weeksLabelMatch) explicitWeeks = weeksLabelMatch[1].trim();

    // 先剔除显式标签、星期、时间与节次再抓周次，防止把 "1-2节" 或 "08:00-09:40" 误认为周次
    const textWithoutLabels = workingText
      .replace(/(?:地点|教室|上课地点|位置)\s*[：:]\s*[^，,；;|｜\t]+/g, ' ')
      .replace(/(?:教师|老师|任课教师|授课教师)\s*[：:]\s*[^，,；;|｜\t]+/g, ' ')
      .replace(/(?:周次|上课周次)\s*[：:]\s*[^，,；;|｜\t]+/g, ' ');

    const textWithoutTimeAndPeriod = textWithoutLabels
      .replace(/(?:星期|周)[一二三四五六日天1-7]/g, ' ')
      .replace(/\d{1,2}:\d{2}\s*[-~～—–]\s*\d{1,2}:\d{2}/g, ' ')
      .replace(/第?\s*\d{1,2}(?:\s*[-~～—–]\s*\d{1,2})?\s*节/g, ' ');

    const weeksSourceText = explicitWeeks || textWithoutTimeAndPeriod;
    const bareSingleOrDoubleRegex = /(?:仅\s*)?([单双])\s*周|[（(]\s*([单双])\s*周?\s*[)）]/;
    // 匹配周次时排除纯教室编号（如 A201）后面的“单周/双周”，避免误抓 01(单)
    const weeksRegex = new RegExp(`(?<![A-Za-z0-9])${weeksPatternStr}`);
    const weeksMatch = weeksSourceText.match(weeksRegex) || weeksSourceText.match(/(?<![A-Za-z0-9])(\d{1,2}\s*[-~～]\s*\d{1,2})\s*[（(]?\s*([单双])\s*[)）]?/);
    let normalizedWeeks = '1-16';
    let rawWeeksMatched = '';
    if (weeksMatch) {
      rawWeeksMatched = weeksMatch[0];
      normalizedWeeks = rawWeeksMatched
        .replace(/第/g, '')
        .replace(/[（【]/g, '(')
        .replace(/[）】]/g, ')')
        .replace(/[~～—–]/g, '-')
        .replace(/[，、]/g, ',')
        .replace(/\s+/g, '');
      // 把 "1-15单周" / "1-15单" 统一成 "1-15(单)" 规范显示
      if (/单/.test(normalizedWeeks) && !/\(单\)/.test(normalizedWeeks)) {
        normalizedWeeks = normalizedWeeks.replace(/单周?/g, '').replace(/周/g, '').replace(/[()]/g, '') + '(单)';
      } else if (/双/.test(normalizedWeeks) && !/\(双\)/.test(normalizedWeeks)) {
        normalizedWeeks = normalizedWeeks.replace(/双周?/g, '').replace(/周/g, '').replace(/[()]/g, '') + '(双)';
      }
      // 离散单周如 "16周" -> "16"，"3,5,7周" -> "3,5,7"
      if (/^\d{1,2}(?:,\d{1,2})*周$/.test(normalizedWeeks)) {
        normalizedWeeks = normalizedWeeks.replace(/周$/, '');
      }
    } else {
      const bareParityMatch = weeksSourceText.match(bareSingleOrDoubleRegex);
      if (bareParityMatch) {
        rawWeeksMatched = bareParityMatch[0];
        const parityChar = bareParityMatch[1] || bareParityMatch[2];
        normalizedWeeks = parityChar === '单' ? '1-15(单)' : '2-16(双)';
      }
    }

    const dayOfWeek = dayMatch ? parseDayOfWeek(dayMatch[0]) : (currentDayOfWeek || 1);
    let startPeriod = 0;
    let endPeriod = 0;
    let startTime = '';
    let endTime = '';

    if (periodMatch) {
      startPeriod = Number(periodMatch[1]);
      endPeriod = Number(periodMatch[2]);
    } else if (singlePeriodMatch) {
      startPeriod = Number(singlePeriodMatch[1]);
      endPeriod = startPeriod;
    }

    if (timeRangeMatch) {
      startTime = timeRangeMatch[1].padStart(5, '0');
      endTime = timeRangeMatch[2].padStart(5, '0');
    }

    const trimEdgePunct = (str) => String(str || '').replace(/^[：:，,、;；\-–—\s]+|[：:，,、;；\-–—\s]+$/g, '').trim();

    // 剔除已识别的时间/星期/节次/周次/显式标签片段后提取课程名、地点、教师
    let leftovers = [];
    if (tokens.length >= 2) {
      leftovers = tokens
        .map((item) => item
          .replace(/(?:地点|教室|上课地点|位置)\s*[：:]\s*[^，,；;|｜\t]+/g, ' ')
          .replace(/(?:教师|老师|任课教师|授课教师)\s*[：:]\s*[^，,；;|｜\t]+/g, ' ')
          .replace(/(?:周次|上课周次)\s*[：:]\s*[^，,；;|｜\t]+/g, ' ')
        )
        .filter((item) => (
          item.trim()
          && !/(?:星期|周)[一二三四五六日天1-7]/.test(item)
          && !/\d{1,2}:\d{2}\s*[-~～—–]\s*\d{1,2}:\d{2}/.test(item)
          && !/第?\s*\d{1,2}(?:\s*[-~～—–]\s*\d{1,2})?\s*节/.test(item)
          && !weeksTokenRegex.test(item.trim())
          && !(rawWeeksMatched && item.trim() === rawWeeksMatched.trim())
        ))
        .map(trimEdgePunct)
        .filter(Boolean);
    } else {
      const stripped = textWithoutTimeAndPeriod
        .replace(rawWeeksMatched || /$^/, ' ')
        .replace(/[（(]?\s*[单双]\s*周?\s*[)）]?/g, ' ');
      const commaParts = stripped.split(/[，,；;]+/).map(trimEdgePunct).filter(Boolean);
      if (commaParts.length >= 2 || /\s/.test(commaParts[0] || '') && !explicitLocation) {
        leftovers = commaParts.length >= 2
          ? commaParts
          : commaParts[0].split(/\s+/).map(trimEdgePunct).filter(Boolean);
      } else {
        leftovers = commaParts;
      }
    }

    const name = leftovers[0] || '';
    if (!name) continue;

    let location = explicitLocation;
    let teacher = explicitTeacher;
    for (let i = 1; i < leftovers.length; i += 1) {
      const part = leftovers[i];
      if (!teacher && /(?:老师|教授|讲师|博士)$/.test(part)) {
        teacher = part;
      } else if (!location) {
        location = part;
      } else if (!teacher) {
        teacher = part;
      }
    }

    const course = normalizeCourse({
      name,
      dayOfWeek,
      startPeriod,
      endPeriod,
      startTime,
      endTime,
      location,
      teacher,
      weeks: normalizedWeeks
    }, courses.length);
    if (course) courses.push(course);
  }

  return courses;
}

/**
 * 解析并规范化 JSON 课表
 */
export function parseJsonSchedule(jsonText) {
  const parsed = typeof jsonText === 'string' ? JSON.parse(jsonText) : jsonText;
  const rawList = Array.isArray(parsed) ? parsed : parsed?.courses;
  if (!Array.isArray(rawList)) {
    throw new Error('JSON 课表格式无效：需要数组或包含 courses 数组的对象');
  }
  return rawList
    .map((item, idx) => normalizeCourse(item, idx))
    .filter(Boolean);
}

/**
 * 根据节次判定所属时段（上午 / 下午 / 晚上）
 */
export function getPeriodSection(period) {
  const safePeriod = Number(period) || 1;
  if (safePeriod <= 4) return 'morning';
  if (safePeriod <= 8) return 'afternoon';
  return 'evening';
}

/**
 * 判断课程周次字符串是否包含指定周次（currentWeek <= 0 或 'all' 时不过滤）
 */
export function isCourseInWeek(weeksStr, currentWeek) {
  if (currentWeek === 'all' || currentWeek === null || currentWeek === undefined) return true;
  const targetWeek = Number(currentWeek);
  if (!Number.isFinite(targetWeek) || targetWeek <= 0) return true;

  const raw = String(weeksStr || '').trim();
  if (!raw) return true;

  // 归一化中文括号、波浪线和“第/周”文字，保留单双周标记
  const cleaned = raw
    .replace(/[（【]/g, '(')
    .replace(/[）】]/g, ')')
    .replace(/[~～—–]/g, '-')
    .replace(/，/g, ',')
    .replace(/、/g, ',')
    .replace(/第/g, '')
    .replace(/\s+/g, '');

  // 纯单周 / 双周（无数字区间）直接按目标周奇偶判定
  if (!/\d/.test(cleaned)) {
    if (/单/.test(cleaned)) return targetWeek % 2 === 1;
    if (/双/.test(cleaned)) return targetWeek % 2 === 0;
  }

  const segments = cleaned.split(',').filter(Boolean);
  let matchedAnyToken = false;

  for (const segment of segments) {
    const isOdd = /单/.test(segment);
    const isEven = /双/.test(segment);
    const rangeMatch = segment.match(/(\d{1,2})-(\d{1,2})/);
    if (rangeMatch) {
      matchedAnyToken = true;
      const start = Math.min(Number(rangeMatch[1]), Number(rangeMatch[2]));
      const end = Math.max(Number(rangeMatch[1]), Number(rangeMatch[2]));
      if (targetWeek >= start && targetWeek <= end) {
        if (isOdd && targetWeek % 2 === 0) continue;
        if (isEven && targetWeek % 2 === 1) continue;
        return true;
      }
      continue;
    }

    const singleMatch = segment.match(/(\d{1,2})/);
    if (singleMatch) {
      matchedAnyToken = true;
      if (Number(singleMatch[1]) === targetWeek) return true;
    }
  }

  // 无法识别的周次表达式默认容错放行，避免误隐藏课程
  return !matchedAnyToken;
}

/**
 * 构建上午 / 下午 / 晚上三段式课表矩阵数据结构
 */
export function buildTimetableMatrix(courses, options = {}) {
  const currentWeek = options.currentWeek ?? 0;
  const visibleCourses = (Array.isArray(courses) ? courses : [])
    .filter((course) => isCourseInWeek(course.weeks, currentWeek));

  const sections = SCHEDULE_SECTIONS.map((section) => {
    const periods = DEFAULT_PERIOD_TIMES.slice(section.startPeriod - 1, section.endPeriod);
    const items = [];

    for (const course of visibleCourses) {
      const startP = Math.max(1, Number(course.startPeriod) || 1);
      const endP = Math.max(startP, Number(course.endPeriod) || startP);
      // 跳过与本时段无交集的课程，跨时段课程按边界裁剪
      if (endP < section.startPeriod || startP > section.endPeriod) continue;
      const clippedStart = Math.max(startP, section.startPeriod);
      const clippedEnd = Math.min(endP, section.endPeriod);
      items.push({
        course,
        dayOfWeek: Math.min(7, Math.max(1, Number(course.dayOfWeek) || 1)),
        rowStart: clippedStart - section.startPeriod + 1,
        rowSpan: clippedEnd - clippedStart + 1
      });
    }

    // 占用单元格索引（day-period），用于只渲染未被课程覆盖的空位
    const occupiedKeys = new Set();
    for (const item of items) {
      for (let r = item.rowStart; r < item.rowStart + item.rowSpan; r += 1) {
        const periodNum = section.startPeriod + r - 1;
        occupiedKeys.add(`${item.dayOfWeek}-${periodNum}`);
      }
    }

    return {
      ...section,
      periods,
      items,
      occupiedKeys,
      hasCourses: items.length > 0
    };
  });

  return {
    sections,
    visibleCourses
  };
}

/**
 * 获取当前正在进行、今日下一节以及今日全部课程
 */
export function getCurrentAndNextCourse(courses, nowDate = new Date(), currentWeek = 0) {
  const jsDay = nowDate.getDay();
  const todayDayOfWeek = jsDay === 0 ? 7 : jsDay;
  const nowMinutes = nowDate.getHours() * 60 + nowDate.getMinutes();

  const todayCourses = (Array.isArray(courses) ? courses : [])
    .filter((course) => Number(course.dayOfWeek) === todayDayOfWeek && isCourseInWeek(course.weeks, currentWeek))
    .slice()
    .sort((a, b) => timeToMinutes(a.startTime) - timeToMinutes(b.startTime));

  let current = null;
  let next = null;

  for (const course of todayCourses) {
    const startMin = timeToMinutes(course.startTime);
    const endMin = timeToMinutes(course.endTime);
    if (nowMinutes >= startMin && nowMinutes < endMin) {
      current = course;
    } else if (nowMinutes < startMin && !next) {
      next = course;
    }
  }

  return {
    dayOfWeek: todayDayOfWeek,
    current,
    next,
    todayCourses
  };
}
