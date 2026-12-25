import test from 'node:test';
import assert from 'node:assert/strict';
import {
  parseIcsSchedule,
  parseCsvSchedule,
  parseTextSchedule,
  getCurrentAndNextCourse,
  getPeriodSection,
  isCourseInWeek,
  buildTimetableMatrix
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
