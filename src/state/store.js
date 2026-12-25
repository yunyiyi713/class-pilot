/**
 * Local-First 状态管理与持久化存储（localStorage）
 */
import { buildDefaultState } from './defaults.js';

const STORAGE_KEY = 'class-pilot-state-v1';

let state = loadState();
const listeners = new Set();

function loadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return buildDefaultState();
    const parsed = JSON.parse(raw);
    if (!parsed || !Array.isArray(parsed.courses) || !Array.isArray(parsed.students)) {
      return buildDefaultState();
    }
    return {
      ...buildDefaultState(),
      ...parsed
    };
  } catch {
    return buildDefaultState();
  }
}

function persistState() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    return true;
  } catch {
    // 隐私模式或壁纸图片超出 localStorage 配额时保持内存可用，避免界面中断
    return false;
  }
}

function notify() {
  for (const listener of listeners) {
    listener(state);
  }
}

export function getState() {
  return state;
}

export function subscribe(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/**
 * 传入更新函数，返回新状态或原地修改后触发持久化与订阅通知
 */
export function updateState(updater) {
  const draft = typeof structuredClone === 'function'
    ? structuredClone(state)
    : JSON.parse(JSON.stringify(state));
  const next = updater(draft);
  state = next || draft;
  persistState();
  notify();
}

export function exportFullBackup() {
  return JSON.stringify({
    app: 'ClassPilot',
    exportedAt: new Date().toISOString(),
    data: state
  }, null, 2);
}

export function importFullBackup(jsonText) {
  const parsed = JSON.parse(jsonText);
  const candidate = parsed?.data || parsed;
  if (!candidate || !Array.isArray(candidate.courses) || !Array.isArray(candidate.students)) {
    throw new Error('备份文件格式无效：缺少 courses 或 students 字段');
  }
  state = {
    ...buildDefaultState(),
    ...candidate
  };
  persistState();
  notify();
}

export function resetToDemoState() {
  state = buildDefaultState();
  persistState();
  notify();
}
