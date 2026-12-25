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

// 学院风柔和课程配色池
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
 * 智能解析从教务系统/聊天记录粘贴的多行文本课表
 * 示例：数据结构 周一 1-2节 科教楼A302 张老师 1-16周
 */
export function parseTextSchedule(rawText) {
  const lines = String(rawText || '')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);

  const courses = [];
  for (const line of lines) {
    // 跳过表头行
    if (/^课程/.test(line) && /星期|节次|时间/.test(line)) continue;

    // 优先尝试结构化分隔（Tab / 竖线 / 多空格）
    const tokens = line.split(/\t|\||｜|\s{2,}/).map((item) => item.trim()).filter(Boolean);
    const workingText = tokens.join(' ');

    const dayMatch = workingText.match(/(?:星期|周)[一二三四五六日天1-7]/);
    const timeRangeMatch = workingText.match(/(\d{1,2}:\d{2})\s*[-~～]\s*(\d{1,2}:\d{2})/);
    const periodMatch = workingText.match(/第?\s*(\d{1,2})\s*[-~～]\s*(\d{1,2})\s*节/);
    const singlePeriodMatch = !periodMatch ? workingText.match(/第\s*(\d{1,2})\s*节/) : null;
    const weeksMatch = workingText.match(/(\d{1,2}\s*[-~～]\s*\d{1,2}\s*周)/);

    if (!dayMatch && !timeRangeMatch && !periodMatch) continue;

    const dayOfWeek = dayMatch ? parseDayOfWeek(dayMatch[0]) : 1;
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

    // 剔除已识别的时间/星期/周次片段后提取课程名、地点、教师
    const leftovers = tokens.length >= 2
      ? tokens.filter((item) => (
        !/(?:星期|周)[一二三四五六日天1-7]/.test(item)
        && !/\d{1,2}:\d{2}\s*[-~～]\s*\d{1,2}:\d{2}/.test(item)
        && !/第?\s*\d{1,2}(?:\s*[-~～]\s*\d{1,2})?\s*节/.test(item)
        && !/^\d{1,2}\s*[-~～]\s*\d{1,2}\s*周$/.test(item)
      ))
      : workingText
        .replace(/(?:星期|周)[一二三四五六日天1-7]/g, ' ')
        .replace(/\d{1,2}:\d{2}\s*[-~～]\s*\d{1,2}:\d{2}/g, ' ')
        .replace(/第?\s*\d{1,2}(?:\s*[-~～]\s*\d{1,2})?\s*节/g, ' ')
        .replace(/\d{1,2}\s*[-~～]\s*\d{1,2}\s*周/g, ' ')
        .split(/\s+/)
        .filter(Boolean);

    const name = leftovers[0] || '';
    if (!name) continue;

    let location = '';
    let teacher = '';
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
      weeks: weeksMatch ? weeksMatch[1].replace(/\s+/g, '') : '1-16'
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
