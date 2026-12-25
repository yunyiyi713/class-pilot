/**
 * 艾宾浩斯复习调度与 DDL 作业管理核心模块（纯函数、零依赖）
 */

// 艾宾浩斯复习间隔（单位：天）
export const EBBINGHAUS_INTERVALS = [1, 2, 4, 7, 15];

const MS_PER_DAY = 24 * 60 * 60 * 1000;

/**
 * 将 Date 对象或日期字符串规整为本地 YYYY-MM-DD
 */
export function formatDateKey(dateInput = new Date()) {
  if (typeof dateInput === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(dateInput)) {
    return dateInput;
  }
  const dateObj = dateInput instanceof Date ? dateInput : new Date(dateInput);
  const year = dateObj.getFullYear();
  const month = String(dateObj.getMonth() + 1).padStart(2, '0');
  const day = String(dateObj.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/**
 * 在 YYYY-MM-DD 日期上增减天数
 */
export function addDays(dateInput, days) {
  const baseKey = formatDateKey(dateInput);
  const [y, m, d] = baseKey.split('-').map(Number);
  const utcMs = Date.UTC(y, m - 1, d) + days * MS_PER_DAY;
  const nextDate = new Date(utcMs);
  const year = nextDate.getUTCFullYear();
  const month = String(nextDate.getUTCMonth() + 1).padStart(2, '0');
  const day = String(nextDate.getUTCDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/**
 * 计算两个 YYYY-MM-DD 之间的日差（toDate - fromDate）
 */
export function diffDays(fromDate, toDate) {
  const [fy, fm, fd] = formatDateKey(fromDate).split('-').map(Number);
  const [ty, tm, td] = formatDateKey(toDate).split('-').map(Number);
  return Math.round((Date.UTC(ty, tm - 1, td) - Date.UTC(fy, fm - 1, fd)) / MS_PER_DAY);
}

/**
 * 创建初始 stage=0 的艾宾浩斯复习条目
 */
export function createReviewItem({ courseId = '', courseName = '', topic = '', source = '手动添加', nowDate = new Date() }) {
  const cleanTopic = String(topic || '').trim();
  if (!cleanTopic) {
    throw new Error('复习主题不能为空');
  }
  const todayKey = formatDateKey(nowDate);
  return {
    id: `rev_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    courseId: String(courseId || ''),
    courseName: String(courseName || '通用课程'),
    topic: cleanTopic,
    source: String(source || '手动添加'),
    stage: 0,
    mastered: false,
    createdAt: todayKey,
    nextReviewDate: addDays(todayKey, EBBINGHAUS_INTERVALS[0]),
    lastReviewedAt: null
  };
}

/**
 * 推进或重置复习条目状态
 * remembered=true：进入下一间隔；超过最大阶段后标记 mastered=true
 * remembered=false：重置为 stage=0，次日重学
 */
export function advanceReviewItem(item, remembered, nowDate = new Date()) {
  const todayKey = formatDateKey(nowDate);
  if (!remembered) {
    return {
      ...item,
      stage: 0,
      mastered: false,
      lastReviewedAt: todayKey,
      nextReviewDate: addDays(todayKey, EBBINGHAUS_INTERVALS[0])
    };
  }

  const nextStage = (Number(item.stage) || 0) + 1;
  if (nextStage >= EBBINGHAUS_INTERVALS.length) {
    return {
      ...item,
      stage: EBBINGHAUS_INTERVALS.length,
      mastered: true,
      lastReviewedAt: todayKey,
      nextReviewDate: null
    };
  }

  return {
    ...item,
    stage: nextStage,
    mastered: false,
    lastReviewedAt: todayKey,
    nextReviewDate: addDays(todayKey, EBBINGHAUS_INTERVALS[nextStage])
  };
}

/**
 * 获取今日到期及已过期的未掌握复习项（最紧急排在前面）
 */
export function getDueReviewItems(items, nowDate = new Date()) {
  const todayKey = formatDateKey(nowDate);
  return (Array.isArray(items) ? items : [])
    .filter((item) => !item.mastered && item.nextReviewDate && item.nextReviewDate <= todayKey)
    .slice()
    .sort((a, b) => a.nextReviewDate.localeCompare(b.nextReviewDate));
}

/**
 * 对 DDL 作业进行排序并标注剩余天数和紧急度
 */
export function sortDeadlines(deadlines, nowDate = new Date()) {
  const todayKey = formatDateKey(nowDate);
  return (Array.isArray(deadlines) ? deadlines : [])
    .map((item) => {
      const daysLeft = item.dueDate ? diffDays(todayKey, item.dueDate) : 999;
      let urgency = 'normal';
      if (item.completed) urgency = 'done';
      else if (daysLeft < 0) urgency = 'overdue';
      else if (daysLeft <= 2) urgency = 'urgent';

      return { ...item, daysLeft, urgency };
    })
    .sort((a, b) => {
      if (Boolean(a.completed) !== Boolean(b.completed)) {
        return a.completed ? 1 : -1;
      }
      return String(a.dueDate || '9999-12-31').localeCompare(String(b.dueDate || '9999-12-31'));
    });
}

/**
 * 一键生成班级群 DDL 作业提醒文案
 */
export function formatDeadlineNotice(deadlines, courseMap = {}, nowDate = new Date()) {
  const pending = sortDeadlines(deadlines, nowDate).filter((item) => !item.completed);
  if (pending.length === 0) {
    return '【作业提醒】近期暂无待提交作业，大家注意查缺补漏！';
  }

  const lines = ['【班级作业 DDL 提醒】'];
  pending.forEach((item, index) => {
    const courseName = item.courseName || courseMap[item.courseId]?.name || '综合';
    let tag = `剩 ${item.daysLeft} 天`;
    if (item.daysLeft < 0) tag = `已逾期 ${Math.abs(item.daysLeft)} 天`;
    else if (item.daysLeft === 0) tag = '今天截止';
    else if (item.daysLeft === 1) tag = '明天截止';

    lines.push(`${index + 1}. [${courseName}] ${item.title}（${item.dueDate}，${tag}）`);
  });
  lines.push('请大家合理安排时间，按时提交。');
  return lines.join('\n');
}
