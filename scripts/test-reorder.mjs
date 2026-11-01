/**
 * 拖拽排序相关的回归测试（不依赖浏览器）
 * 用法：node scripts/test-reorder.mjs
 */
import { build } from 'esbuild';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const bundlePath = path.join(root, '.tmp', 'store-test.mjs');

await build({
  entryPoints: [path.join(root, 'src', 'state', 'store.tsx')],
  bundle: true,
  format: 'esm',
  platform: 'node',
  outfile: bundlePath,
  logLevel: 'warning',
});

const { reduce, compareOrder } = await import(pathToFileURL(bundlePath).href);

const NOW = '2026-11-01T00:00:00.000Z';

const task = (id, status, order, groupId = 'g1', extra = {}) => ({
  id,
  groupId,
  title: id,
  note: '',
  status,
  createdAt: NOW,
  activatedAt: NOW,
  statusChangedAt: NOW,
  completedAt: status === 'done' ? NOW : null,
  restartedAt: null,
  rule: null,
  order,
  updatedAt: NOW,
  ...extra,
});

const group = (id, order, maxActive = null) => ({
  id,
  name: id,
  color: '#000000',
  createdAt: NOW,
  order,
  rule: { autoInactiveDays: null, countFrom: 'created', maxActive },
});

const state = (groups, tasks) => ({
  schemaVersion: 2,
  groups,
  tasks,
  settings: {
    lastGroupId: groups[0]?.id ?? null,
    defaultRule: { autoInactiveDays: null, countFrom: 'created', maxActive: null },
  },
});

const ids = (next) =>
  next.tasks
    .filter((t) => t.groupId === 'g1')
    .sort(compareOrder)
    .map((t) => `${t.id}:${t.status}`);

let failed = 0;

function check(name, actual, expected) {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  if (a === e) {
    console.log(`  ok   ${name}`);
  } else {
    failed += 1;
    console.log(`  FAIL ${name}\n       expect ${e}\n       actual ${a}`);
  }
}

// 1. 置顶
{
  const s = state([group('g1', 0)], [
    task('a', 'active', 0),
    task('b', 'active', 1),
    task('c', 'active', 2),
  ]);
  check('pinTask 把 c 提到最前', ids(reduce(s, { type: 'pinTask', id: 'c' })), [
    'c:active',
    'a:active',
    'b:active',
  ]);
}

// 2. 同区块拖到末尾
{
  const s = state([group('g1', 0)], [
    task('a', 'active', 0),
    task('b', 'active', 1),
    task('c', 'active', 2),
  ]);
  const next = reduce(s, { type: 'reorderTask', id: 'a', toIndex: 2 });
  check('把 a 拖到末尾', ids(next), ['b:active', 'c:active', 'a:active']);
}

// 3. 同区块拖到中间
{
  const s = state([group('g1', 0)], [
    task('a', 'active', 0),
    task('b', 'active', 1),
    task('c', 'active', 2),
  ]);
  const next = reduce(s, { type: 'reorderTask', id: 'c', toIndex: 1 });
  check('把 c 拖到中间', ids(next), ['a:active', 'c:active', 'b:active']);
}

// 4. 跨区块：不活跃拖进活跃区
{
  const s = state([group('g1', 0)], [
    task('a', 'active', 0),
    task('x', 'inactive', 0),
  ]);
  const next = reduce(s, { type: 'reorderTask', id: 'x', toIndex: 0, targetStatus: 'active' });
  check('不活跃拖进活跃区顶部', ids(next), ['x:active', 'a:active']);
  const moved = next.tasks.find((t) => t.id === 'x');
  check(
    '拖进活跃区会刷新激活/重新计时时间',
    moved.activatedAt === moved.restartedAt && moved.restartedAt !== null,
    true,
  );
}

// 5. 活跃上限拦截
{
  const s = state([group('g1', 0, 2)], [
    task('a', 'active', 0),
    task('b', 'active', 1),
    task('x', 'inactive', 0),
  ]);
  const next = reduce(s, { type: 'reorderTask', id: 'x', toIndex: 0, targetStatus: 'active' });
  const actives = next.tasks
    .filter((t) => t.status === 'active')
    .sort(compareOrder)
    .map((t) => t.id);
  check('活跃已满时拖入被拒绝（活跃区不变）', actives, ['a', 'b']);
  check('被拒绝的事项仍是不活跃', next.tasks.find((t) => t.id === 'x').status, 'inactive');
}

// 6. 分组重排
{
  const s = state([group('g1', 0), group('g2', 1), group('g3', 2)], []);
  const next = reduce(s, { type: 'reorderGroups', fromId: 'g3', toIndex: 0 });
  const order = [...next.groups].sort((x, y) => x.order - y.order).map((g) => g.id);
  check('把 g3 拖到最前', order, ['g3', 'g1', 'g2']);
}

// 7. 分组置顶
{
  const s = state([group('g1', 0), group('g2', 1), group('g3', 2)], []);
  const next = reduce(s, { type: 'pinGroup', id: 'g2' });
  const order = [...next.groups].sort((x, y) => x.order - y.order).map((g) => g.id);
  check('把 g2 置顶', order, ['g2', 'g1', 'g3']);
}

console.log(failed === 0 ? '\n全部通过' : `\n${failed} 个用例失败`);
process.exit(failed === 0 ? 0 : 1);
