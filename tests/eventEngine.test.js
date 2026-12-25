import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildProactiveReminders,
  exportEventsToIcs,
  inferEventCategory,
  parseEventsFromText,
  parseIcsText,
  parsePackingListText
} from '../src/core/eventEngine.js';
import { analyzeWeatherAdvice, buildManualWeather } from '../src/core/weatherService.js';

test('inferEventCategory 识别考试/实验/面试/外出', () => {
  assert.equal(inferEventCategory('明天高等数学期中测验'), 'exam');
  assert.equal(inferEventCategory('软件工程实验答辩'), 'lab');
  assert.equal(inferEventCategory('秋招前端一面'), 'interview');
  assert.equal(inferEventCategory('周六坐高铁去参加比赛'), 'travel');
  assert.equal(inferEventCategory('随便记录一件事'), 'other');
});

test('parseEventsFromText 解析中文日期、时间、地点与必带物品', () => {
  const baseDate = new Date('2026-12-25T10:00:00');
  const text = [
    '明天10:00高等数学期中测验，地点：博学楼B105，请携带身份证、学生证和2B铅笔',
    '2026-12-30 14:30 在实验楼C401 进行数据库实验答辩，带好实验报告与U盘'
  ].join('\n');

  const events = parseEventsFromText(text, baseDate);
  assert.equal(events.length, 2);
  assert.equal(events[0].date, '2026-12-26');
  assert.equal(events[0].time, '10:00');
  assert.equal(events[0].location, '博学楼B105');
  assert.equal(events[0].category, 'exam');
  assert.ok(events[0].requiredItems.includes('身份证'));
  assert.ok(events[0].requiredItems.includes('学生证'));

  assert.equal(events[1].date, '2026-12-30');
  assert.equal(events[1].time, '14:30');
  assert.equal(events[1].category, 'lab');
  assert.ok(events[1].requiredItems.includes('实验报告'));
});

test('exportEventsToIcs 与 parseIcsText 往返解析一致', () => {
  const sample = [
    {
      id: 'evt_1',
      title: '四六级笔试',
      date: '2026-12-26',
      time: '09:00',
      location: '逸夫楼101',
      category: 'exam',
      requiredItems: ['身份证', '学生证', '准考证'],
      notes: '提前30分钟入场'
    }
  ];

  const ics = exportEventsToIcs(sample);
  assert.ok(ics.includes('BEGIN:VCALENDAR'));
  assert.ok(ics.includes('BEGIN:VALARM'));

  const parsed = parseIcsText(ics);
  assert.equal(parsed.length, 1);
  assert.equal(parsed[0].title, '四六级笔试');
  assert.equal(parsed[0].date, '2026-12-26');
  assert.equal(parsed[0].time, '09:00');
  assert.equal(parsed[0].location, '逸夫楼101');
  assert.ok(parsed[0].requiredItems.includes('身份证'));
  assert.ok(parsed[0].requiredItems.includes('准考证'));
});

test('parsePackingListText 支持规则前缀与纯物品列表', () => {
  const text = [
    '考试: 准考证、计算器',
    '雨天：折叠伞',
    '每天: 校园卡, 宿舍钥匙',
    '水杯'
  ].join('\n');

  const items = parsePackingListText(text);
  assert.equal(items.length, 6);
  assert.deepEqual(items.find((i) => i.name === '准考证')?.trigger, 'exam');
  assert.deepEqual(items.find((i) => i.name === '折叠伞')?.trigger, 'rain');
  assert.deepEqual(items.find((i) => i.name === '校园卡')?.trigger, 'always');
  assert.deepEqual(items.find((i) => i.name === '水杯')?.trigger, 'manual');
});

test('buildProactiveReminders 合并去重雨天+明天考试+每日必带原因', () => {
  const nowDate = new Date('2026-12-25T10:00:00');
  const rainWeather = analyzeWeatherAdvice(buildManualWeather('rain', '合肥'));
  const events = [
    {
      id: 'e1',
      title: '高等数学期中测验',
      date: '2026-12-26',
      time: '10:00',
      category: 'exam',
      requiredItems: ['身份证', '学生证'],
      done: false
    }
  ];
  const packingItems = [
    { id: 'p1', name: '校园卡', trigger: 'always' },
    { id: 'p2', name: '折叠伞', trigger: 'rain' },
    { id: 'p3', name: '准考证', trigger: 'exam' }
  ];

  const { urgentEvents, packingChecklist } = buildProactiveReminders({
    events,
    todayCourses: [],
    weatherAdvice: rainWeather,
    packingItems,
    nowDate
  });

  assert.equal(urgentEvents.length, 1);
  assert.equal(urgentEvents[0].urgencyLabel, '明天');

  const byName = Object.fromEntries(packingChecklist.map((it) => [it.name, it]));
  assert.ok(byName['身份证']);
  assert.ok(byName['学生证']);
  assert.ok(byName['准考证']);
  assert.ok(byName['折叠伞']);
  assert.ok(byName['校园卡']);
  assert.equal(byName['折叠伞'].tone, 'weather');
  assert.equal(byName['身份证'].tone, 'urgent');
});

test('analyzeWeatherAdvice 正确判断带伞与添衣阈值', () => {
  const rain = analyzeWeatherAdvice({
    city: '合肥',
    tempNow: 18,
    tempMin: 15,
    tempMax: 21,
    rainProb: 65,
    weatherCode: 61
  });
  assert.equal(rain.needsUmbrella, true);
  assert.equal(rain.needsWarmClothes, false);

  const cold = analyzeWeatherAdvice({
    city: '合肥',
    tempNow: 12,
    tempMin: 6,
    tempMax: 18,
    rainProb: 10,
    weatherCode: 0
  });
  assert.equal(cold.needsUmbrella, false);
  assert.equal(cold.needsWarmClothes, true);
});

test('parseEventsFromText 支持口语中文时间、简称教室与无标点物品拆分', () => {
  const baseDate = new Date('2026-12-25T10:00:00');
  const events = parseEventsFromText(
    '周五下午两点半教二301考高数带学生证计算器\n明早八点科教楼A302软件工程实验答辩，记得带U盘和实验报告',
    baseDate
  );

  assert.equal(events.length, 2);
  assert.equal(events[0].category, 'exam');
  assert.equal(events[0].time, '14:30');
  assert.equal(events[0].location, '教二301');
  assert.ok(events[0].requiredItems.includes('学生证'));
  assert.ok(events[0].requiredItems.includes('计算器'));

  assert.equal(events[1].date, '2026-12-26');
  assert.equal(events[1].time, '08:00');
  assert.equal(events[1].location, '科教楼A302');
  assert.equal(events[1].category, 'lab');
  assert.ok(events[1].requiredItems.includes('U盘'));
  assert.ok(events[1].requiredItems.includes('实验报告'));
});
