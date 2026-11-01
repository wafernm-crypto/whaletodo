import { useEffect, useMemo, useState } from 'react';
import type { Group } from '../core/types';
import { sortedGroups, useStore } from '../state/store';
import { describeRule } from './format';
import { IconPlus } from './icons';

interface Props {
  activeGroupId: string | null;
  onSelect: (id: string) => void;
  onRequestMenu: (group: Group, x: number, y: number) => void;
  renamingGroupId: string | null;
  onRenameEnd: () => void;
}

export function Sidebar({
  activeGroupId,
  onSelect,
  onRequestMenu,
  renamingGroupId,
  onRenameEnd,
}: Props) {
  const { data, dispatch, saveState, dataPath } = useStore();
  const [creating, setCreating] = useState(false);
  const [draft, setDraft] = useState('');
  const [renameDraft, setRenameDraft] = useState('');
  const [dragId, setDragId] = useState<string | null>(null);
  const [dropEdge, setDropEdge] = useState<{ id: string; edge: 'before' | 'after' } | null>(null);

  const groups = useMemo(() => sortedGroups(data.groups), [data.groups]);

  const counts = useMemo(() => {
    const map = new Map<string, { active: number; total: number }>();
    for (const g of groups) map.set(g.id, { active: 0, total: 0 });
    for (const t of data.tasks) {
      const c = map.get(t.groupId);
      if (!c) continue;
      c.total += 1;
      if (t.status === 'active') c.active += 1;
    }
    return map;
  }, [groups, data.tasks]);

  useEffect(() => {
    if (!renamingGroupId) return;
    const group = groups.find((g) => g.id === renamingGroupId);
    setRenameDraft(group?.name ?? '');
  }, [renamingGroupId, groups]);

  const commit = () => {
    const name = draft.trim();
    if (name) {
      // 新分组会被 reducer 选中，这里只负责收尾
      dispatch({ type: 'addGroup', name });
    }
    setDraft('');
    setCreating(false);
  };

  const commitRename = () => {
    const name = renameDraft.trim();
    if (renamingGroupId && name) {
      dispatch({ type: 'updateGroup', id: renamingGroupId, patch: { name } });
    }
    onRenameEnd();
  };

  const handleDrop = (targetId: string) => {
    if (!dragId || dragId === targetId) {
      setDragId(null);
      setDropEdge(null);
      return;
    }
    const from = groups.findIndex((g) => g.id === dragId);
    let to = groups.findIndex((g) => g.id === targetId);
    if (dropEdge?.id === targetId && dropEdge.edge === 'after') to += 1;
    if (from < to) to -= 1;
    dispatch({ type: 'reorderGroups', fromId: dragId, toIndex: Math.max(0, to) });
    setDragId(null);
    setDropEdge(null);
  };

  return (
    <aside className="sidebar">
      <div className="sidebar__brand">
        <span className="sidebar__logo">🐳</span>
        <div>
          <p className="sidebar__title">鲸鱼待办</p>
          <p className="sidebar__subtitle">把今天的事，捞出来</p>
        </div>
      </div>

      <div className="sidebar__section-label">
        <span>分组</span>
        <span className="sidebar__count">{groups.length}</span>
      </div>

      <nav
        className="sidebar__groups"
        onDragOver={(event) => {
          if (dragId) event.preventDefault();
        }}
        onDrop={(event) => {
          // 只处理落在列表空白处的情况，条目自己会处理并阻止冒泡
          if (event.target !== event.currentTarget) return;
          if (!dragId) return;
          event.preventDefault();
          dispatch({ type: 'reorderGroups', fromId: dragId, toIndex: groups.length - 1 });
          setDragId(null);
          setDropEdge(null);
        }}
      >
        {groups.map((g) => {
          const c = counts.get(g.id) ?? { active: 0, total: 0 };
          const selected = g.id === activeGroupId;
          const isRenaming = g.id === renamingGroupId;
          const isDragging = g.id === dragId;
          const dropClass =
            dropEdge?.id === g.id && !isDragging ? ` is-drop-${dropEdge.edge}` : '';

          if (isRenaming) {
            return (
              <div className="group-item group-item--editing" key={g.id}>
                <span className="group-item__dot" style={{ background: g.color }} />
                <input
                  autoFocus
                  className="input input--sm group-item__rename"
                  value={renameDraft}
                  onChange={(e) => setRenameDraft(e.target.value)}
                  onBlur={commitRename}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') commitRename();
                    if (e.key === 'Escape') onRenameEnd();
                  }}
                />
              </div>
            );
          }

          return (
            <button
              key={g.id}
              type="button"
              className={`group-item ${selected ? 'group-item--active' : ''}${isDragging ? ' is-dragging' : ''}${dropClass}`}
              title={describeRule(g.rule)}
              draggable
              onClick={() => onSelect(g.id)}
              onDragStart={(event) => {
                event.dataTransfer.effectAllowed = 'move';
                event.dataTransfer.setData('text/plain', g.id);
                setDragId(g.id);
              }}
              onDragOver={(event) => {
                if (!dragId || dragId === g.id) return;
                event.preventDefault();
                const rect = event.currentTarget.getBoundingClientRect();
                const edge = event.clientY < rect.top + rect.height / 2 ? 'before' : 'after';
                setDropEdge({ id: g.id, edge });
              }}
              onDrop={(event) => {
                event.preventDefault();
                event.stopPropagation();
                handleDrop(g.id);
              }}
              onDragEnd={() => {
                setDragId(null);
                setDropEdge(null);
              }}
              onContextMenu={(event) => {
                event.preventDefault();
                onRequestMenu(g, event.clientX, event.clientY);
              }}
            >
              <span className="group-item__dot" style={{ background: g.color }} />
              <span className="group-item__name">{g.name}</span>
              <span
                className={`group-item__badge ${c.active === 0 ? 'group-item__badge--muted' : ''}`}
              >
                {c.active}
              </span>
            </button>
          );
        })}
      </nav>

      {creating ? (
        <div className="sidebar__new">
          <input
            autoFocus
            className="input input--sm"
            value={draft}
            placeholder="分组名称"
            onChange={(e) => setDraft(e.target.value)}
            onBlur={commit}
            onKeyDown={(e) => {
              if (e.key === 'Enter') commit();
              if (e.key === 'Escape') {
                setDraft('');
                setCreating(false);
              }
            }}
          />
        </div>
      ) : (
        <button type="button" className="btn btn--dashed" onClick={() => setCreating(true)}>
          <IconPlus width={14} height={14} />
          新建分组
        </button>
      )}

      <div className="sidebar__foot">
        <span className={`save-dot save-dot--${saveState}`} />
        <span className="sidebar__foot-text">
          {saveState === 'saving' && '正在保存…'}
          {saveState === 'saved' && '已保存到本地'}
          {saveState === 'error' && '保存失败'}
          {saveState === 'idle' && '数据存于本地'}
        </span>
        {dataPath && (
          <span className="sidebar__path" title={dataPath}>
            {dataPath}
          </span>
        )}
      </div>
    </aside>
  );
}
