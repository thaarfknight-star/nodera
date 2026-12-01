/** Unlimited Undo/Redo history with drag/edit transaction coalescing. */
export interface HistoryState<T> {
  past: T[];
  present: T;
  future: T[];
  transactionStart: T | null;
}

export function createHistory<T>(initial: T): HistoryState<T> {
  return {
    past: [],
    present: initial,
    future: [],
    transactionStart: null,
  };
}

export function commitChange<T>(state: HistoryState<T>, next: T): HistoryState<T> {
  if (state.transactionStart !== null) {
    // Inside an active transaction (e.g. dragging): update present live without flooding past
    return {
      ...state,
      present: next,
    };
  }
  return {
    past: [...state.past, state.present],
    present: next,
    future: [],
    transactionStart: null,
  };
}

export function beginTransaction<T>(state: HistoryState<T>): HistoryState<T> {
  if (state.transactionStart !== null) return state;
  return {
    ...state,
    transactionStart: state.present,
  };
}

export function endTransaction<T>(state: HistoryState<T>): HistoryState<T> {
  if (state.transactionStart === null) return state;
  if (state.transactionStart === state.present) {
    return { ...state, transactionStart: null };
  }
  return {
    past: [...state.past, state.transactionStart],
    present: state.present,
    future: [],
    transactionStart: null,
  };
}

export function resetHistory<T>(next: T): HistoryState<T> {
  return createHistory(next);
}

export function undoHistory<T>(state: HistoryState<T>): HistoryState<T> {
  if (state.past.length === 0) return state;
  const previous = state.past[state.past.length - 1];
  return {
    past: state.past.slice(0, -1),
    present: previous,
    future: [state.present, ...state.future],
    transactionStart: null,
  };
}

export function redoHistory<T>(state: HistoryState<T>): HistoryState<T> {
  if (state.future.length === 0) return state;
  const [next, ...rest] = state.future;
  return {
    past: [...state.past, state.present],
    present: next,
    future: rest,
    transactionStart: null,
  };
}
