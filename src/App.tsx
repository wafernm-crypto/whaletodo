import { useMemo, useState } from 'react';
import type { Group, Task, TaskStatus } from './core/types';
import { STATUS_LABEL } from './core/types';
import { useStore, compareOrder, isActiveFull, sortedGroups } from './state/store';
import { Sidebar } from './ui/Sidebar';
import { TaskComposer } from './ui/TaskComposer';
import { TaskItem } from './ui/TaskItem';
import { GroupSettingsPanel } from './ui/GroupSettingsPanel';
import { TaskSettingsPanel } from './ui/TaskSettingsPanel';
import { ContextMenu } from './ui/ContextMenu';
import type { MenuItem } from './ui/ContextMenu';
import { useToast } from './ui/Toast';
import { describeRule } from './ui/format';
import { IconSearch, IconSliders } from './ui/icons';

type Filter = 'all' | TaskStatus;

const FILTERS: { key: Filter; label: string }[] = [
  { key: 'all', label: '全部' },
  { key: 'active', label: STATUS_LABEL.active },
  { key: 'inactive', label: STATUS_LABEL.inactive },
  { key: 'done', label: STATUS_LABEL.done },
];

const BLOCKS: { status: TaskStatus; title: string; hint: string }[] = [
  { status: 'active', title: '活跃', hint: '置顶处理' },
  { status: 'inactive', title: '不活跃', hint: '沉淀中，随时可以捞回来' },
  { status: 'done', title: '已完成', hint: '已归档' },
];

type MenuState =
  | { kind: 'task'; task: Task; x: number; y: number }
  | { kind: 'group'; group: Group; x: number; y: number }
  | null;

export default function App() {
  const { data, dispatch, error } = useStore();
  const toast = useToast();
  const [filter, setFilter] = useState<Filter>('all');
  const [query, setQuery] = useState('');
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsTaskId, setSettingsTaskId] = useState<string | null>(null);
  const [editingTaskId, setEditingTaskId] = useState<string | null>(null);
  const [renamingGroupId, setRenamingGroupId] = useState<string | null>(null);
  const [menu, setMenu] = useState<MenuState>(null);
  const [collapsed, setCollapsed] = useState<Partial<Record<TaskStatus, boolean>>>({});
  const [askClearDone, setAskClearDone] = useState(false);

  // 事项拖拽
  const [dragTaskId, setDragTaskId] = useState<string | null>(null);
  const [dropTarget, setDropTarget] = useState<{ id: string; edge: 'before' | 'after' } | null>(null);

  const groups = data.groups;
  const group = groups.find((g) => g.id === data.settings.lastGroupId) ?? groups[0] ?? null;

  const groupTasks = useMemo(
    () => (group ? data.tasks.filter((t) => t.groupId === group.id) : []),
    [data.tasks, group],
  );

  const byStatus = useMemo(() => {
    const base: Record<TaskStatus, Task[]> = { active: [], inactive: [], done: [] };
    for (const t of groupTasks) base[t.status].push(t);
    (Object.keys(base) as TaskStatus[]).forEach((k) => base[k].sort(compareOrder));
    return base;
  }, [groupTasks]);

  const keyword = query.trim().toLowerCase();
  const matches = (t: Task) =>
    !keyword ||
    t.title.toLowerCase().includes(keyword) ||
    t.note.toLowerCase().includes(keyword);

  const visibleBlocks = BLOCKS.filter((b) => filter === 'all' || filter === b.status).filter(
    (b) => filter !== 'all' || b.status === 'active' || byStatus[b.status].some(matches),
  );

  const selectGroup = (id: string) => {
    dispatch({ type: 'selectGroup', id });
    setQuery('');
    setFilter('all');
    setEditingTaskId(null);
  };

  if (!group) {
    return (
      <div className="app">
        <Sidebar
          activeGroupId={null}
          onSelect={selectGroup}
          onRequestMenu={() => undefined}
          renamingGroupId={null}
          onRenameEnd={() => undefined}
        />
        <main className="main">
          <div className="empty empty--page">
            <div className="empty__mark">🐳</div>
            <h2>还没建立任何分组</h2>
            <p>先在左边新建一个分组，比如「工作」或「生活」，然后往里丢待办。</p>
          </div>
        </main>
      </div>
    );
  }

  const activeCount = byStatus.active.length;
  const inactiveCount = byStatus.inactive.length;
  const doneCount = byStatus.done.length;
  const totalCount = groupTasks.length;
  const limit = group.rule.maxActive;
  const settingsTask = settingsTaskId ? data.tasks.find((t) => t.id === settingsTaskId) ?? null : null;

  const tryActivate = (task: Task) => {
    if (task.status === 'active') return;
    if (isActiveFull(data, task.groupId, task.id)) {
      toast(`活跃已满（${limit} 个），先处理或停用一个再放进来`, 'warn');
      return;
    }
    dispatch({ type: 'setTaskStatus', id: task.id, status: 'active' });
  };

  // ---------- 拖拽 ----------
  const handleDropTask = (targetId: string) => {
    const movingId = dragTaskId;
    setDragTaskId(null);
    const target = data.tasks.find((t) => t.id === targetId);
    setDropTarget(null);
    if (!movingId || movingId === targetId || !target) return;

    if (target.status === 'active') {
      const moving = data.tasks.find((t) => t.id === movingId);
      if (moving && moving.status !== 'active' && isActiveFull(data, target.groupId, movingId)) {
        toast(`活跃已满（${limit} 个），没法拖进活跃区`, 'warn');
        return;
      }
    }

    const peers = data.tasks
      .filter((t) => t.groupId === target.groupId && t.status === target.status && t.id !== movingId)
      .sort(compareOrder);
    const index = peers.findIndex((t) => t.id === targetId);
    const toIndex = dropTarget?.id === targetId && dropTarget.edge === 'after' ? index + 1 : index;
    dispatch({ type: 'reorderTask', id: movingId, toIndex: Math.max(0, toIndex), targetStatus: target.status });
  };

  // ---------- 右键菜单 ----------
  const taskMenuItems = (task: Task): MenuItem[] => {
    const items: MenuItem[] = [
      { label: '置顶', onSelect: () => dispatch({ type: 'pinTask', id: task.id }) },
      { label: '重命名', onSelect: () => setEditingTaskId(task.id) },
      { divider: true },
    ];
    if (task.status !== 'active') {
      items.push({ label: '设为活跃', onSelect: () => tryActivate(task) });
    }
    if (task.status !== 'inactive') {
      items.push({
        label: '设为不活跃',
        onSelect: () => dispatch({ type: 'setTaskStatus', id: task.id, status: 'inactive' }),
      });
    }
    items.push({
      label: task.status === 'done' ? '撤销完成' : '标记完成',
      onSelect: () => dispatch({ type: 'toggleDone', id: task.id }),
    });
    items.push({ divider: true });
    items.push({ label: '事项设置…', onSelect: () => setSettingsTaskId(task.id) });
    items.push({
      label: '删除事项',
      danger: true,
      onSelect: () => dispatch({ type: 'deleteTask', id: task.id }),
    });
    return items;
  };

  const groupMenuItems = (target: Group): MenuItem[] => {
    const isFirstGroup = sortedGroups(groups)[0]?.id === target.id;
    return [
      {
        label: '置顶',
        hint: isFirstGroup ? '已在最前' : undefined,
        disabled: isFirstGroup,
        onSelect: () => dispatch({ type: 'pinGroup', id: target.id }),
      },
      { label: '重命名', onSelect: () => setRenamingGroupId(target.id) },
      { divider: true },
      {
        label: '分组设置…',
        onSelect: () => {
          selectGroup(target.id);
          setSettingsOpen(true);
        },
      },
      { divider: true },
      {
        label: '删除分组',
        danger: true,
        onSelect: () => {
          const count = data.tasks.filter((t) => t.groupId === target.id).length;
          if (window.confirm(`删除分组「${target.name}」及其 ${count} 个事项？此操作不可撤销。`)) {
            dispatch({ type: 'deleteGroup', id: target.id });
          }
        },
      },
    ];
  };

  return (
    <div className="app">
      <Sidebar
        activeGroupId={group.id}
        onSelect={selectGroup}
        onRequestMenu={(target, x, y) => setMenu({ kind: 'group', group: target, x, y })}
        renamingGroupId={renamingGroupId}
        onRenameEnd={() => setRenamingGroupId(null)}
      />

      <main className="main">
        <header className="topbar">
          <div className="topbar__title">
            <p className="eyebrow">
              <span className="eyebrow__dot" style={{ background: group.color }} />
              分组
            </p>
            <h1>{group.name}</h1>
            <p className="topbar__rule">{describeRule(group.rule)}</p>
          </div>

          <div className="topbar__right">
            <div className="stats">
              <span
                className={`stat stat--active ${limit != null && activeCount >= limit ? 'stat--full' : ''}`}
              >
                {activeCount}
                {limit != null ? `/${limit}` : ''} 活跃
              </span>
              <span className="stat stat--inactive">{inactiveCount} 不活跃</span>
              <span className="stat stat--done">{doneCount} 已完成</span>
            </div>
            <button
              type="button"
              className="btn btn--ghost"
              onClick={() => setSettingsOpen(true)}
            >
              <IconSliders width={15} height={15} />
              分组设置
            </button>
          </div>
        </header>

        <TaskComposer group={group} />

        <div className="toolbar">
          <div className="chips chips--filters">
            {FILTERS.map((f) => {
              const count = f.key === 'all' ? totalCount : byStatus[f.key as TaskStatus].length;
              return (
                <button
                  key={f.key}
                  type="button"
                  className={`chip ${filter === f.key ? 'chip--on' : ''}`}
                  onClick={() => setFilter(f.key)}
                >
                  {f.label}
                  <span className="chip__count">{count}</span>
                </button>
              );
            })}
          </div>
          <label className="search">
            <IconSearch width={15} height={15} />
            <input
              value={query}
              placeholder="搜索事项…"
              onChange={(e) => setQuery(e.target.value)}
            />
            {query && (
              <button
                type="button"
                className="search__clear"
                onClick={() => setQuery('')}
                aria-label="清空搜索"
              >
                ×
              </button>
            )}
          </label>
        </div>

        {error && <div className="banner banner--error">保存出错：{error}</div>}

        <div className="lists">
          {visibleBlocks.map((block) => {
            const tasks = byStatus[block.status].filter(matches);
            const isCollapsed = !!collapsed[block.status];
            const empty = tasks.length === 0;
            return (
              <section key={block.status} className={`block block--${block.status}`}>
                <header className="block__head">
                  <button
                    type="button"
                    className="block__toggle"
                    onClick={() =>
                      setCollapsed((prev) => ({ ...prev, [block.status]: !prev[block.status] }))
                    }
                    aria-expanded={!isCollapsed}
                  >
                    <span className={`block__caret ${isCollapsed ? 'is-collapsed' : ''}`}>▾</span>
                    <h2>{block.title}</h2>
                    <span className="block__count">{tasks.length}</span>
                    <span className="block__hint">
                      {block.status === 'active' && limit != null
                        ? `置顶处理 · 上限 ${limit}`
                        : block.hint}
                    </span>
                  </button>

                  {block.status === 'done' && doneCount > 0 && (
                    <button
                      type="button"
                      className={`btn btn--tiny ${askClearDone ? 'btn--danger-solid' : 'btn--ghost'}`}
                      onClick={() => {
                        if (!askClearDone) {
                          setAskClearDone(true);
                          setTimeout(() => setAskClearDone(false), 3000);
                          return;
                        }
                        dispatch({ type: 'clearDone', groupId: group.id });
                        setAskClearDone(false);
                      }}
                    >
                      {askClearDone ? '确认清空？' : '清空已完成'}
                    </button>
                  )}
                </header>

                {!isCollapsed &&
                  (empty ? (
                    <p className="block__empty">
                      {block.status === 'active'
                        ? keyword
                          ? '没搜到活跃事项。'
                          : '这里是空的，加一件事开始吧。'
                        : block.status === 'inactive'
                          ? '还没有沉淀下来的事项。'
                          : '还没有完成的事项。'}
                    </p>
                  ) : (
                    <ul className="task-list">
                      {tasks.map((t, i) => (
                        <TaskItem
                          key={t.id}
                          task={t}
                          group={group}
                          isFirst={i === 0}
                          isLast={i === tasks.length - 1}
                          editing={editingTaskId === t.id}
                          onEditStart={() => setEditingTaskId(t.id)}
                          onEditEnd={() => setEditingTaskId(null)}
                          onOpenSettings={(id) => setSettingsTaskId(id)}
                          onRequestMenu={(task, x, y) => setMenu({ kind: 'task', task, x, y })}
                          dnd={{
                            draggingId: dragTaskId,
                            dropEdge: dropTarget?.id === t.id ? dropTarget.edge : null,
                            onStart: (id) => setDragTaskId(id),
                            onOver: (id, edge) => setDropTarget({ id, edge }),
                            onDrop: handleDropTask,
                            onEnd: () => {
                              setDragTaskId(null);
                              setDropTarget(null);
                            },
                          }}
                        />
                      ))}
                    </ul>
                  ))}

                {block.status === 'inactive' && !empty && !isCollapsed && (
                  <p className="block__foot">
                    不活跃事项不会自动消失，点左侧「不活跃」标签就能捞回活跃区并重新计时；拖拽可以把事项搬进其它区块。
                  </p>
                )}
              </section>
            );
          })}

          {keyword &&
            visibleBlocks.every((b) => byStatus[b.status].filter(matches).length === 0) && (
              <div className="empty empty--search">
                <div className="empty__mark">🐟</div>
                <p>没有找到「{query}」，换个词试试？</p>
              </div>
            )}
        </div>
      </main>

      {settingsOpen && (
        <GroupSettingsPanel group={group} onClose={() => setSettingsOpen(false)} />
      )}

      {settingsTask && (
        <TaskSettingsPanel
          task={settingsTask}
          group={group}
          onClose={() => setSettingsTaskId(null)}
        />
      )}

      {menu && (
        <ContextMenu
          x={menu.x}
          y={menu.y}
          items={menu.kind === 'task' ? taskMenuItems(menu.task) : groupMenuItems(menu.group)}
          onClose={() => setMenu(null)}
        />
      )}
    </div>
  );
}
