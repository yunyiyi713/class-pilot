/**
 * 预置软件工程示例数据，让首次打开即可完整体验点名、课表与学习闭环
 */
import { addDays, formatDateKey } from '../core/studyEngine.js';

export function buildDefaultState(nowDate = new Date()) {
  const today = formatDateKey(nowDate);
  const yesterday = addDays(today, -1);

  return {
    theme: 'light',
    className: '软工26-1班',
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
        source: '考勤补学',
        stage: 0,
        mastered: false,
        createdAt: today,
        nextReviewDate: addDays(today, 1),
        lastReviewedAt: null
      }
    ],
    focusMinutesByCourse: {
      c_ds: 50,
      c_math: 25
    }
  };
}
