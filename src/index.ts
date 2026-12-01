import { TaskManager } from '../../sprut-loop';

export const awaiting = Symbol('awaiting');

type NoInferType<T> = [T][T extends any ? 0 : never];

type BaseManagement = {
  isArray: () => boolean;
  isReactive: () => boolean;
};

type GetComparableKeys<T> = (value: T) => Array<any>;

type ReactiveManagement<T> = BaseManagement & {
  get: (getComparableKeys?: GetComparableKeys<T>) => T;
  set: (value: T | ((prevValue: T) => T)) => T;
  hushGet: () => T | typeof awaiting;
};

type ComputedManagement<T> = BaseManagement & {
  get: (getComparableKeys?: GetComparableKeys<T>) => T | typeof awaiting;
  hushGet: () => T | typeof awaiting;
  notify: (changes?: AnyReadableCell<any>, value?: any) => boolean;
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

type ArrayDecorationManagement<Source, Item> = Omit<Source, 'get'> & {
  get: () => Item[];
  getOrderById: (id: ArrayItemId) => number | null;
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
      initialValue: Acc,
      options: Partial<ArrayDecoratorOptions<Acc[number]>> & WhenArrayOptions
    ): ArrayDecorationManagement<ComputedManagement<Acc>, Acc[number]>;
    <Acc extends any[]>(
      reduceHandler: (
        acc: Acc,
        item: Item,
        index: number,
        array: Item[]
      ) => Acc,
      initialValue: Acc,
      options: ArrayDecoratorOptions<Acc[number]> & Partial<WhenArrayOptions>
    ): ArrayDecorationManagement<ComputedManagement<Acc>, Acc[number]>;
    <Acc>(
      reduceHandler: (
        acc: Acc,
        item: Item,
        index: number,
        array: Item[]
      ) => Acc,
      initialValue: Acc
    ): ComputedManagement<Acc>;
  };
  sort: (sortHandler?: (a: Item, b: Item) => number) => void;
};

type SomeManagement<T = any> =
  | ReactiveManagement<T>
  | ComputedManagement<T>
  | ActionManagement
  | EventManagement;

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

const isReactiveCheck = () => true as const;
const noArrayCheck = () => false as const;
const isArrayCheck = () => true as const;

const defaultGetListCellId = (item: any) => item.id;

function keyDescriptor<T>(
  cell: AnyReadableCell<T>,
  selector: (value: T) => Array<any>
): KeyDescriptor<T> {
  return [cell, selector];
}

enum Priorities {
  Value = 0,
  Subscribers = 1,
}

enum ValuePriorities {
  Value = 0,
  StaticChangeKey,
  ArrayPrenotify,
  ComputeAndTrigger,
}

enum SubscribersPriorities {
  Clear = 0,
  AfterClear = 1,
  DeleteKeys = 2,
}

export function createStateMachine({
  updateTaskMethod,
  stateUpdatePriority,
  taskManager,
}: StateMachineConfig = {}) {
  if (!stateUpdatePriority?.length) {
    stateUpdatePriority = [0];
  }

  if (!taskManager) {
    taskManager = new TaskManager();
  }

  const getTaskManager = () => taskManager;

  const updateLayer: UpdateTimingFunction =
    updateTaskMethod ||
    ((cb, priority, uniqueKeys) => taskManager.put(cb, priority, uniqueKeys));

  let idCount = 0;

  const updateValue = (
    callback: Parameters<UpdateTimingFunction>['0'],
    priority: [ValuePriorities, ...number[]],
    cellId: number
  ) => {
    updateLayer(
      callback,
      [...stateUpdatePriority, Priorities.Value, ...priority],
      ['update-inner-value', cellId, priority[0]],
      getTaskManager
    );
  };
  const updateSubscribers = (
    callback: Parameters<UpdateTimingFunction>['0'],
    priority: number[],
    uniqueKeys: number[]
  ) => {
    updateLayer(
      callback,
      [...stateUpdatePriority, Priorities.Subscribers, ...priority],
      ['update-subscribers', ...uniqueKeys],
      getTaskManager
    );
  };

  let stack: Stack | undefined;

  function addStack(value: ListenerManagement<unknown>, id: number) {
    stack = {
      prev: stack,
      data: { value, id, unsubscribeDependencyHandler: {} },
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

    for (let i = 0; i < rawArray.length; i++) {
      const item = rawArray[i];

      const id = getListCellId(item, i, rawArray);

      mapById[id] = item;
      idMapByIndex[i] = id;

      sortedIds.set(id, i);
    }

    // Если усложнять функцию, то в ключах внутри getItemCellById нвдо дёргать будет management.getOrderById вместо прямого доступа к sortedIds
    management.getOrderById = (id) => sortedIds.get(id) ?? null;

    management.getItemCellById = (
      id,
      { keyDescriptors = [], watchOrder = false } = { keyDescriptors: [] }
    ) => {
      const cachedComputed = cellMapById[id];

      if (cachedComputed) {
        return cachedComputed;
      } else {
        return (cellMapById[id] = computedCell(
          (() => {
            if (id in mapById) {
              management.get();
            }

            return mapById[id];
          }) as () => any,
          {
            //force: watchOrder,
            keyDescriptors: [
              [
                management,
                () => [
                  id in mapById,
                  watchOrder ? sortedIds.get(id) : NO_WATCH,
                ],
              ],
              ...(getListCellKey ?? []),
              ...keyDescriptors,
            ],
          }
        ));
      }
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

      return getRawArray().length;
    };

    // Можно сделать механизм передачи функции как возвращаемое из mapHandler для проброса вычисления зависимостей на уровень реактивности элемента
    management.map = (mapHandler) => {
      const cachedComputed = cellMapByMapHandler.get(mapHandler);

      if (cachedComputed) {
        return cachedComputed;
      }

      const forChache = computedCell(() => management.get().map(mapHandler), {
        getListCellId: getListCellId as any,
        getListCellKey,
        isArray: true,
      });

      cellMapByMapHandler.set(mapHandler, forChache);

      return forChache;
    };

    management.filter = (filterHandler) => {
      const cachedComputed = cellMapByFilterHandler.get(filterHandler);

      if (cachedComputed) {
        return cachedComputed;
      }

      const forChache = computedCell(
        () => management.get().filter(filterHandler),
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
      return computedCell(
        () => management.get().reduce(reduceHandler, initialValue),
        options
      );
    }) as any;

    management.sort = (sortHandler) => {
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
        triggerSubscribers(
          subs,
          management as unknown as AnyReadableCell,
          array,
          cellId
        );
      }
    };

    management.isArray = isArrayCheck;

    return {
      preNotify: () => {
        // Может переделаю на поиск отсутствующих и явно буду оповещать, не знаю
        const array = getRawArray();
        const prevCellMapById = cellMapById;

        cellMapById = {};

        mapById = {};
        idMapByIndex = {};
        sortedIds.clear();

        for (let i = 0; i < array.length; i++) {
          const item = array[i];

          const id = getListCellId(item, i, array);

          mapById[id] = item;
          idMapByIndex[i] = id;

          if (prevCellMapById[id]) {
            cellMapById[id] = prevCellMapById[id];
          }

          sortedIds.set(id, i);
        }
      },
    };
  }

  type ArrayConfigFields<T> = {
    getListCellId: (item: T, index: number, rawArray: T[]) => ArrayItemId;
    getListCellKey?: KeyDescriptor[];
  };
  type ReactiveOptions = { force?: boolean };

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
    const subs = new Set<Stack['data']>();
    const management = {} as ReactiveManagement<T> &
      Partial<
        Omit<ArrayDecorationManagement<ReactiveManagement<T>, any>, 'get'>
      >;

    let likeArray = false;
    let preNotifyArray:
      ReturnType<typeof decorateLikeArray>['preNotify'] | null = null;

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

    management.set = (v) => {
      if (v instanceof Function) {
        v = v(current);
      }
      updateValue(
        () => {
          if (!options?.force && current === v) {
            return current;
          }

          current = v;

          if (preNotifyArray) {
            updateValue(
              preNotifyArray,
              [ValuePriorities.ArrayPrenotify],
              thisId
            );
          }

          triggerSubscribers(
            subs,
            management as unknown as AnyReadableCell,
            v,
            thisId
          );
        },
        [ValuePriorities.Value],
        thisId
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
    management.isArray = () => likeArray;
    management.isReactive = isReactiveCheck;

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

    management.notify = (changes, sourcevalue) => {
      let isChanged = false;

      if (changes) {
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
        } else {
          isChanged = true;
        }

        if (!isChanged) {
          return false;
        }
      }

      if (options.keyDescriptors) {
        updateValue(
          () => {
            rewriteComputedKeyCache(
              options.keyDescriptors as KeyDescriptor[],
              keyCache
            );
          },
          [ValuePriorities.StaticChangeKey],
          thisId
        );
      }

      updateValue(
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

          if (isChanged || options.force || value !== current) {
            current = value;

            if (preNotifyArray) {
              preNotifyArray();
            }

            triggerSubscribers(subs, management, current, thisId);
          }
        },
        [ValuePriorities.ComputeAndTrigger],
        thisId
      );

      return true;
    };

    if (options.isArray || options.getListCellId) {
      addStack(management, thisId);
      thisStackData = stack!.data;
      current = compute();
      popStack();
      inited = true;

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
      const put = (value: T | ((prev: T | typeof awaiting) => T)) => {
        if (put === currentPut) {
          const prev = isAwaiting(current) ? awaiting : current;
          const nextValue = value instanceof Function ? value(prev) : value;

          if (nextValue !== prev) {
            current = nextValue;

            if (preNotifyArray) {
              preNotifyArray();
            }

            triggerSubscribers(subs, management, current, thisId);
          }
        }
      };

      return put;
    }

    management.hushGet = () => (isAwaiting(current) ? awaiting : current);
    management.isArray = () => likeArray;
    management.isReactive = isReactiveCheck;

    return management;
  }

  function triggerSubscribers<T>(
    subs: Set<Stack['data']>,
    sourceManagement: AnyReadableCell<unknown>,
    value: T,
    cellId: number
  ) {
    const _subs = [...subs.values()];

    updateSubscribers(
      () => {
        subs.clear();
      },
      [SubscribersPriorities.Clear],
      [cellId, 0]
    );

    for (let stackData of _subs) {
      if (stackData.comparableKeys) {
        const newKeys = stackData.getComparableKeys!.get(sourceManagement);
        const arrayKeys = stackData.comparableKeys.get(sourceManagement);

        if (!newKeys || !arrayKeys) {
          updateSubscribers(
            () => {
              stackData.comparableKeys!.delete(sourceManagement);
              stackData.getComparableKeys!.delete(sourceManagement);
            },
            [SubscribersPriorities.DeleteKeys],
            [cellId, stackData.id]
          );

          stackData.value.notify(
            value instanceof Object ? sourceManagement : undefined,
            value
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
          updateSubscribers(
            () => {
              subs.add(stackData);
            },
            [SubscribersPriorities.AfterClear],
            [cellId, 1, stackData.id]
          );

          continue;
        }

        stackData.comparableKeys.delete(sourceManagement);
        stackData.getComparableKeys!.delete(sourceManagement);
      }

      const isAccepted = stackData.value.notify(
        value instanceof Object ? sourceManagement : undefined,
        value
      );

      if (isAccepted === false) {
        updateSubscribers(
          () => {
            subs.add(stackData);
          },
          [SubscribersPriorities.AfterClear],
          [cellId, 2, stackData.id]
        );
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

    management.isReactive = isReactiveCheck;

    management.isArray = noArrayCheck;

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
      addStack(management, idCount);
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
          subs.get(event)?.add(stack.data);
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

    management.isArray = noArrayCheck;

    management.isReactive = isReactiveCheck;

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
      addStack(stackData.value, stackData.id);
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
      addStack(stackData.value, stackData.id);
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
    return cell.isReactive();
  }

  function isReactiveArrayCell(cell: BaseManagement) {
    return cell.isArray?.();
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
