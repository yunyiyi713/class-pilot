import test from 'node:test';
import assert from 'node:assert/strict';
import {
  parseIcsSchedule,
  parseCsvSchedule,
  parseTextSchedule,
  getCurrentAndNextCourse,
  getPeriodSection,
  isCourseInWeek,
  buildTimetableMatrix,
  getDefaultSemesterStartDate,
  computeAcademicWeek,
  getWeekDates
} from '../src/core/scheduleParser.js';

test('parseIcsSchedule 能够解析折行 VEVENT 并去重', () => {
  const ics = [
    'BEGIN:VCALENDAR',
    'BEGIN:VEVENT',
    'SUMMARY:数据结构与算',
    ' 法',
    'LOCATION:科教楼A302',
    'DESCRIPTION:教师：张教授\\n第1-16周',
    'DTSTART:20261012T080000',
    'DTEND:20261012T094000',
    'END:VEVENT',
    'BEGIN:VEVENT',
    'SUMMARY:数据结构与算法',
    'LOCATION:科教楼A302',
    'DTSTART:20261012T080000',
    'DTEND:20261012T094000',
    'END:VEVENT',
    'END:VCALENDAR'
  ].join('\r\n');

  const courses = parseIcsSchedule(ics);
  assert.equal(courses.length, 1);
  assert.equal(courses[0].name, '数据结构与算法');
  assert.equal(courses[0].location, '科教楼A302');
  assert.equal(courses[0].teacher, '张教授');
  assert.equal(courses[0].dayOfWeek, 1);
  assert.equal(courses[0].startTime, '08:00');
  assert.equal(courses[0].endTime, '09:40');
});

test('parseCsvSchedule 支持中文表头与双引号字段', () => {
  const csv = [
    '课程,星期,节次,地点,教师',
    '"离散数学,图论",周三,3-4节,博学楼B201,李老师',
    '面向对象程序设计,周五,5-6节,实验楼C405,王教授'
  ].join('\n');

  const courses = parseCsvSchedule(csv);
  assert.equal(courses.length, 2);
  assert.equal(courses[0].name, '离散数学,图论');
  assert.equal(courses[0].dayOfWeek, 3);
  assert.equal(courses[0].startPeriod, 3);
  assert.equal(courses[0].endPeriod, 4);
  assert.equal(courses[1].dayOfWeek, 5);
  assert.equal(courses[1].teacher, '王教授');
});

test('parseTextSchedule 智能解析教务粘贴文本', () => {
  const raw = [
    '高等数学 周一 1-2节 翡翠科教楼A101 陈老师 1-16周',
    '大学英语\t周四\t14:00-15:40\t逸夫楼203\t刘老师'
  ].join('\n');

  const courses = parseTextSchedule(raw);
  assert.equal(courses.length, 2);
  assert.equal(courses[0].name, '高等数学');
  assert.equal(courses[0].dayOfWeek, 1);
  assert.equal(courses[0].startPeriod, 1);
  assert.equal(courses[0].endPeriod, 2);
  assert.equal(courses[0].location, '翡翠科教楼A101');
  assert.equal(courses[0].teacher, '陈老师');

  assert.equal(courses[1].name, '大学英语');
  assert.equal(courses[1].dayOfWeek, 4);
  assert.equal(courses[1].startTime, '14:00');
  assert.equal(courses[1].endTime, '15:40');
});

test('getCurrentAndNextCourse 在课中、课间、晚间无课三种时刻判断准确', () => {
  const courses = [
    { id: 'c1', name: '高数', dayOfWeek: 1, startTime: '08:00', endTime: '09:40' },
    { id: 'c2', name: '数据结构', dayOfWeek: 1, startTime: '10:00', endTime: '11:40' },
    { id: 'c3', name: '英语', dayOfWeek: 2, startTime: '08:00', endTime: '09:40' }
  ];

  // 2026-10-12 是周一
  const inClass = getCurrentAndNextCourse(courses, new Date(2026, 9, 12, 8, 30));
  assert.equal(inClass.current?.id, 'c1');
  assert.equal(inClass.next?.id, 'c2');
  assert.equal(inClass.todayCourses.length, 2);

  const betweenClass = getCurrentAndNextCourse(courses, new Date(2026, 9, 12, 9, 50));
  assert.equal(betweenClass.current, null);
  assert.equal(betweenClass.next?.id, 'c2');

  const night = getCurrentAndNextCourse(courses, new Date(2026, 9, 12, 21, 0));
  assert.equal(night.current, null);
  assert.equal(night.next, null);
});

test('getPeriodSection 正确区分上午、下午、晚上', () => {
  assert.equal(getPeriodSection(1), 'morning');
  assert.equal(getPeriodSection(4), 'morning');
  assert.equal(getPeriodSection(5), 'afternoon');
  assert.equal(getPeriodSection(8), 'afternoon');
  assert.equal(getPeriodSection(9), 'evening');
  assert.equal(getPeriodSection(12), 'evening');
});

test('isCourseInWeek 支持全部周、区间、单双周、离散周与容错', () => {
  assert.equal(isCourseInWeek('1-16', 0), true);
  assert.equal(isCourseInWeek('1-16(单)', 'all'), true);
  assert.equal(isCourseInWeek('1-16(单)', 3), true);
  assert.equal(isCourseInWeek('1-16(单)', 4), false);
  assert.equal(isCourseInWeek('2-16双周', 6), true);
  assert.equal(isCourseInWeek('2-16双周', 5), false);
  assert.equal(isCourseInWeek('1,3,5-8周', 7), true);
  assert.equal(isCourseInWeek('1,3,5-8周', 2), false);
  assert.equal(isCourseInWeek('第4周', 4), true);
  assert.equal(isCourseInWeek('第4周', 5), false);
  assert.equal(isCourseInWeek('每学期', 3), true);
});

test('buildTimetableMatrix 按时段分区、裁剪跨段课程并按周过滤', () => {
  const courses = [
    { id: 'c_am', name: '高数', dayOfWeek: 1, startPeriod: 1, endPeriod: 2, weeks: '1-16' },
    { id: 'c_odd', name: '单周实验', dayOfWeek: 2, startPeriod: 3, endPeriod: 4, weeks: '1-15(单)' },
    { id: 'c_cross', name: '跨段课程', dayOfWeek: 3, startPeriod: 4, endPeriod: 6, weeks: '1-16' },
    { id: 'c_pm', name: '英语', dayOfWeek: 4, startPeriod: 5, endPeriod: 6, weeks: '1-16' },
    { id: 'c_ev', name: '算法竞赛', dayOfWeek: 5, startPeriod: 9, endPeriod: 10, weeks: '2-16(双)' }
  ];

  const week3 = buildTimetableMatrix(courses, { currentWeek: 3 });
  assert.equal(week3.visibleCourses.length, 4);
  assert.equal(week3.sections[0].key, 'morning');
  assert.equal(week3.sections[1].key, 'afternoon');
  assert.equal(week3.sections[2].key, 'evening');
  assert.equal(week3.sections[2].hasCourses, false);

  // 跨段课程 4-6 节在上午裁剪为第 4 行 span 1，在下午裁剪为第 1 行 span 2
  const morningCross = week3.sections[0].items.find((i) => i.course.id === 'c_cross');
  const afternoonCross = week3.sections[1].items.find((i) => i.course.id === 'c_cross');
  assert.equal(morningCross.rowStart, 4);
  assert.equal(morningCross.rowSpan, 1);
  assert.equal(afternoonCross.rowStart, 1);
  assert.equal(afternoonCross.rowSpan, 2);

  const week4 = buildTimetableMatrix(courses, { currentWeek: 4 });
  assert.equal(week4.sections[2].hasCourses, true);
  assert.equal(week4.sections[2].items[0].course.id, 'c_ev');
});

test('getDefaultSemesterStartDate / computeAcademicWeek / getWeekDates 自动算单双周', () => {
  // 2026 年 9 月第一个周一是 2026-09-07
  assert.equal(getDefaultSemesterStartDate(new Date(2026, 11, 26)), '2026-09-07');
  // 2026-12-26 距 2026-09-07 为 110 天 -> floor(110/7)+1 = 第 16 周（双周）
  const weekInfo = computeAcademicWeek('2026-09-07', new Date(2026, 11, 26));
  assert.equal(weekInfo.clampedWeek, 16);
  assert.equal(weekInfo.parity, 'even');
  assert.equal(weekInfo.parityLabel, '双周');

  const dates = getWeekDates('2026-09-07', 16, new Date(2026, 11, 26));
  assert.equal(dates.length, 7);
  assert.equal(dates[0].shortEn, 'MON.');
  assert.equal(dates[0].mmdd, '12/21');
  assert.equal(dates[5].shortEn, 'SAT.');
  assert.equal(dates[5].mmdd, '12/26');
  assert.equal(dates[5].isToday, true);
});

test('parseTextSchedule 支持单双周后缀、离散周与 JSON 直接粘贴', () => {
  const textInput = [
    '软件测试实验 周四 3-4节 实验楼B304 林老师 1-15(单)',
    '算法竞赛实践 周二 9-10节 创新中心A201 2-16双周',
    '离散数学 周三 1-2节 科教楼A208 1-8,10-16周'
  ].join('\n');

  const parsed = parseTextSchedule(textInput);
  assert.equal(parsed.length, 3);
  assert.equal(parsed[0].weeks, '1-15(单)');
  assert.equal(parsed[0].location, '实验楼B304');
  assert.equal(parsed[0].teacher, '林老师');
  assert.equal(parsed[1].weeks, '2-16(双)');
  assert.equal(parsed[1].location, '创新中心A201');
  assert.equal(parsed[2].weeks, '1-8,10-16周');

  const jsonInput = JSON.stringify([
    { name: '高等数学 A (上)', dayOfWeek: 5, startPeriod: 1, endPeriod: 2, location: '敬亭学堂120', weeks: '1-16' }
  ]);
  const fromJson = parseTextSchedule(jsonInput);
  assert.equal(fromJson.length, 1);
  assert.equal(fromJson[0].name, '高等数学 A (上)');
  assert.equal(fromJson[0].location, '敬亭学堂120');
});

test('parseTextSchedule 准确解析按星期分组的自然语言课表并过滤总结段落', async () => {
  const { parsePastedAiOutput } = await import('../src/core/imageRecognizer.js');
  const groupedText = [
    '这是一份第16周（12月21日—12月27日）的课程表，具体安排如下：',
    '',
    '周一（12/21）',
    '· 10:00 - 11:40：军事理论，地点：敬亭学堂428',
    '· 15:50 - 18:25：思想道德与法治，地点：敬亭学堂201',
    '',
    '周二（12/22）',
    '· 10:00 - 11:40：高等数学A（上），地点：敬亭学堂120',
    '· 14:00 - 15:40：大学体育（1），地点：风雨操场',
    '· 15:50 - 17:30：军事理论，地点：敬亭学堂118',
    '',
    '周三（12/23）',
    '· 10:00 - 11:40：思想道德与法治，地点：敬亭学堂201',
    '',
    '周四（12/24）',
    '· 10:00 - 11:40：高等数学A（上），地点：敬亭学堂120',
    '· 15:50 - 17:30：通用英语（2），地点：敬亭学堂230',
    '',
    '周五（12/25）',
    '· 08:00 - 09:40：高等数学A（上），地点：敬亭学堂120',
    '· 10:00 - 11:40：军事理论，地点：敬亭学堂420',
    '',
    '周六（12/26）',
    '· 14:00 - 15:40：大学体育（1），地点：风雨操场',
    '',
    '周日（12/27）',
    '· 无课程安排',
    '',
    '总结：',
    '本周共10节课。周二课最多（3节），周三和周六各只有1节课，周日全天休息。周五有早八的高数课。'
  ].join('\n');

  const courses = parseTextSchedule(groupedText);
  assert.equal(courses.length, 11);

  const countByDay = [0, 0, 0, 0, 0, 0, 0, 0];
  courses.forEach((c) => {
    countByDay[c.dayOfWeek] += 1;
  });
  assert.deepEqual(countByDay.slice(1), [2, 3, 1, 2, 2, 1, 0]);

  assert.equal(courses[0].name, '军事理论');
  assert.equal(courses[0].dayOfWeek, 1);
  assert.equal(courses[0].startTime, '10:00');
  assert.equal(courses[0].endTime, '11:40');
  assert.equal(courses[0].location, '敬亭学堂428');

  assert.equal(courses[1].name, '思想道德与法治');
  assert.equal(courses[1].startTime, '15:50');
  assert.equal(courses[1].endTime, '18:25');
  assert.equal(courses[1].location, '敬亭学堂201');

  assert.equal(courses[8].name, '高等数学A（上）');
  assert.equal(courses[8].dayOfWeek, 5);
  assert.equal(courses[8].startTime, '08:00');
  assert.equal(courses[8].location, '敬亭学堂120');

  assert.equal(courses[10].name, '大学体育（1）');
  assert.equal(courses[10].dayOfWeek, 6);
  assert.equal(courses[10].location, '风雨操场');

  const viaAiHelper = parsePastedAiOutput(groupedText, 'schedule');
  assert.equal(viaAiHelper.source, 'text');
  assert.equal(viaAiHelper.items.length, 11);
});

test('isCourseInWeek 与 parseTextSchedule 智能识别纯单双周、离散周与仅单次特殊课', () => {
  assert.equal(isCourseInWeek('单周', 3), true);
  assert.equal(isCourseInWeek('单周', 4), false);
  assert.equal(isCourseInWeek('仅双周', 6), true);
  assert.equal(isCourseInWeek('仅双周', 7), false);

  const specialText = [
    '大学物理实验 周二 5-6节 实验楼A201 单周',
    '创新创业研讨 周五 7-8节 敬亭学堂305 仅双周',
    '高数习题补课 周日 10:00-11:40 敬亭学堂120 第16周',
    '阶段性上机 周三 3-4节 机房B102 第3、5、7周'
  ].join('\n');

  const courses = parseTextSchedule(specialText);
  assert.equal(courses.length, 4);
  assert.equal(courses[0].weeks, '1-15(单)');
  assert.equal(courses[1].weeks, '2-16(双)');
  assert.equal(courses[2].weeks, '16');
  assert.equal(courses[3].weeks, '3,5,7');
});
