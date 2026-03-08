import { useState, useEffect } from 'react';

export type TodoItem = {
  id: string;
  title: string;
  description: string | null;
  completed: boolean;
  isAiGenerated?: boolean;
  category?: string;
  createdAt?: string;
};

type TodoListProps = {
  todos: TodoItem[];
  onToggle: (id: string, completed: boolean) => void;
  onAdd: (title: string, description: string) => void;
  onDelete?: (id: string) => void;
  isExpanded: boolean;
  onToggleExpand: () => void;
  type?: 'profile' | 'application';
  loading?: boolean;
  /** Shown when loading (e.g. "Updating tasks..." during profile recalc). */
  loadingMessage?: string;
  onGenerateAI?: () => void;
  generatingAI?: boolean;
  /** Clear all pending (incomplete) tasks; shown in overlay when there are pending todos */
  onClearAllPending?: () => void;
  title?: string;
  /** When true, used inside an overlay: redesigned light theme, high contrast, no outer card */
  inOverlay?: boolean;
};

export default function TodoList({
  todos,
  onToggle,
  onAdd,
  onDelete,
  isExpanded,
  onToggleExpand,
  loading = false,
  loadingMessage,
  onGenerateAI,
  generatingAI = false,
  onClearAllPending,
  title = 'To-Do List',
  inOverlay = false,
}: TodoListProps) {
  const loadingLabel = loadingMessage ?? (generatingAI ? 'AI is generating your tasks...' : 'Loading...');
  const [showAddModal, setShowAddModal] = useState(false);
  const [addTitle, setAddTitle] = useState('');
  const [addDescription, setAddDescription] = useState('');
  /** 'pending' | 'completed' – switch view so completed tasks are always visible */
  const [viewMode, setViewMode] = useState<'pending' | 'completed'>('pending');

  const pending = todos.filter((t) => !t.completed);
  const completed = todos.filter((t) => t.completed);
  const completedCount = completed.length;
  const totalCount = todos.length;

  // When all tasks become completed, switch to Completed view so user sees the list
  useEffect(() => {
    if (totalCount > 0 && completedCount === totalCount) setViewMode('completed');
  }, [totalCount, completedCount]);

  const handleSubmitAdd = () => {
    const t = addTitle.trim();
    if (!t) return;
    onAdd(t, addDescription.trim());
    setAddTitle('');
    setAddDescription('');
    setShowAddModal(false);
  };

  const showContent = inOverlay || isExpanded;

  // Redesigned overlay mode: high contrast, task cards, clear sections
  if (inOverlay) {
    return (
      <div className="flex flex-col h-full bg-white antialiased">
        {/* Header: icon, title, progress badge */}
        <div className="shrink-0 px-6 pt-4 pb-2">
          <div className="flex items-center justify-between flex-wrap gap-3">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-lg bg-orange-100 flex items-center justify-center shrink-0">
                <svg className="w-6 h-6 text-orange-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2" />
                </svg>
              </div>
              <div>
                <h2 className="text-lg font-bold text-gray-900">{title}</h2>
                <span className="inline-block mt-1 px-2 py-0.5 rounded-full text-xs font-semibold bg-gray-200 text-gray-700">
                  {completedCount}/{totalCount}
                </span>
              </div>
            </div>
            <div className="flex items-center gap-2">
              {onGenerateAI && (
                <button
                  type="button"
                  onClick={onGenerateAI}
                  disabled={generatingAI}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-60 transition-colors"
                >
                  {generatingAI ? (
                    <span className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                  ) : (
                    <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden>
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 3v4M3 5h4M6 17v4m-2-2h4m5-16l2.286 6.857L21 12l-5.714 2.143L13 21l-2.286-6.857L5 12l5.714-2.143L13 3z" />
                    </svg>
                  )}
                  Generate AI
                </button>
              )}
              {onClearAllPending && pending.length > 0 && (
                <button
                  type="button"
                  onClick={onClearAllPending}
                  className="rounded-lg border border-red-200 px-4 py-2 text-sm font-medium text-red-700 bg-red-50 hover:bg-red-100 transition-colors"
                >
                  Clear all pending
                </button>
              )}
              <button
                type="button"
                onClick={() => setShowAddModal(true)}
                className="rounded-lg border border-gray-300 px-4 py-2 text-sm font-medium text-gray-700 bg-white hover:bg-gray-50 transition-colors"
              >
                + Add Task
              </button>
            </div>
          </div>
          {/* Pending | Completed – always visible so you can switch and see completed tasks */}
          {!loading && !generatingAI && totalCount > 0 && (
            <div className="flex gap-1 p-1 mt-3 rounded-lg bg-gray-100 border border-gray-200">
              <button
                type="button"
                onClick={() => setViewMode('pending')}
                className={`flex-1 rounded-md px-4 py-2.5 text-sm font-medium transition-colors ${
                  viewMode === 'pending'
                    ? 'bg-white text-gray-900 shadow-sm border border-gray-200'
                    : 'text-gray-600 hover:text-gray-900'
                }`}
              >
                Pending ({pending.length})
              </button>
              <button
                type="button"
                onClick={() => setViewMode('completed')}
                className={`flex-1 rounded-md px-4 py-2.5 text-sm font-medium transition-colors ${
                  viewMode === 'completed'
                    ? 'bg-white text-gray-900 shadow-sm border border-gray-200'
                    : 'text-gray-600 hover:text-gray-900'
                }`}
              >
                Completed ({completedCount})
              </button>
            </div>
          )}
        </div>

        {/* Content */}
        <div className="flex-1 min-h-0 overflow-y-auto px-6 pb-6 custom-scrollbar">
          {loading || generatingAI ? (
            <div className="flex flex-col items-center justify-center py-16">
              <div className="w-12 h-12 rounded-full border-2 border-blue-200 border-t-blue-600 animate-spin mb-4" />
              <p className="text-sm font-semibold text-gray-700">
                {loadingLabel}
              </p>
            </div>
          ) : totalCount === 0 ? (
            <div className="flex flex-col items-center justify-center py-16 text-center">
              <div className="w-16 h-16 rounded-full bg-gray-100 flex items-center justify-center mb-4">
                <svg className="w-8 h-8 text-gray-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M20 13V6a2 2 0 00-2-2H6a2 2 0 00-2 2v7m16 0v5a2 2 0 01-2 2H6a2 2 0 01-2-2v-5m16 0h-2.586a1 1 0 00-.707.293l-2.414 2.414a1 1 0 01-.707.293h-3.172a1 1 0 01-.707-.293l-2.414-2.414A1 1 0 006.586 13H4" />
                </svg>
              </div>
              <p className="text-base font-semibold text-gray-900 mb-1">No tasks yet</p>
              <p className="text-sm text-gray-600 mb-6">Generate tasks with AI or add your own.</p>
              <div className="flex gap-2">
                {onGenerateAI && (
                  <button
                    type="button"
                    onClick={onGenerateAI}
                    disabled={generatingAI}
                    className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700"
                  >
                    Generate AI Tasks
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setShowAddModal(true)}
                  className="rounded-lg border border-gray-300 px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50"
                >
                  + Add Task
                </button>
              </div>
            </div>
          ) : totalCount > 0 ? (
            <>
              {/* List for selected view (tabs are in header above) */}
              {viewMode === 'pending' ? (
                <div className="space-y-3 border border-gray-200 rounded-lg p-4 mt-4">
                  {pending.length === 0 ? (
                    <div className="flex flex-col items-center justify-center py-12 text-center">
                      <p className="text-sm font-semibold text-gray-700 mb-1">No pending tasks</p>
                      <p className="text-sm text-gray-500">All {completedCount} task{completedCount !== 1 ? 's' : ''} completed. Use the <strong>Completed</strong> tab above to see them.</p>
                    </div>
                  ) : (
                    pending.map((todo) => (
                      <TodoRow
                        key={todo.id}
                        todo={todo}
                        onToggle={onToggle}
                        onDelete={onDelete}
                        variant="overlay"
                      />
                    ))
                  )}
                </div>
              ) : (
                <div className="space-y-3 border border-gray-200 rounded-lg p-4 mt-4">
                  {completed.length === 0 ? (
                    <p className="text-sm text-gray-500 py-4">No completed tasks yet</p>
                  ) : (
                    completed.map((todo) => (
                      <TodoRow
                        key={todo.id}
                        todo={todo}
                        onToggle={onToggle}
                        onDelete={onDelete}
                        variant="overlay"
                      />
                    ))
                  )}
                </div>
              )}
            </>
          ) : null}
        </div>

        {/* Add Task Modal - light theme */}
        {showAddModal && (
          <div className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-black/50">
            <div className="bg-white border border-gray-200 rounded-2xl p-6 w-full max-w-md shadow-2xl">
              <h3 className="text-lg font-bold text-gray-900 mb-4">Add Task</h3>
              <div className="space-y-4">
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">Title</label>
                  <input
                    type="text"
                    value={addTitle}
                    onChange={(e) => setAddTitle(e.target.value)}
                    placeholder="Task title"
                    className="w-full px-4 py-2.5 rounded-lg border border-gray-300 text-gray-900 placeholder-gray-400 focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">Description (optional)</label>
                  <textarea
                    value={addDescription}
                    onChange={(e) => setAddDescription(e.target.value)}
                    placeholder="Task description"
                    rows={3}
                    className="w-full px-4 py-2.5 rounded-lg border border-gray-300 text-gray-900 placeholder-gray-400 focus:ring-2 focus:ring-blue-500 focus:border-transparent resize-none"
                  />
                </div>
              </div>
              <div className="flex justify-end gap-2 mt-6">
                <button
                  type="button"
                  onClick={() => {
                    setShowAddModal(false);
                    setAddTitle('');
                    setAddDescription('');
                  }}
                  className="px-4 py-2 rounded-lg border border-gray-300 text-gray-700 font-medium hover:bg-gray-50"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleSubmitAdd}
                  disabled={!addTitle.trim()}
                  className="px-4 py-2 rounded-lg bg-blue-600 text-white font-medium hover:bg-blue-700 disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  Add
                </button>
              </div>
            </div>
          </div>
        )}

        <style>{`
          .custom-scrollbar::-webkit-scrollbar { width: 6px; }
          .custom-scrollbar::-webkit-scrollbar-track { background: #f3f4f6; border-radius: 10px; }
          .custom-scrollbar::-webkit-scrollbar-thumb { background: #d1d5db; border-radius: 10px; }
          .custom-scrollbar::-webkit-scrollbar-thumb:hover { background: #9ca3af; }
        `}</style>
      </div>
    );
  }

  // Original inline/card mode (e.g. collapsed dashboard card)
  return (
    <div className="bg-white/5 border border-white/10 rounded-2xl overflow-hidden sticky top-24 hover:border-white/20 transition-all">
      <div className="p-6 pb-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center space-x-3">
            <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-orange-500 to-red-500 flex items-center justify-center">
              <svg className="w-5 h-5 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2" />
              </svg>
            </div>
            <h2 className="text-xl font-bold text-white">{title}</h2>
          </div>
          <div className="flex items-center gap-2">
            <span className="px-3 py-1 bg-blue-100 text-blue-700 rounded-full text-xs font-bold">
              {completedCount}/{totalCount}
            </span>
            {!inOverlay && (
              <button
                type="button"
                onClick={onToggleExpand}
                className="p-2 rounded-lg border border-gray-300 hover:bg-gray-100 transition"
                aria-label={isExpanded ? 'Collapse' : 'Expand'}
              >
                <svg
                  className={`w-5 h-5 text-gray-600 transition-transform ${isExpanded ? 'rotate-180' : ''}`}
                  fill="none"
                  stroke="currentColor"
                  viewBox="0 0 24 24"
                >
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
                </svg>
              </button>
            )}
          </div>
        </div>
        <div className="w-full h-2 bg-gray-200 rounded-full mt-4">
          <div
            className="h-2 bg-blue-600 rounded-full transition-all duration-500"
            style={{ width: `${totalCount > 0 ? (completedCount / totalCount) * 100 : 0}%` }}
          />
        </div>
      </div>

      {showContent && (
        <div className="px-6 pb-6 space-y-5 overflow-y-auto max-h-[600px] custom-scrollbar pr-2">
          {loading || generatingAI ? (
            <div className="text-center py-12">
              <div className="inline-flex justify-center w-12 h-12 rounded-full border-2 border-blue-200 border-t-blue-600 animate-spin mb-4" />
              <p className="text-sm font-semibold text-gray-700">
                {loadingLabel}
              </p>
            </div>
          ) : (
            <>
              <div className="flex flex-wrap items-center gap-2">
                {onGenerateAI && (
                  <button
                    type="button"
                    onClick={onGenerateAI}
                    disabled={generatingAI}
                    className="px-4 py-2 text-sm font-medium rounded-lg bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-60"
                  >
                    Generate AI
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setShowAddModal(true)}
                  className="px-4 py-2 text-sm font-medium rounded-lg border border-gray-300 text-gray-700 hover:bg-gray-50"
                >
                  + Add Task
                </button>
              </div>
              <div className="space-y-5">
                <div className="min-w-0">
                  <span className="text-sm font-semibold text-gray-700 flex items-center gap-2 mb-3">
                    Pending ({pending.length})
                  </span>
                  <div className="space-y-3">
                    {pending.length === 0 ? (
                      <p className="text-sm text-gray-500 py-4">No pending tasks</p>
                    ) : (
                      pending.map((todo) => (
                        <TodoRow key={todo.id} todo={todo} onToggle={onToggle} onDelete={onDelete} variant="card" />
                      ))
                    )}
                  </div>
                </div>
                <div className="min-w-0">
                  <span className="text-sm font-semibold text-gray-600 flex items-center gap-2 mb-3">
                    Completed ({completed.length})
                  </span>
                  <div className="space-y-3">
                    {completed.length === 0 ? (
                      <p className="text-sm text-gray-500 py-2">No completed tasks yet</p>
                    ) : (
                      completed.map((todo) => (
                        <TodoRow key={todo.id} todo={todo} onToggle={onToggle} onDelete={onDelete} variant="card" />
                      ))
                    )}
                  </div>
                </div>
              </div>
            </>
          )}
        </div>
      )}

      {showAddModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm">
          <div className="bg-white border border-gray-200 rounded-2xl p-6 w-full max-w-md shadow-xl">
            <h3 className="text-lg font-bold text-gray-900 mb-4">Add Task</h3>
            <div className="space-y-4">
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Title</label>
                <input
                  type="text"
                  value={addTitle}
                  onChange={(e) => setAddTitle(e.target.value)}
                  placeholder="Task title"
                  className="w-full px-4 py-2.5 rounded-lg border border-gray-300 text-gray-900 placeholder-gray-400 focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Description (optional)</label>
                <textarea
                  value={addDescription}
                  onChange={(e) => setAddDescription(e.target.value)}
                  placeholder="Task description"
                  rows={3}
                  className="w-full px-4 py-2.5 rounded-lg border border-gray-300 text-gray-900 placeholder-gray-400 focus:ring-2 focus:ring-blue-500 focus:border-transparent resize-none"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2 mt-6">
              <button
                type="button"
                onClick={() => {
                  setShowAddModal(false);
                  setAddTitle('');
                  setAddDescription('');
                }}
                className="px-4 py-2 rounded-lg border border-gray-300 text-gray-700 font-medium hover:bg-gray-50"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleSubmitAdd}
                disabled={!addTitle.trim()}
                className="px-4 py-2 rounded-lg bg-blue-600 text-white font-medium hover:bg-blue-700 disabled:opacity-50 disabled:cursor-not-allowed"
              >
                Add
              </button>
            </div>
          </div>
        </div>
      )}

      <style>{`
        .custom-scrollbar::-webkit-scrollbar { width: 6px; }
        .custom-scrollbar::-webkit-scrollbar-track { background: #f3f4f6; border-radius: 10px; }
        .custom-scrollbar::-webkit-scrollbar-thumb { background: #d1d5db; border-radius: 10px; }
      `}</style>
    </div>
  );
}

function TodoRow({
  todo,
  onToggle,
  onDelete,
  variant,
}: {
  todo: TodoItem;
  onToggle: (id: string, completed: boolean) => void;
  onDelete?: (id: string) => void;
  variant: 'overlay' | 'card';
}) {
  const isOverlay = variant === 'overlay';

  if (isOverlay) {
    return (
      <div
        className={`group rounded-lg border transition-all duration-200 ${
          todo.completed
            ? 'bg-gray-50 border-gray-200 opacity-60'
            : 'bg-white border-gray-200 hover:shadow-md hover:border-gray-300'
        }`}
      >
        <div className="flex items-start gap-3 p-4">
          <button
            type="button"
            onClick={() => onToggle(todo.id, todo.completed)}
            className={`mt-0.5 w-5 h-5 rounded flex items-center justify-center flex-shrink-0 border-2 transition-all focus:outline-none focus:ring-2 focus:ring-blue-500 focus:ring-offset-2 ${
              todo.completed
                ? 'bg-blue-600 border-blue-600'
                : 'border-gray-300 hover:border-blue-500'
            }`}
          >
            {todo.completed && (
              <svg className="w-3.5 h-3.5 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={3} d="M5 13l4 4L19 7" />
              </svg>
            )}
          </button>
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h3
                className={`text-base font-semibold leading-tight text-gray-900 ${
                  todo.completed ? 'line-through opacity-70' : ''
                }`}
              >
                {todo.title}
              </h3>
              {todo.isAiGenerated && (
                <span className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-xs font-medium bg-blue-100 text-blue-700">
                  <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 3v4M3 5h4M6 17v4m-2-2h4m5-16l2.286 6.857L21 12l-5.714 2.143L13 21l-2.286-6.857L5 12l5.714-2.143L13 3z" />
                  </svg>
                  AI
                </span>
              )}
            </div>
            {todo.description && (
              <p className={`text-sm mt-2 leading-relaxed ${todo.completed ? 'text-gray-500' : 'text-gray-600'}`}>
                {todo.description}
              </p>
            )}
          </div>
          {onDelete && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onDelete(todo.id);
              }}
              className="p-2 rounded-lg text-gray-400 hover:bg-red-50 hover:text-red-600 transition opacity-0 group-hover:opacity-100"
              title="Delete"
              aria-label="Delete task"
            >
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
              </svg>
            </button>
          )}
        </div>
      </div>
    );
  }

  // Card variant (inline)
  return (
    <div
      className={`rounded-lg border transition-all ${
        todo.completed ? 'bg-gray-50 border-gray-200 opacity-60' : 'bg-white border-gray-200 hover:shadow-md hover:border-gray-300'
      }`}
    >
      <div className="flex items-start gap-3 p-4">
        <button
          type="button"
          onClick={() => onToggle(todo.id, todo.completed)}
          className={`mt-0.5 w-5 h-5 rounded flex items-center justify-center flex-shrink-0 border-2 transition-all ${
            todo.completed ? 'bg-blue-600 border-blue-600' : 'border-gray-300 hover:border-blue-500'
          }`}
        >
          {todo.completed && (
            <svg className="w-3.5 h-3.5 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={3} d="M5 13l4 4L19 7" />
            </svg>
          )}
        </button>
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <h3 className={`text-base font-semibold text-gray-900 ${todo.completed ? 'line-through opacity-70' : ''}`}>
              {todo.title}
            </h3>
            {todo.isAiGenerated && (
              <span className="px-2 py-1 rounded-md text-xs font-medium bg-blue-100 text-blue-700">AI</span>
            )}
          </div>
          {todo.description && (
            <p className={`text-sm mt-2 text-gray-600 ${todo.completed ? 'text-gray-500' : ''}`}>
              {todo.description}
            </p>
          )}
        </div>
        {onDelete && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onDelete(todo.id);
            }}
            className="p-2 rounded-lg text-gray-400 hover:bg-red-50 hover:text-red-600"
            title="Delete"
            aria-label="Delete task"
          >
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16h16" />
            </svg>
          </button>
        )}
      </div>
    </div>
  );
}
