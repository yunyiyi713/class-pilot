/**
 * 预置软件工程示例数据，让首次打开即可完整体验点名、课表与学习闭环
 */
import { addDays, formatDateKey } from '../core/studyEngine.js';
import { getDefaultSemesterStartDate } from '../core/scheduleParser.js';

export function buildDefaultState(nowDate = new Date()) {
  const today = formatDateKey(nowDate);
  const yesterday = addDays(today, -1);

  return {
    theme: 'light',
    navStyle: 'liquid',
    className: '软工26-1班',
    semesterStartDate: getDefaultSemesterStartDate(nowDate),
    isDemoSchedule: true,
    isDemoRoster: true,
    currentWeek: 0,
    courses: [
      {
        id: 'c_ds',
        name: '数据结构与算法',
        teacher: '张明远教授',
        location: '科教楼A302',
        dayOfWeek: 1,
        startPeriod: 1,
        endPeriod: 2,
        startTime: '08:00',
        endTime: '09:40',
        weeks: '1-16',
        color: '#2563eb'
      },
      {
        id: 'c_math',
        name: '高等数学(上)',
        teacher: '陈思源老师',
        location: '博学楼B105',
        dayOfWeek: 1,
        startPeriod: 3,
        endPeriod: 4,
        startTime: '10:00',
        endTime: '11:40',
        weeks: '1-16',
        color: '#0891b2'
      },
      {
        id: 'c_dm',
        name: '离散数学',
        teacher: '李静怡老师',
        location: '科教楼A208',
        dayOfWeek: 2,
        startPeriod: 3,
        endPeriod: 4,
        startTime: '10:00',
        endTime: '11:40',
        weeks: '1-16',
        color: '#7c3aed'
      },
      {
        id: 'c_se',
        name: '软件工程导论',
        teacher: '王振宇教授',
        location: '实验楼C401',
        dayOfWeek: 3,
        startPeriod: 1,
        endPeriod: 2,
        startTime: '08:00',
        endTime: '09:40',
        weeks: '1-16',
        color: '#059669'
      },
      {
        id: 'c_en',
        name: '大学英语(一)',
        teacher: '刘芳老师',
        location: '逸夫楼203',
        dayOfWeek: 3,
        startPeriod: 5,
        endPeriod: 6,
        startTime: '14:00',
        endTime: '15:40',
        weeks: '1-16',
        color: '#d97706'
      },
      {
        id: 'c_oop',
        name: '面向对象程序设计',
        teacher: '赵海峰老师',
        location: '实验楼C305',
        dayOfWeek: 4,
        startPeriod: 5,
        endPeriod: 6,
        startTime: '14:00',
        endTime: '15:40',
        weeks: '1-16',
        color: '#e11d48'
      },
      {
        id: 'c_lin',
        name: '线性代数',
        teacher: '孙慧老师',
        location: '博学楼B210',
        dayOfWeek: 5,
        startPeriod: 1,
        endPeriod: 2,
        startTime: '08:00',
        endTime: '09:40',
        weeks: '1-16',
        color: '#4f46e5'
      },
      {
        id: 'c_web',
        name: '前端工程化实践',
        teacher: '周远老师',
        location: '创新中心D102',
        dayOfWeek: 5,
        startPeriod: 7,
        endPeriod: 8,
        startTime: '16:00',
        endTime: '17:40',
        weeks: '1-12',
        color: '#0d9488'
      },
      {
        id: 'c_test_lab',
        name: '软件测试实验',
        teacher: '林致远老师',
        location: '实验楼B304',
        dayOfWeek: 4,
        startPeriod: 3,
        endPeriod: 4,
        startTime: '10:00',
        endTime: '11:40',
        weeks: '1-15(单)',
        color: '#2563eb'
      },
      {
        id: 'c_acm',
        name: '算法竞赛实践',
        teacher: '高翔老师',
        location: '创新中心A201',
        dayOfWeek: 2,
        startPeriod: 9,
        endPeriod: 10,
        startTime: '19:00',
        endTime: '20:40',
        weeks: '2-16(双)',
        color: '#7c3aed'
      }
    ],
    students: [
      { id: 's01', no: '2026219001', name: '林晨' },
      { id: 's02', no: '2026219002', name: '周悦' },
      { id: 's03', no: '2026219003', name: '张明' },
      { id: 's04', no: '2026219004', name: '王浩然' },
      { id: 's05', no: '2026219005', name: '陈雨桐' },
      { id: 's06', no: '2026219006', name: '刘子轩' },
      { id: 's07', no: '2026219007', name: '赵梓涵' },
      { id: 's08', no: '2026219008', name: '黄思睿' },
      { id: 's09', no: '2026219009', name: '徐嘉豪' },
      { id: 's10', no: '2026219010', name: '吴诗琪' },
      { id: 's11', no: '2026219011', name: '郑宇航' },
      { id: 's12', no: '2026219012', name: '孙语嫣' }
    ],
    attendanceRecords: [
      {
        id: 'rec_demo_1',
        courseId: 'c_ds',
        date: yesterday,
        statuses: {
          s01: 'present',
          s02: 'present',
          s03: 'late',
          s04: 'present',
          s05: 'present',
          s06: 'absent',
          s07: 'present',
          s08: 'present',
          s09: 'leave',
          s10: 'present',
          s11: 'present',
          s12: 'present'
        },
        pickedIds: ['s01', 's04']
      }
    ],
    deadlines: [
      {
        id: 'ddl_1',
        courseId: 'c_ds',
        courseName: '数据结构与算法',
        title: '双向链表与栈应用实验报告',
        dueDate: addDays(today, 1),
        completed: false
      },
      {
        id: 'ddl_2',
        courseId: 'c_dm',
        courseName: '离散数学',
        title: '第三章命题逻辑课后习题',
        dueDate: addDays(today, 4),
        completed: false
      },
      {
        id: 'ddl_3',
        courseId: 'c_oop',
        courseName: '面向对象程序设计',
        title: '图书管理系统类图设计',
        dueDate: addDays(today, 7),
        completed: false
      }
    ],
    reviewItems: [
      {
        id: 'rev_1',
        courseId: 'c_ds',
        courseName: '数据结构与算法',
        topic: 'KMP 算法 next 数组求解步骤',
        answer: 'next[j] 表示模式串前缀 p[0..j-1] 的最长相等真前后缀长度。失配时主串指针不回退，模式串跳至 next[j] 继续比较，整体时间复杂度 O(n+m)。',
        source: '课堂重点',
        stage: 0,
        mastered: false,
        createdAt: yesterday,
        nextReviewDate: today,
        lastReviewedAt: null
      },
      {
        id: 'rev_2',
        courseId: 'c_dm',
        courseName: '离散数学',
        topic: '等价关系与偏序关系的哈斯图判定',
        answer: '等价关系需满足自反、对称、传递（划分等价类）；偏序关系需满足自反、反对称、传递，哈斯图省略自环和传递边，按层级自下而上绘制。',
        source: '课堂重点',
        stage: 1,
        mastered: false,
        createdAt: addDays(today, -3),
        nextReviewDate: today,
        lastReviewedAt: addDays(today, -2)
      },
      {
        id: 'rev_3',
        courseId: 'c_math',
        courseName: '高等数学(上)',
        topic: '洛必达法则适用条件与泰勒展开',
        answer: '仅适用于 0/0 或 ∞/∞ 型未定式，且要求去心邻域内可导、分母导数不为 0、导数比极限存在或为 ∞。复杂乘除优先用泰勒展开到首个非零项。',
        source: '考勤补学',
        stage: 0,
        mastered: false,
        createdAt: today,
        nextReviewDate: addDays(today, 1),
        lastReviewedAt: null
      }
    ],
    gradeItems: [
      {
        id: 'g_ds',
        courseName: '数据结构与算法',
        credit: 4,
        regularScore: 90,
        regularWeight: 40,
        targetTotal: 88
      },
      {
        id: 'g_math',
        courseName: '高等数学(上)',
        credit: 5,
        regularScore: 84,
        regularWeight: 30,
        targetTotal: 85
      },
      {
        id: 'g_dm',
        courseName: '离散数学',
        credit: 3,
        regularScore: 92,
        regularWeight: 40,
        targetTotal: 90
      }
    ],
    gpaScale: '4.0',
    focusMinutesByCourse: {
      c_ds: 50,
      c_math: 25
    },
    // 重要日程与随身物品主动提醒数据
    importantEvents: [
      {
        id: 'evt_demo_exam',
        title: '高等数学(上) 期中随堂测验',
        date: addDays(today, 1),
        time: '10:00',
        location: '博学楼B105',
        category: 'exam',
        requiredItems: ['身份证', '学生证', '2B铅笔与橡皮', '黑色签字笔'],
        remindBeforeMin: 30,
        notes: '提前15分钟到场，禁止携带编程计算器',
        done: false
      },
      {
        id: 'evt_demo_lab',
        title: '软件工程实验答辩',
        date: addDays(today, 4),
        time: '14:00',
        location: '实验楼C401',
        category: 'lab',
        requiredItems: ['学生证', '实验报告', 'U盘/充电线'],
        remindBeforeMin: 30,
        notes: '拷贝演示PPT与源码备份',
        done: false
      }
    ],
    packingItems: [
      { id: 'pack_demo_1', name: '校园卡', trigger: 'always' },
      { id: 'pack_demo_2', name: '折叠伞', trigger: 'rain' },
      { id: 'pack_demo_3', name: '薄外套', trigger: 'cold' }
    ],
    checkedPackingToday: {
      date: today,
      names: []
    },
    weather: {
      city: '合肥',
      lat: 31.8206,
      lon: 117.2272,
      cached: null,
      manualMode: null
    },
    dismissedReminderDate: '',
    notifiedReminderDate: '',
    pushedDepartureMap: {},
    reminderSoundEnabled: true,
    wallpaper: {
      type: 'none',
      presetId: 'aurora',
      tone: 'dark',
      dataUrl: '',
      overlayOpacity: 0.28,
      cardOpacity: 0.90,
      blurPx: 14
    }
  };
}
