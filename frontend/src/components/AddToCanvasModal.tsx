import React, { useState } from 'react';
import { LayoutGrid, Plus, X } from 'lucide-react';
import { useNoesis } from '../context/NoesisContext';
import { useCanvasBoards } from '../hooks/useCanvasBoards';
import { appendWorkspaceJournalEvent } from '../hooks/useCollectionsTasksJournal';

export const AddToCanvasModal: React.FC = () => {
  const {
    activeWorkspaceId,
    health,
    pendingCanvasItem,
    closeAddToCanvasModal,
    setActiveTab,
    setSelectedBoardId,
    pushNotification,
  } = useNoesis();

  const { boards, createBoard, addItemToBoard } = useCanvasBoards(
    activeWorkspaceId || 'demo-synthetic',
    health?.graph_revision || ''
  );

  const [targetBoardId, setTargetBoardId] = useState<string>('');
  const [newBoardTitle, setNewBoardTitle] = useState<string>('');
  const [createNew, setCreateNew] = useState<boolean>(boards.length === 0);

  if (!pendingCanvasItem) return null;

  const effectiveBoardId =
    !createNew && (targetBoardId || boards[0]?.board_id)
      ? targetBoardId || boards[0].board_id
      : '';

  const handleConfirm = (openBoardAfter: boolean) => {
    let boardId = effectiveBoardId;
    let boardTitle = boards.find((b) => b.board_id === boardId)?.title || '';

    if (createNew || !boardId) {
      const created = createBoard({
        title: newBoardTitle.trim() || `Board: ${pendingCanvasItem.title.slice(0, 42)}`,
        description: `Created while adding ${pendingCanvasItem.nodeType.toLowerCase()} item.`,
      });
      boardId = created.board_id;
      boardTitle = created.title;
      appendWorkspaceJournalEvent({
        workspaceId: activeWorkspaceId,
        scopeId: boardId,
        eventType: 'canvas_created',
        summary: `Created board "${boardTitle}"`,
        referencedIds: [boardId],
      });
    }

    const res = addItemToBoard(boardId, pendingCanvasItem);
    appendWorkspaceJournalEvent({
      workspaceId: activeWorkspaceId,
      scopeId: boardId,
      eventType: 'canvas_updated',
      summary: res.duplicate
        ? `Item already present on "${boardTitle}": ${pendingCanvasItem.title}`
        : `Added ${pendingCanvasItem.nodeType} to "${boardTitle}": ${pendingCanvasItem.title}`,
      referencedIds: pendingCanvasItem.referenceId ? [pendingCanvasItem.referenceId] : [],
    });

    pushNotification({
      title: res.duplicate ? 'Already on Investigation Canvas' : 'Added to Investigation Canvas',
      message: res.duplicate
        ? `"${pendingCanvasItem.title}" is already linked on board "${boardTitle}".`
        : `Added "${pendingCanvasItem.title}" (${pendingCanvasItem.nodeType}) to "${boardTitle}".`,
      tone: 'success',
      actionTab: 'canvas',
      actionLabel: 'Open Canvas',
    });

    setSelectedBoardId(boardId);
    closeAddToCanvasModal();
    if (openBoardAfter) {
      setActiveTab('canvas');
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Add to Investigation Canvas"
    >
      <div className="w-full max-w-md rounded-xl border border-[#343430] bg-[#1B1B19] p-5 space-y-4 shadow-2xl">
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-[#D97757]/15 border border-[#D97757]/35 flex items-center justify-center text-[#D97757]">
              <LayoutGrid className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-[14.5px] font-semibold text-[#F0EEE6]">
                Add to Investigation Canvas
              </h3>
              <p className="text-[11px] text-[#8C8A82]">
                Preserves backend identifiers &amp; graph revision ({health?.graph_revision || 'current'})
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={closeAddToCanvasModal}
            aria-label="Close modal"
            className="p-1 rounded text-[#8C8A82] hover:text-[#F0EEE6]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-3 rounded-lg border border-[#343430] bg-[#141413] space-y-1">
          <div className="flex items-center justify-between gap-2 text-[10px] font-mono">
            <span className="px-1.5 py-0.5 rounded bg-[#D97757]/15 text-[#D97757]">
              {pendingCanvasItem.nodeType}
            </span>
            {pendingCanvasItem.referenceId && (
              <span className="text-[#7E7C75] truncate">{pendingCanvasItem.referenceId}</span>
            )}
          </div>
          <div className="text-[13px] font-medium text-[#F0EEE6]">{pendingCanvasItem.title}</div>
          {pendingCanvasItem.subtitle && (
            <div className="text-[11.5px] text-[#A6A59F] line-clamp-2">
              {pendingCanvasItem.subtitle}
            </div>
          )}
        </div>

        <div className="space-y-2.5">
          {boards.length > 0 && (
            <label className="flex items-center gap-2 text-[12px] text-[#E6E4DC] cursor-pointer">
              <input
                type="radio"
                checked={!createNew}
                onChange={() => setCreateNew(false)}
                className="accent-[#D97757]"
              />
              <span>Add to existing board</span>
            </label>
          )}

          {!createNew && boards.length > 0 && (
            <select
              aria-label="Target investigation board"
              value={effectiveBoardId}
              onChange={(e) => setTargetBoardId(e.target.value)}
              className="w-full px-3 py-2 rounded-lg bg-[#141413] border border-[#343430] text-[12.5px] text-[#F0EEE6]"
            >
              {boards.map((b) => (
                <option key={b.board_id} value={b.board_id}>
                  {b.title} ({b.nodes.length} items)
                </option>
              ))}
            </select>
          )}

          <label className="flex items-center gap-2 text-[12px] text-[#E6E4DC] cursor-pointer">
            <input
              type="radio"
              checked={createNew || boards.length === 0}
              onChange={() => setCreateNew(true)}
              className="accent-[#D97757]"
            />
            <span className="flex items-center gap-1">
              <Plus className="w-3.5 h-3.5 text-[#D97757]" />
              Create new investigation board
            </span>
          </label>

          {(createNew || boards.length === 0) && (
            <input
              type="text"
              aria-label="New investigation board title"
              value={newBoardTitle}
              onChange={(e) => setNewBoardTitle(e.target.value)}
              placeholder={`Board: ${pendingCanvasItem.title.slice(0, 36)}`}
              className="w-full px-3 py-2 rounded-lg bg-[#141413] border border-[#343430] text-[12.5px] text-[#F0EEE6]"
            />
          )}
        </div>

        <div className="flex items-center justify-end gap-2 pt-2 border-t border-[#2E2E2A]">
          <button
            type="button"
            onClick={closeAddToCanvasModal}
            className="px-3 py-1.5 rounded-lg border border-[#343430] text-[12px] text-[#A6A59F] hover:text-[#F0EEE6]"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={() => handleConfirm(false)}
            className="px-3 py-1.5 rounded-lg bg-[#242422] hover:bg-[#30302C] border border-[#343430] text-[12px] text-[#F0EEE6]"
          >
            Add Item
          </button>
          <button
            type="button"
            onClick={() => handleConfirm(true)}
            className="px-3 py-1.5 rounded-lg bg-[#D97757] hover:bg-[#e18566] text-[#141413] text-[12px] font-semibold"
          >
            Add &amp; Open Board
          </button>
        </div>
      </div>
    </div>
  );
};
