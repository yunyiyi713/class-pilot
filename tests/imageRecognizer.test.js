import test from 'node:test';
import assert from 'node:assert/strict';
import {
  VISION_PRESETS,
  buildCopyablePrompt,
  extractJsonFromModelText,
  normalizeVisionRosterResult,
  normalizeVisionScheduleResult,
  parsePastedAiOutput
} from '../src/core/imageRecognizer.js';
import { parseStudentRosterText } from '../src/core/attendanceEngine.js';

test('extractJsonFromModelText 支持 Markdown 代码块与杂文包裹', () => {
  const fenced = '识别结果如下：\n```json\n[{"name":"数据结构","dayOfWeek":1,"startPeriod":1,"endPeriod":2}]\n```\n请核对。';
  const parsed = extractJsonFromModelText(fenced);
  assert.equal(Array.isArray(parsed), true);
  assert.equal(parsed[0].name, '数据结构');

  assert.throws(() => extractJsonFromModelText('没有任何 JSON 内容'), /有效 JSON/);
});

test('normalizeVisionScheduleResult 与 normalizeVisionRosterResult 规范化并去重', () => {
  const schedule = normalizeVisionScheduleResult([
    { courseName: '离散数学', weekday: 3, startPeriod: 3, endPeriod: 4, room: 'B201', instructor: '李老师' }
  ]);
  assert.equal(schedule.length, 1);
  assert.equal(schedule[0].name, '离散数学');
  assert.equal(schedule[0].dayOfWeek, 3);
  assert.equal(schedule[0].location, 'B201');
  assert.equal(schedule[0].teacher, '李老师');

  const roster = normalizeVisionRosterResult([
    { studentId: '2026001', studentName: '林晨' },
    { studentId: '2026001', studentName: '林晨' },
    { name: '周悦' }
  ]);
  assert.equal(roster.length, 2);
  assert.equal(roster[0].no, '2026001');
  assert.equal(roster[1].name, '周悦');
});

test('parseStudentRosterText 兼容序号、学号姓名、纯姓名并过滤表头与状态', () => {
  const raw = [
    '序号 学号 姓名 考勤状态',
    '1 2026219001 林晨 出勤',
    '2 2026219002 周悦 缺勤',
    '2026219003,张明',
    '2026219001 林晨',
    '王浩然'
  ].join('\n');

  const roster = parseStudentRosterText(raw);
  assert.equal(roster.length, 4);
  assert.equal(roster[0].no, '2026219001');
  assert.equal(roster[0].name, '林晨');
  assert.equal(roster[1].name, '周悦');
  assert.equal(roster[2].no, '2026219003');
  assert.equal(roster[3].name, '王浩然');
});

test('VISION_PRESETS 包含免费视觉模型且 parsePastedAiOutput 支持 JSON 与文本回退', () => {
  assert.equal(Boolean(VISION_PRESETS.zhipu?.keyUrl), true);
  assert.equal(Boolean(VISION_PRESETS.siliconflow?.keyUrl), true);
  assert.equal(buildCopyablePrompt('schedule').includes('1-15(单)'), true);

  const jsonRes = parsePastedAiOutput('```json\n[{"name":"军事理论","dayOfWeek":1,"startPeriod":3,"endPeriod":4,"location":"敬亭学堂428","weeks":"1-15(单)"}]\n```', 'schedule');
  assert.equal(jsonRes.source, 'json');
  assert.equal(jsonRes.items.length, 1);
  assert.equal(jsonRes.items[0].weeks, '1-15(单)');

  const textRes = parsePastedAiOutput('通用英语 周三 7-8节 敬亭学堂230 2-16双周', 'schedule');
  assert.equal(textRes.source, 'text');
  assert.equal(textRes.items.length, 1);
  assert.equal(textRes.items[0].weeks, '2-16(双)');
});
