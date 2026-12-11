import { TaskManager } from 'sprut-loop';

export const awaiting = Symbol('awaiting');

type NoInferType<T> = [T][T extends any ? 0 : never];

type BaseManagement = {
  isArray: () => boolean;
  isReactive: () => boolean;
  isComputed: () => boolean;
  isAction: () => boolean;
  isEvent: () => boolean;
};

type GetComparableKeys<T> = (value: T) => Array<any>;

type ReactiveOptions = { force?: boolean };

type ReactiveManagement<T> = BaseManagement & {
  get: (getComparableKeys?: GetComparableKeys<T>) => T;
  set: (
    value: T | ((prevValue: T, pendingValue: T) => T),
    behavior?: ReactiveOptions
  ) => T;
  hushGet: () => T | typeof awaiting;
};

type ResolveComputedValue<
  T,
  HasAwaiting extends boolean,
> = HasAwaiting extends true ? T | typeof awaiting : T;

type ComputedManagement<
  T,
  HasAwaiting extends boolean = boolean,
> = BaseManagement & {
  get: (
    getComparableKeys?: GetComparableKeys<T>
  ) => ResolveComputedValue<T, HasAwaiting>;
  hushGet: () => ResolveComputedValue<T, HasAwaiting>;
  notify: (
    changes?: AnyReadableCell<any>,
    value?: any,
    behavior?: ReactiveOptions
  ) => boolean;
};

type ActionManagement = BaseManagement & {
  notify: () => void;
};

type EventManagement = BaseManagement & {
  listen: (eventName: string) => void;
  addHandler: (
    listener: (eventName: string, ...args: any[]) => void,
    eventName: string
  ) => void;
  notify: () => void;
};
type EventDescriptor = [
  eventName: string,
  eventMetaData?: { eventData: any[] },
];

type AnyReadableCell<T = any> = BaseManagement & {
  get: (getComparableKeys?: GetComparableKeys<T>) => T | typeof awaiting;
  hushGet: () => T | typeof awaiting;
};

type KeyDescriptor<T = any> = [
  AnyReadableCell<T>,
  (dependency: T) => Array<any>,
];

type ArrayCellOptions<D extends readonly unknown[] = any[]> = {
  keyDescriptors?: { [I in keyof D]: KeyDescriptor<D[I]> };
  watchOrder?: boolean;
};

type ArrayDecoratorOptions<T> = {
  getListCellId: (item: T, index: number, rawArray: T[]) => ArrayItemId;
  getListCellKey?: KeyDescriptor[];
};
type WhenArrayOptions = {
  isArray: true;
};

type ArrayLikeUpdateDetails = {
  added: ArrayItemId[];
  deleted: ArrayItemId[];
};

type ArrayDecorationManagement<
  Source extends { get: (...args: any[]) => any },
  Item,
> = Omit<Source, 'get'> & {
  get: (
    getComparableKeys?: GetComparableKeys<Item[]>
  ) => ReturnType<Source['get']>;
  getOrderById: (id: ArrayItemId) => number | null;
  watchOrderById: (id: ArrayItemId) => number | null;
  watchOrderByIdRelativeNeighbors: (id: ArrayItemId) => number | null;
  getIdByIndex: (id: number) => ArrayItemId | null;
  watchIdByIndex: (id: number) => ArrayItemId | null;
  getSortedIds: () => ArrayItemId[];
  watchSortedIds: () => ArrayItemId[];
  getItemCellById: (
    id: ArrayItemId,
    options?: ArrayCellOptions
  ) => ComputedManagement<Item>;
  getItemCellByIndex: (
    index: number,
    options?: Omit<ArrayCellOptions, 'watchOrder'>
  ) => ComputedManagement<Item | undefined>;
  getBindItemCellByIndex: (
    index: number,
    options?: ArrayCellOptions
  ) => ComputedManagement<Item>;
  getItemCells: (
    options?: Omit<ArrayCellOptions, 'watchOrder'>
  ) => ComputedManagement<Item>[];
  getBindItemCells: (options?: ArrayCellOptions) => ComputedManagement<Item>[];
  size: () => number;
  map: <NewItem>(
    mapHandler: (item: Item, index: number, array: Item[]) => NewItem
  ) => ArrayDecorationManagement<ComputedManagement<NewItem[]>, NewItem>;
  filter: (
    filterHandler: (item: Item, index: number, array: Item[]) => boolean
  ) => ArrayDecorationManagement<ComputedManagement<Item[]>, Item>;
  reduce: {
    <Acc extends { id: ArrayItemId }[]>(
      reduceHandler: (
        acc: Acc,
        item: Item,
        index: number,
        array: Item[]
      ) => Acc,
      initialValue: Acc | (() => Acc),
      options: Partial<ArrayDecoratorOptions<Acc[number]>> & WhenArrayOptions
    ): ArrayDecorationManagement<ComputedManagement<Acc>, Acc[number]>;
    <Acc extends any[]>(
      reduceHandler: (
        acc: Acc,
        item: Item,
        index: number,
        array: Item[]
      ) => Acc,
      initialValue: Acc | (() => Acc),
      options: ArrayDecoratorOptions<Acc[number]> & Partial<WhenArrayOptions>
    ): ArrayDecorationManagement<ComputedManagement<Acc>, Acc[number]>;
    <Acc>(
      reduceHandler: (
        acc: Acc,
        item: Item,
        index: number,
        array: Item[]
      ) => Acc,
      initialValue: Acc | (() => Acc)
    ): ComputedManagement<Acc>;
  };
  toSorted: Source extends ComputedManagement<Item[]>
    ? (
        sortHandler?: (a: Item, b: Item) => number
      ) => ArrayDecorationManagement<ComputedManagement<Item[]>, Item>
    : never;
  sort: Source extends ReactiveManagement<Item[]>
    ? (sortHandler?: (a: Item, b: Item) => number) => void
    : never;
  push: Source extends ReactiveManagement<Item[]>
    ? (...items: Item[]) => number
    : never;
  pop: Source extends ReactiveManagement<Item[]> ? () => Item : never;
  shift: Source extends ReactiveManagement<Item[]> ? () => Item : never;
  unshift: Source extends ReactiveManagement<Item[]>
    ? (...items: Item[]) => number
    : never;
  slice: (
    start?: number,
    end?: number
  ) => ArrayDecorationManagement<ComputedManagement<Item[]>, Item>;
  splice: Source extends ReactiveManagement<Item[]>
    ? | ((start: number, deleteCount?: number) => Item[])
      | ((start: number, deleteCount: number, ...items: Item[]) => Item[])
    : never;
  getUpdateDetails: () => ArrayLikeUpdateDetails;
  watchUpdateDetails: () => ArrayLikeUpdateDetails;
  watchAdded: () => ArrayItemId[];
  watchDeleted: () => ArrayItemId[];
};

type ListenerManagement<T = any> =
  ComputedManagement<T> | ActionManagement | EventManagement;

type Stack = {
  prev?: Stack;
  next?: Stack;
  data: {
    value: ListenerManagement<unknown>;
    comparableKeys?: WeakMap<AnyReadableCell<unknown>, any[][]>;
    getComparableKeys?: WeakMap<
      AnyReadableCell<unknown>,
      GetComparableKeys<any>[]
    >;
    id: number;
    unsubscribeDependencyHandler: Record<number, VoidFunction>;
  };
};

type ArrayItemId = string | number | symbol;

interface AwaitingPipe<T> {
  isAwaiting: true;
  callback: (
    put: (value: T | ((prev: T | typeof awaiting) => T)) => void
  ) => void | (() => void);
}

function isAwaiting<T>(val: T | AwaitingPipe<T>): val is AwaitingPipe<T> {
  return typeof val === 'object' && val !== null && 'isAwaiting' in val;
}

function isAwaitingSymbol<T>(val: T | typeof awaiting): val is typeof awaiting {
  return val === awaiting;
}

type CancelableAsyncResult<T = unknown> = {
  cancelAction: () => void;
  result?: T;
};
type UnwrapResult<R> = R extends CancelableAsyncResult<infer T> ? T | null : R;
function isCancelableResult(val: unknown): val is CancelableAsyncResult<any> {
  return (
    typeof val === 'object' &&
    val !== null &&
    'cancelAction' in val &&
    typeof (val as CancelableAsyncResult).cancelAction === 'function'
  );
}

export type UpdateTimingFunction = (
  callback: VoidFunction,
  priority: number[],
  uniqueKeys: Array<string | number>,
  getTaskManager: () => TaskManager
) => void;

export type StateMachineConfig = {
  updateTaskMethod?: UpdateTimingFunction;
  stateUpdatePriority?: number[];
  taskManager?: TaskManager;
};

const NO_WATCH = Symbol('NO_WATCH');

const positiveCheck = () => true as const;
const negativeCheck = () => false as const;

const defaultGetListCellId = (item: any) => item.id;

export function keyDescriptor<T>(
  cell: AnyReadableCell<T>,
  selector: (value: T) => Array<any>
): KeyDescriptor<T> {
  return [cell, selector];
}

enum UpdatePhasePriority {
  AssignValue = 10,
  RefreshStaticKeys = 20,
  ReindexArray = 30,
  ClearSubs = 40,
  RestoreSubs = 50,
  DeleteDynamicKeys = 60,
  ComputeAndEvents = 70,
  ExecActions = 80,
}

export function createStateMachine({
  updateTaskMethod,
  stateUpdatePriority,
  taskManager,
}: StateMachineConfig = {}) {
  if (!stateUpdatePriority?.length) {
    stateUpdatePriority = [0];
  }

  taskManager = taskManager ?? new TaskManager();

  const getTaskManager = () => taskManager;

  const updateLayer: UpdateTimingFunction =
    updateTaskMethod ||
    ((cb, priority, uniqueKeys) => taskManager.put(cb, priority, uniqueKeys));

  let idCount = 0;

  const activeInPhase: Record<number, number> = {};
  const scheduledKeys = new Set<string>();

  const hasPendingLowerPhases = (targetPhase: UpdatePhasePriority) => {
    for (const phase in activeInPhase) {
      if (Number(phase) < targetPhase && activeInPhase[phase] > 0) {
        return true;
      }
    }
    return false;
  };

  const scheduleTask = (
    callback: Parameters<UpdateTimingFunction>['0'],
    priority: [UpdatePhasePriority, ...number[]],
    uniqueKeys: number[]
  ) => {
    const phase = priority[0];
    const dedupKey = `${phase}:${uniqueKeys.join(':')}`;

    // Увеличиваем счётчик только если задача с таким ключом ещё не висит в очереди
    if (!scheduledKeys.has(dedupKey)) {
      scheduledKeys.add(dedupKey);
      activeInPhase[phase] = (activeInPhase[phase] ?? 0) + 1;
    }

    const wrappedCallback = () => {
      // Если это ExecActions, но в младших фазах (AssignValue, Compute) ещё есть работа —
      // просто переносим себя на следующий виток микротаски, не снимая со счётчика:
      if (
        phase === UpdatePhasePriority.ExecActions &&
        hasPendingLowerPhases(phase)
      ) {
        updateLayer(
          wrappedCallback,
          [...stateUpdatePriority, ...priority],
          [phase, ...uniqueKeys],
          getTaskManager
        );
        return;
      }

      scheduledKeys.delete(dedupKey);
      activeInPhase[phase] = Math.max(0, (activeInPhase[phase] ?? 1) - 1);
      callback();
    };

    updateLayer(
      wrappedCallback,
      [...stateUpdatePriority, ...priority],
      [phase, ...uniqueKeys],
      getTaskManager
    );
  };

  let stack: Stack | undefined;

  function addStack(
    value: ListenerManagement<unknown>,
    id: number,
    stackData?: Stack['data']
  ) {
    stack = {
      prev: stack,
      data: stackData ?? { value, id, unsubscribeDependencyHandler: {} },
    };

    if (stack.prev) {
      stack.prev.next = stack;
    }
  }

  function popStack() {
    stack = stack?.prev;

    if (stack) {
      stack.next = undefined;
    }
  }

  function decorateLikeArray<
    Item,
    T extends Array<Item>,
    S extends ReactiveManagement<T> | ComputedManagement<T>,
  >(
    management: ArrayDecorationManagement<S, Item>,
    getRawArray: () => T,
    { getListCellId, getListCellKey }: ArrayDecoratorOptions<Item>,
    subs: Set<Stack['data']>,
    cellId: number,
    getStackData?: () => Stack['data']
  ) {
    const rawArray = getRawArray();
    let mapById: Record<ArrayItemId, Item> = {};
    let idMapByIndex: Record<number, ArrayItemId> = {};
    let cellMapById: Record<ArrayItemId, ComputedManagement<Item>> = {};
    let cellMapByIndex: Record<number, ComputedManagement<Item>> = {};
    let cellMapByMapHandler: WeakMap<
      Function,
      ArrayDecorationManagement<ComputedManagement<any[]>, any>
    > = new WeakMap();
    let cellMapByFilterHandler: WeakMap<
      Function,
      ArrayDecorationManagement<ComputedManagement<any[]>, any>
    > = new WeakMap();
    const sortedIds = new Map<ArrayItemId, number>();
    const lastUpdateDetails: ArrayLikeUpdateDetails = {
      added: [],
      deleted: [],
    };

    for (let i = 0; i < rawArray.length; i++) {
      const item = rawArray[i];

      const id = getListCellId(item, i, rawArray);

      mapById[id] = item;
      idMapByIndex[i] = id;

      sortedIds.set(id, i);
      lastUpdateDetails.added.push(id);
    }

    // Если усложнять функцию, то в ключах внутри getItemCellById нвдо дёргать будет management.getOrderById вместо прямого доступа к sortedIds
    management.getOrderById = (id) => sortedIds.get(id) ?? null;
    management.watchOrderById = (id) => {
      management.get(() => [id, sortedIds.get(id) ?? null]);

      return sortedIds.get(id) ?? null;
    };
    management.watchOrderByIdRelativeNeighbors = (id) => {
      const getNeighbors = () => {
        const idx = sortedIds.get(id);

        if (idx === undefined) return [];

        return [
          id,
          idMapByIndex[idx - 1] ?? null,
          idMapByIndex[idx + 1] ?? null,
        ];
      };

      management.get(getNeighbors);

      return sortedIds.get(id) ?? null;
    };

    management.getIdByIndex = (index) => idMapByIndex[index] ?? null;
    management.watchIdByIndex = (index) => {
      management.get(() => [index, idMapByIndex[index] ?? null]);

      return idMapByIndex[index] ?? null;
    };

    const cachedSortedIdsResult: ArrayItemId[] = [];
    management.getSortedIds = () => {
      if (!cachedSortedIdsResult.length) {
        for (let i in idMapByIndex) {
          cachedSortedIdsResult[Number(i)] = idMapByIndex[i];
        }
      }

      return [...cachedSortedIdsResult];
    };
    management.watchSortedIds = () => {
      management.get(() => [addedVersion, deletedVersion, sortedVersion]);

      return management.getSortedIds();
    };

    management.getItemCellById = (
      id,
      { keyDescriptors = [], watchOrder = false } = {}
    ) => {
      const cachedComputed = cellMapById[id];

      if (cachedComputed) {
        return cachedComputed;
      }

      const hasCustomKeys = Boolean(
        getListCellKey?.length || keyDescriptors.length
      );

      return (cellMapById[id] = computedCell(
        (() => {
          if (id in mapById) {
            management.get();
          }

          return mapById[id];
        }) as () => any,
        {
          //force: watchOrder,
          keyDescriptors:
            getListCellKey?.length || keyDescriptors?.length || watchOrder
              ? [
                  [
                    management,
                    () => [
                      hasCustomKeys ? id in mapById : mapById[id],
                      watchOrder ? sortedIds.get(id) : NO_WATCH,
                    ],
                  ],
                  ...(getListCellKey ?? []),
                  ...keyDescriptors,
                ]
              : undefined,
        }
      ));
    };

    management.getBindItemCellByIndex = (index, options) =>
      management.getItemCellById(idMapByIndex[index], {
        ...options,
        watchOrder: true,
      });

    management.getItemCellByIndex = (
      index,
      { keyDescriptors = [] } = { keyDescriptors: [] }
    ) => {
      const cachedComputed = cellMapByIndex[index];

      if (cachedComputed) {
        return cachedComputed;
      }

      return (cellMapByIndex[index] = computedCell(
        (() => {
          management.get();

          return mapById[idMapByIndex[index]];
        }) as () => any,
        {
          keyDescriptors: [...(getListCellKey ?? []), ...keyDescriptors],
        }
      ));
    };

    management.getItemCells = (options) => {
      const result = [];

      for (let i = 0; i < getRawArray().length; i++) {
        result.push(management.getItemCellByIndex(i, options));
      }

      return result as ComputedManagement<Item>[];
    };

    management.getBindItemCells = (options) => {
      const result: ComputedManagement<Item>[] = [];

      for (let i = 0; i < getRawArray().length; i++) {
        const cell = management.getBindItemCellByIndex(i, options);
        if (cell) {
          result.push(cell);
        }
      }

      return result;
    };

    management.size = () => {
      if (stack) {
        subs.add(stack.data);
      }

      // @ts-ignore
      return management.get((arr) => [arr.length ?? 0]).length ?? 0;
    };

    // Можно сделать механизм передачи функции как возвращаемое из mapHandler для проброса вычисления зависимостей на уровень реактивности элемента
    management.map = (mapHandler) => {
      const cachedComputed = cellMapByMapHandler.get(mapHandler);

      if (cachedComputed) {
        return cachedComputed;
      }

      const forChache = computedCell(
        () => {
          const val = management.get();

          return isAwaitingSymbol(val) ? ([] as any) : val.map(mapHandler);
        },
        {
          getListCellId: getListCellId as any,
          getListCellKey,
          isArray: true,
        }
      );

      cellMapByMapHandler.set(mapHandler, forChache);

      return forChache;
    };

    management.filter = (filterHandler) => {
      const cachedComputed = cellMapByFilterHandler.get(filterHandler);

      if (cachedComputed) {
        return cachedComputed;
      }

      const forChache = computedCell(
        () => {
          const val = management.get();

          return isAwaitingSymbol(val)
            ? ([] as any)
            : val.filter(filterHandler);
        },
        {
          getListCellId: getListCellId as any,
          getListCellKey,
          isArray: true,
        }
      );

      cellMapByFilterHandler.set(filterHandler, forChache);

      return forChache;
    };

    management.reduce = ((
      reduceHandler: (
        acc: any,
        item: Item,
        index: number,
        array: Item[]
      ) => any,
      initialValue: any,
      options?: any
    ) => {
      return computedCell(() => {
        const val = management.get();

        return isAwaitingSymbol(val)
          ? ([] as any)
          : val.reduce(
              reduceHandler,
              initialValue instanceof Function ? initialValue() : initialValue
            );
      }, options);
    }) as any;

    management.slice = (start, end) => {
      return computedCell<Item>(
        () => {
          const val = management.get();

          if (isAwaitingSymbol(val)) {
            return [] as any;
          } else {
            return val.slice(start, end);
          }
        },
        {
          getListCellId: getListCellId as any,
          getListCellKey,
          isArray: true,
        }
      );
    };

    if (management.isComputed()) {
      management.toSorted = (sortHandler) => {
        return computedCell(
          () => {
            const val = management.get();

            if (isAwaitingSymbol(val)) {
              return [] as any;
            } else {
              const result = [...(val as Item[])];

              result.sort(sortHandler);

              return result;
            }
          },
          {
            getListCellId: getListCellId as any,
            getListCellKey,
            isArray: true,
          }
        );
      };
    }

    if (!management.isComputed()) {
      management.sort = (sortHandler) => {
        lastUpdateDetails.added.length = 0;
        lastUpdateDetails.deleted.length = 0;

        const array = getRawArray();
        let isChanged = false;

        array.sort(sortHandler);

        for (let i = 0; i < array.length; i++) {
          const itemId = getListCellId(array[i], i, array);

          if (i !== sortedIds.get(itemId)) {
            sortedIds.set(itemId, i);
            idMapByIndex[i] = itemId;

            isChanged = true;
          }
        }

        if (isChanged) {
          sortedVersion++;
          cachedSortedIdsResult.length = 0;

          triggerSubscribers(
            subs,
            management as unknown as AnyReadableCell,
            array,
            cellId
          );
        }
      };

      management.push = (...items: Item[]) => {
        let newLength = 0;

        management.set((current, pending) => {
          pending.push(...items);

          newLength = pending.length;

          return pending;
        });

        return newLength;
      };

      management.pop = () => {
        let result: Item;

        management.set((current, pending) => {
          result = pending.pop();

          return pending;
        });

        return result!;
      };

      management.shift = () => {
        let result: Item;

        management.set((current, pending) => {
          result = pending.shift();

          return pending;
        });

        return result!;
      };

      management.unshift = (...items: Item[]) => {
        let newLength = 0;

        management.set((current, pending) => {
          newLength = pending.unshift(...items);

          return pending;
        });

        return newLength;
      };

      management.splice = (startCount, deleteCount, ...items) => {
        let deletedItems;

        management.set((current, pending) => {
          deletedItems = pending.splice(startCount, deleteCount, ...items);

          return pending;
        });

        return deletedItems!;
      };
    }

    management.getUpdateDetails = () => {
      const { added, deleted } = lastUpdateDetails;

      return { added: [...added], deleted: [...deleted] };
    };

    let addedVersion = 0;
    let deletedVersion = 0;
    let sortedVersion = 0;

    management.watchAdded = () => {
      management.get(() => [addedVersion]);

      return [...lastUpdateDetails.added];
    };

    management.watchDeleted = () => {
      management.get(() => [deletedVersion]);

      return [...lastUpdateDetails.deleted];
    };

    management.watchUpdateDetails = (): ArrayLikeUpdateDetails => {
      management.get(() => [addedVersion, deletedVersion]);

      return {
        added: [...lastUpdateDetails.added],
        deleted: [...lastUpdateDetails.deleted],
      };
    };

    management.isArray = positiveCheck;

    return {
      preNotify: (behavior?: ReactiveOptions) => {
        // Может переделаю на поиск отсутствующих и явно буду оповещать, не знаю
        const array = getRawArray();
        const prevCellMapById = cellMapById;

        let hasOrderChanged = false;

        cachedSortedIdsResult.length = 0;

        cellMapById = {};

        mapById = {};
        idMapByIndex = {};

        const prevIds = new Map(sortedIds);
        sortedIds.clear();

        lastUpdateDetails.added.length = 0;
        lastUpdateDetails.deleted.length = 0;

        for (let i = 0; i < array.length; i++) {
          const item = array[i];
          const id = getListCellId(item, i, array);

          mapById[id] = item;
          idMapByIndex[i] = id;

          const prevIndex = prevIds.get(id);

          if (prevIndex !== undefined) {
            if (prevCellMapById[id]) {
              cellMapById[id] = prevCellMapById[id];
            }
            if (prevIndex !== i) {
              hasOrderChanged = true;
            }

            prevIds.delete(id);
          } else {
            lastUpdateDetails.added.push(id);
          }

          sortedIds.set(id, i);
        }

        lastUpdateDetails.deleted.push(...prevIds.keys());

        if (lastUpdateDetails.added.length > 0) addedVersion++;
        if (lastUpdateDetails.deleted.length > 0) deletedVersion++;
        if (hasOrderChanged) sortedVersion++;
      },
    };
  }

  type ArrayConfigFields<T> = {
    getListCellId: (item: T, index: number, rawArray: T[]) => ArrayItemId;
    getListCellKey?: KeyDescriptor[];
  };

  function manageGetterComparableKeys<T, V extends AnyReadableCell>(
    getComparableKeys: GetComparableKeys<T> | undefined,
    current: T,
    management: V
  ) {
    let newKeys: any[];

    if (stack && getComparableKeys) {
      newKeys = getComparableKeys(current);

      if (!stack.data.comparableKeys) {
        stack.data.comparableKeys = new WeakMap();
      }

      let keysArray = stack.data.comparableKeys.get(management);

      if (!keysArray) {
        stack.data.comparableKeys.set(management, (keysArray = []));
      }

      keysArray.push(newKeys);

      if (!stack.data.getComparableKeys) {
        stack.data.getComparableKeys = new WeakMap();
      }

      let comparableKeysArray = stack.data.getComparableKeys.get(management);

      if (!comparableKeysArray) {
        stack.data.getComparableKeys.set(
          management,
          (comparableKeysArray = [])
        );
      }

      comparableKeysArray.push(getComparableKeys);
    }
  }

  function reactiveCell<Item extends { id: ArrayItemId }>(
    value: Item[],
    options?: Partial<ArrayConfigFields<NoInferType<Item>>> & ReactiveOptions
  ): ArrayDecorationManagement<ReactiveManagement<Item[]>, Item>;

  function reactiveCell<Item>(
    value: Item[],
    options: ArrayConfigFields<NoInferType<Item>> & ReactiveOptions
  ): ArrayDecorationManagement<ReactiveManagement<Item[]>, Item>;

  function reactiveCell<T>(
    value: T extends readonly any[] ? never : T,
    options?: ReactiveOptions
  ): ReactiveManagement<T>;

  function reactiveCell<T>(
    value: T,
    options: ReactiveOptions & Partial<ArrayConfigFields<any>> = {}
  ) {
    const thisId = idCount++;

    let current = value;
    let pending = value;
    const subs = new Set<Stack['data']>();
    const management = {} as ReactiveManagement<T> &
      Partial<
        Omit<ArrayDecorationManagement<ReactiveManagement<T>, any>, 'get'>
      >;

    let likeArray = false;
    let preNotifyArray:
      ReturnType<typeof decorateLikeArray>['preNotify'] | null = null;

    management.isComputed = negativeCheck;
    management.isArray = () => likeArray;
    management.isReactive = positiveCheck;
    management.isAction = negativeCheck;
    management.isEvent = negativeCheck;

    management.get = (getComparableKeys?: GetComparableKeys<T>) => {
      manageGetterComparableKeys(getComparableKeys, current, management);

      if (stack) {
        const sub = stack.data;

        subs.add(sub);
        stack.data.unsubscribeDependencyHandler[thisId] = () => {
          subs.delete(sub);
        };
      }

      return current;
    };

    management.set = (v, behavior) => {
      if (v instanceof Function) {
        if (likeArray && pending === current) {
          pending = [...(current as any[])] as T;
        }

        v = v(current, pending);
      }

      pending = v;

      scheduleTask(
        () => {
          if (!(options?.force || behavior?.force) && current === pending) {
            return current;
          }

          current = pending;

          if (preNotifyArray) {
            preNotifyArray(behavior);
          }

          triggerSubscribers(
            subs,
            management as unknown as AnyReadableCell,
            v,
            thisId,
            behavior
          );
        },
        [UpdatePhasePriority.AssignValue],
        [thisId]
      );

      return v;
    };

    if (Array.isArray(value) || options.getListCellId) {
      const arrayDecorateManagement = decorateLikeArray(
        management as any,
        () => (isAwaiting(current) ? ([] as any) : (current as any)),
        {
          getListCellId: options.getListCellId ?? defaultGetListCellId,
          getListCellKey: options.getListCellKey,
        },
        subs,
        thisId
      );
      likeArray = true;
      preNotifyArray = arrayDecorateManagement.preNotify;
    }

    management.hushGet = () => (isAwaiting<T>(current) ? awaiting : current);

    return management;
  }

  // Пока что нифига не deep
  function isDeepEquals(a_1: any, a_2: any) {
    if (a_1.length !== a_2.length) {
      return false;
    }

    for (let i in a_1) {
      if (a_1[i] !== a_2[i]) {
        return false;
      }
    }

    return true;
  }

  type ComputedOptions<D extends readonly unknown[] = any[]> = {
    keyDescriptors?: { [I in keyof D]: KeyDescriptor<D[I]> };
    force?: boolean;
  };

  function computedCell<
    Item extends { id: ArrayItemId },
    D extends readonly unknown[] = [],
  >(
    compute: () => Item[],
    options: Partial<ArrayConfigFields<NoInferType<Item>>> &
      ComputedOptions<D> &
      WhenArrayOptions
  ): ArrayDecorationManagement<ComputedManagement<Item[]>, Item>;

  function computedCell<Item, D extends readonly unknown[] = []>(
    compute: () => Item[],
    options: ArrayConfigFields<NoInferType<Item>> &
      ComputedOptions<D> &
      Partial<WhenArrayOptions>
  ): ArrayDecorationManagement<ComputedManagement<Item[]>, Item>;

  function computedCell<T, D extends readonly unknown[] = []>(
    compute: () => T extends readonly any[] ? never : T,
    options?: ComputedOptions<D>
  ): ComputedManagement<T>;

  function computedCell<T, D extends readonly unknown[] = []>(
    compute: () => T,
    options: ComputedOptions<D> &
      Partial<ArrayConfigFields<any>> &
      Partial<WhenArrayOptions> = {}
  ) {
    const thisId = idCount++;

    let current: T | ReturnType<typeof pipe<T>>;
    const subs = new Set<Stack['data']>();
    const keyCache: WeakMap<
      KeyDescriptor,
      ReturnType<KeyDescriptor['1']>
    > = new WeakMap();
    const management = {} as ComputedManagement<T> &
      Partial<
        Omit<ArrayDecorationManagement<ComputedManagement<T>, any>, 'get'>
      >;

    let currentPut: ReturnType<typeof createPut> | null = null;
    let cancelPut: ReturnType<AwaitingPipe<T>['callback']> | null = null;
    let inited = false;
    let likeArray = false;
    let preNotifyArray:
      ReturnType<typeof decorateLikeArray>['preNotify'] | null = null;

    management.isComputed = positiveCheck;
    management.isArray = () => likeArray;
    management.isReactive = positiveCheck;
    management.isAction = negativeCheck;
    management.isEvent = negativeCheck;

    let thisStackData: Stack['data'];

    management.get = (getComparableKeys?: GetComparableKeys<T>) => {
      if (stack) {
        const sub = stack.data;

        subs.add(sub);
        stack.data.unsubscribeDependencyHandler[thisId] = () => {
          subs.delete(sub);
        };
      }

      if (currentPut) {
        const resolved = isAwaiting<T>(current) ? awaiting : (current as T);

        if (resolved !== awaiting) {
          manageGetterComparableKeys(getComparableKeys, resolved, management);
        }

        return resolved;
      }

      if (!inited) {
        if (options.keyDescriptors) {
          rewriteComputedKeyCache(
            options.keyDescriptors as KeyDescriptor[],
            keyCache
          );
        }

        addStack(management, thisId);
        thisStackData = stack!.data;
        current = compute();
        popStack();

        inited = true;

        if (isAwaiting<T>(current)) {
          const put = (currentPut = createPut());
          cancelPut = current.callback(put);
        }
      }

      const resolved = isAwaiting<T>(current) ? awaiting : (current as T);

      if (resolved !== awaiting) {
        manageGetterComparableKeys(getComparableKeys, resolved, management);
      }

      return resolved;
    };

    management.notify = (changes, sourcevalue, behavior) => {
      let isChanged = Boolean(behavior?.force || options.force);

      if (changes && !isChanged) {
        const keyDescriptors =
          options.keyDescriptors?.filter(([o]) => o === changes) ?? [];

        if (keyDescriptors.length) {
          const prevKeys = keyDescriptors?.map((d) => keyCache.get(d)) ?? [];

          for (let desc in keyDescriptors) {
            const currentKeys = keyDescriptors[desc][1](sourcevalue);
            const isEquals = isDeepEquals(currentKeys, prevKeys[desc]);

            if (!isEquals) {
              isChanged = true;
              break;
            }
          }

          if (!isChanged) {
            return false;
          }
        }
      }

      if (options.keyDescriptors) {
        scheduleTask(
          () => {
            rewriteComputedKeyCache(
              options.keyDescriptors as KeyDescriptor[],
              keyCache
            );
          },
          [UpdatePhasePriority.RefreshStaticKeys],
          [thisId]
        );
      }

      scheduleTask(
        () => {
          currentPut = null;
          if (cancelPut) {
            cancelPut();
            cancelPut = null;
          }

          if (thisStackData) {
            for (const depId in thisStackData.unsubscribeDependencyHandler) {
              thisStackData.unsubscribeDependencyHandler[depId]();
            }
            thisStackData.unsubscribeDependencyHandler = {};
          }

          addStack(management, thisId);
          thisStackData = stack!.data;
          const value = compute();
          popStack();

          if (isAwaiting<T>(value)) {
            const put = (currentPut = createPut());
            cancelPut = value.callback(put);
          }

          if (
            isChanged ||
            options.force ||
            behavior?.force ||
            value !== current
          ) {
            current = value;

            if (preNotifyArray) {
              preNotifyArray();
            }

            triggerSubscribers(subs, management, current, thisId, behavior);
          }
        },
        [UpdatePhasePriority.ComputeAndEvents],
        [thisId]
      );

      return true;
    };

    if (options.isArray || options.getListCellId) {
      addStack(management, thisId);
      thisStackData = stack!.data;
      current = compute();
      popStack();
      inited = true;

      if (isAwaiting(current)) {
        const put = (currentPut = createPut());
        cancelPut = current.callback(put);
      }

      const arrayDecorateManagement = decorateLikeArray(
        management as any,
        () => (isAwaiting(current) ? ([] as any) : (current as any)),
        {
          getListCellId: options.getListCellId ?? defaultGetListCellId,
          getListCellKey: options.getListCellKey,
        },
        subs,
        thisId,
        () => thisStackData
      );

      likeArray = true;
      preNotifyArray = arrayDecorateManagement.preNotify;
    }

    function createPut() {
      const put = (
        value: T | ((prev: T | typeof awaiting) => T),
        behavior?: ReactiveOptions
      ) => {
        if (put === currentPut) {
          const prev = isAwaiting(current) ? awaiting : current;
          const nextValue = value instanceof Function ? value(prev) : value;

          if (nextValue !== prev) {
            current = nextValue;

            if (preNotifyArray) {
              preNotifyArray();
            }

            triggerSubscribers(subs, management, current, thisId, behavior);
          }
        }
      };

      return put;
    }

    management.hushGet = () => (isAwaiting(current) ? awaiting : current);

    return management;
  }

  function triggerSubscribers<T>(
    subs: Set<Stack['data']>,
    sourceManagement: AnyReadableCell<unknown>,
    value: T,
    cellId: number,
    behavior?: ReactiveOptions
  ) {
    const _subs = [...subs.values()];

    scheduleTask(
      () => {
        subs.clear();
      },
      [UpdatePhasePriority.ClearSubs],
      [cellId]
    );

    for (let stackData of _subs) {
      if (stackData.comparableKeys && !behavior?.force) {
        const newKeys = stackData.getComparableKeys!.get(sourceManagement);
        const arrayKeys = stackData.comparableKeys.get(sourceManagement);

        if (!newKeys || !arrayKeys) {
          scheduleTask(
            () => {
              stackData.comparableKeys!.delete(sourceManagement);
              stackData.getComparableKeys!.delete(sourceManagement);
            },
            [UpdatePhasePriority.DeleteDynamicKeys],
            [cellId, stackData.id]
          );

          stackData.value.notify(
            value instanceof Object ? sourceManagement : undefined,
            value,
            behavior
          );

          continue;
        }

        let isChanged = false;

        for (let keys in arrayKeys) {
          if (!isDeepEquals(arrayKeys[keys], newKeys[keys](value))) {
            isChanged = true;

            break;
          }
        }

        if (!isChanged) {
          scheduleTask(
            () => {
              subs.add(stackData);
            },
            [UpdatePhasePriority.RestoreSubs],
            [cellId, stackData.id]
          );

          continue;
        }

        stackData.comparableKeys.delete(sourceManagement);
        stackData.getComparableKeys!.delete(sourceManagement);
      }

      if (stackData.value.isAction()) {
        scheduleTask(
          () => {
            stackData.value.notify(
              value instanceof Object ? sourceManagement : undefined,
              value,
              behavior
            );
          },
          [UpdatePhasePriority.ExecActions],
          [stackData.id]
        );
      } else {
        const isAccepted = stackData.value.notify(
          value instanceof Object ? sourceManagement : undefined,
          value,
          behavior
        );

        if (isAccepted === false) {
          scheduleTask(
            () => {
              subs.add(stackData);
            },
            [UpdatePhasePriority.RestoreSubs],
            [cellId, stackData.id]
          );
        }
      }
    }
  }

  function rewriteComputedKeyCache(
    keyDescriptors: KeyDescriptor[],
    keyCache: WeakMap<object, ReturnType<KeyDescriptor[1]>>
  ) {
    for (let descriptor of keyDescriptors) {
      keyCache.set(descriptor, descriptor[1](descriptor[0].hushGet()));
    }
  }

  function actionCell(action: () => void) {
    const thisId = idCount++;

    const management: ActionManagement = {} as ActionManagement;

    management.notify = () => {
      addStack(management, thisId);
      action();
      popStack();
    };

    management.isReactive = positiveCheck;

    management.isComputed = negativeCheck;
    management.isArray = negativeCheck;
    management.isAction = positiveCheck;
    management.isEvent = negativeCheck;

    return management.notify;
  }

  function eventCell(eventResolver: () => EventDescriptor, events: string[]) {
    const thisId = idCount++;

    const management: EventManagement = {} as EventManagement;
    const subs = new Map<string, Set<Stack['data']>>();
    const listeners = new Map<
      string,
      Set<Parameters<EventManagement['addHandler']>['0']>
    >();

    for (let e of events) {
      subs.set(e, new Set());
    }

    for (let e of events) {
      listeners.set(e, new Set());
    }

    const getEventDescriptFromResolverAndTriggerSubscribers = () => {
      addStack(management, thisId);
      const eventDescriptor = eventResolver();
      popStack();

      return eventDescriptor;
    };

    management.notify = () => {
      const eventDescriptor =
        getEventDescriptFromResolverAndTriggerSubscribers();

      // Заглушки для eventData - может убрать или как-то прокинуть
      const [eventName, { eventData = [] } = {}] = eventDescriptor;

      const subsSet = subs.get(eventName);

      if (subsSet) {
        const _subs = [...subsSet.values()];

        subsSet.clear();

        for (let sub of _subs) {
          // @ts-ignore
          sub.value.notify(eventName, ...eventData);
        }

        const eventListeners = listeners.get(eventName);

        if (eventListeners) {
          for (let sub of eventListeners.values()) {
            sub(eventName, ...eventData);
          }
        }
      }
    };

    management.listen = (event) => {
      if (stack) {
        if (event) {
          const sub = stack.data;

          subs.get(event)?.add(sub);
          stack.data.unsubscribeDependencyHandler[thisId] = () => {
            subs.get(event)?.delete(sub);
          };
        } else {
          for (let e of events) {
            subs.get(e)?.add(stack.data);
          }
        }
      }
    };

    management.addHandler = (listener, event) => {
      if (event) {
        listeners.get(event)?.add(listener);
      } else {
        for (let e of events) {
          listeners.get(e)?.add(listener);
        }
      }
    };

    management.isArray = negativeCheck;

    management.isComputed = negativeCheck;
    management.isReactive = positiveCheck;
    management.isAction = negativeCheck;
    management.isEvent = positiveCheck;

    getEventDescriptFromResolverAndTriggerSubscribers();

    return management;
  }

  function asyncStacking() {
    const stackData = stack?.data;

    if (!stackData) {
      throw new Error(
        'Невалидный вызов хранителей контекста реактивности вне какого-либо контекста'
      );
    }

    return <T extends () => void | (() => void)>(callback: T) => {
      addStack(stackData.value, stackData.id, stackData);
      const cancelAction = callback();
      popStack();

      return cancelAction;
    };
  }

  function asyncStackedAction<Args extends any[], R>(
    callback: (...args: Args) => R | CancelableAsyncResult<R>
  ): (...args: Args) => UnwrapResult<R> {
    const stackData = stack?.data;

    if (!stackData) {
      throw new Error(
        'Невалидный вызов хранителей контекста реактивности вне какого-либо контекста'
      );
    }

    let cancelAction: (() => void) | null = null;

    return (...args: Args): UnwrapResult<R> => {
      addStack(stackData.value, stackData.id, stackData);
      const result = callback(...args);
      popStack();

      if (isCancelableResult(result)) {
        cancelAction?.();
        cancelAction = result.cancelAction;

        return (result.result ?? null) as UnwrapResult<R>;
      }

      return result as UnwrapResult<R>;
    };
  }

  function pipe<T>(callback: AwaitingPipe<T>['callback']): AwaitingPipe<T> {
    return { isAwaiting: true as const, callback };
  }

  function isReactiveCell(cell: BaseManagement) {
    return cell.isReactive?.() ?? false;
  }

  function isReactiveArrayCell(cell: BaseManagement) {
    return cell.isArray?.() ?? false;
  }

  return {
    reactiveCell,
    computedCell,
    actionCell,
    eventCell,
    asyncStacking,
    asyncStackedAction,
    pipe,
    isReactiveCell,
    isReactiveArrayCell,
    keyDescriptor,
    awaiting,
  };
}
