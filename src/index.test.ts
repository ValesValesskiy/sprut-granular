import { TaskManager } from 'sprut-loop';

import { createStateMachine, awaiting, keyDescriptor } from '../src';

// Переделать на планировщик, самый высокий приоритет. После того как реализую откладывание тасок в планировщике, а не в грануляре(scheduleTask())
const flushMicrotasks = () =>
  new Promise<void>((resolve) => queueMicrotask(resolve));

const waitMs = (ms: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, ms));

function createTestStore() {
  const tm = new TaskManager();
  const sm = createStateMachine({
    updateTaskMethod: (cb, priority, uniqKeys) => {
      tm.put(cb, priority, uniqKeys);
    },
  });
  return { tm, sm };
}

// ============================================================================
// 1. Базовая ленивость, кэширование и изоляция текущей итерации (prev vs pending)
// ============================================================================
test('1. Ленивость computedCell, изоляция тика и prev/pending в set()', ({
  value,
  event,
  when,
}) => {
  const { sm } = createTestStore();
  const num = sm.reactiveCell(10);
  let computeRuns = 0;

  const plusOne = sm.computedCell(() => {
    computeRuns++;
    return num.get() + 1;
  });

  value(
    'Ленивость до первого .get()',
    () => computeRuns,
    (v) => v.mustBeEquals('вычислений ещё не было', 0)
  );

  value(
    'Первое чтение и попадание в кэш',
    () => [plusOne.get(), plusOne.get(), computeRuns],
    (v) => v.mustBeEquals('вычислилось ровно 1 раз', [11, 11, 1])
  );

  const prevLog: number[] = [];
  const pendingLog: number[] = [];

  event(
    'isolatedTickSet',
    'Двойной set((prev, pending) => ...) в одном тике',
    async ({ happend }) => {
      num.set((prev, pending) => {
        prevLog.push(prev);
        pendingLog.push(pending);
        return pending + 5;
      });
      num.set((prev, pending) => {
        prevLog.push(prev);
        pendingLog.push(pending);
        return pending + 5;
      });

      const syncGetBeforeTick = num.get();
      await flushMicrotasks();
      await flushMicrotasks();

      happend(true, {
        syncGetBeforeTick,
        afterTickVal: num.get(),
        computedAfterTick: plusOne.get(),
        prevLog,
        pendingLog,
        computeRuns,
      });
    },
    { timeout: 500 }
  );

  when('isolatedTickSet', ({ eventData, value: v }) => {
    v(
      'Синхронный get() до микротаски отдаёт старое значение итерации',
      () => eventData.syncGetBeforeTick,
      (t) => t.mustBeEquals('осталось 10', 10)
    );
    v(
      'prev остаётся 10, а pending накапливает изменения',
      () => ({ prev: eventData.prevLog, pending: eventData.pendingLog }),
      (t) =>
        t.mustBeEquals('prev=[10,10], pending=[10,15]', {
          prev: [10, 10],
          pending: [10, 15],
        })
    );
    v(
      'После микротаски применилось финальное значение и 1 пересчёт',
      () => [
        eventData.afterTickVal,
        eventData.computedAfterTick,
        eventData.computeRuns,
      ],
      (t) => t.mustBeEquals('20, 21, 2 запуска', [20, 21, 2])
    );
  });
});

// ============================================================================
// 2. Повторные тики и откат значения в пределах одного тика
// ============================================================================
test('2. Повторные тики подряд и откат значения в том же тике', ({
  event,
  when,
}) => {
  const { sm } = createTestStore();
  const count = sm.reactiveCell(1);
  const doubled = sm.computedCell(() => count.get() * 2);

  const seen: number[] = [];
  const run = sm.actionCell(() => {
    seen.push(doubled.get());
  });
  run(); // инициализация: [2]

  event(
    'multiTicksAndRollback',
    'Несколько последовательных тиков + откат в одном тике',
    async ({ happend }) => {
      count.set(2);
      await flushMicrotasks();
      await flushMicrotasks();

      count.set(3);
      await flushMicrotasks();
      await flushMicrotasks();

      // Откат значения внутри одного тика: 3 -> 99 -> 3 (не должен триггерить лишний action)
      count.set(99);
      count.set(3);
      await flushMicrotasks();
      await flushMicrotasks();

      count.set(4);
      await flushMicrotasks();
      await flushMicrotasks();

      happend(true, { seen, currentCount: count.get() });
    },
    { timeout: 500 }
  );

  when('multiTicksAndRollback', ({ eventData, value: v }) => {
    v(
      'Все тики сработали без потери подписок и без ложного срабатывания при откате',
      () => eventData.seen,
      (t) => t.mustBeEquals('строго [2, 4, 6, 8]', [2, 4, 6, 8])
    );
  });
});
// ============================================================================
// 3. Алмазная зависимость и смешанный граф (reactive + computed -> actionCell)
// ============================================================================
test('3. Алмазный граф и смешанный actionCell (проверка на глитчи и двойные вызовы)', ({
  value,
  event,
  when,
}) => {
  const { sm } = createTestStore();
  const a = sm.reactiveCell(1);
  const b = sm.computedCell(() => a.get() * 2);
  const c = sm.computedCell(() => a.get() * 3);

  let dRuns = 0;
  const d = sm.computedCell(() => {
    dRuns++;
    return b.get() + c.get();
  });

  // Смешанный actionCell: читает напрямую и корень a, и глубокий computed d
  const actionSnapshots: string[] = [];
  const mixedEffect = sm.actionCell(() => {
    actionSnapshots.push(`a=${a.get()},d=${d.get()}`);
  });
  mixedEffect(); // init: 'a=1,d=5'

  value(
    'Начальный снимок без глитчей',
    () => [...actionSnapshots],
    (v) => v.mustBeEquals('a=1,d=5', ['a=1,d=5'])
  );

  event(
    'mixedDiamondUpdate',
    'Обновление вершины A в смешанном алмазе',
    async ({ happend }) => {
      a.set(10);
      await flushMicrotasks();
      await flushMicrotasks();
      await flushMicrotasks();

      happend(true, { dRuns, actionSnapshots, finalD: d.get() });
    },
    { timeout: 500 }
  );

  when('mixedDiamondUpdate', ({ eventData, value: v }) => {
    v(
      'D пересчитался ровно 1 раз после инициализации',
      () => eventData.dRuns,
      (t) => t.mustBeEquals('всего 2 запуска', 2)
    );
    v(
      'actionCell не поймал промежуточный глич (a=10, d=5) и сработал согласованно',
      () => eventData.actionSnapshots,
      (t) =>
        t.mustBeEquals('нет несогласованного снимка a=10,d=5', [
          'a=1,d=5',
          'a=10,d=50',
        ])
    );
  });
});

// ============================================================================
// 4. Динамические ветвления (if / else) и каскад из 10 уровней
// ============================================================================
test('4. Условные ветвления (отписка от неактивной ветки) и глубокая цепочка 10 уровней', ({
  value,
  event,
  when,
}) => {
  const { sm } = createTestStore();
  const useA = sm.reactiveCell(true);
  const a = sm.reactiveCell('A1');
  const b = sm.reactiveCell('B1');

  let branchRuns = 0;
  const branch = sm.computedCell(() => {
    branchRuns++;
    return useA.get() ? a.get() : b.get();
  });

  // Глубокая цепочка из 10 уровней
  const root = sm.reactiveCell(1);
  let tail: any = root;
  for (let i = 0; i < 10; i++) {
    const prev = tail;
    tail = sm.computedCell(() => prev.get() + 1);
  }

  value(
    'Старт ветвления и хвоста цепочки',
    () => [branch.get(), tail.get()],
    (v) => v.mustBeEquals('A1 и 11', ['A1', 11])
  );

  event(
    'branchSwitch',
    'Переключение ветки на B и проверка отписки от A',
    async ({ happend }) => {
      useA.set(false);
      await flushMicrotasks();
      await flushMicrotasks();

      const runsAfterSwitch = branchRuns;

      // Меняем неактивную ветку A — пересчёта быть НЕ должно
      a.set('A2_IGNORED');
      await flushMicrotasks();
      await flushMicrotasks();

      const runsAfterDeadBranchMutate = branchRuns;

      // Меняем активную ветку B — пересчёт ДОЛЖЕН сработать
      b.set('B2');
      await flushMicrotasks();
      await flushMicrotasks();

      // Прогоняем глубокую цепочку
      root.set(10);
      for (let i = 0; i < 15; i++) {
        await flushMicrotasks();
      }

      happend(true, {
        runsAfterSwitch,
        runsAfterDeadBranchMutate,
        finalBranch: branch.get(),
        finalBranchRuns: branchRuns,
        finalTail: tail.get(),
      });
    },
    { timeout: 500 }
  );

  when('branchSwitch', ({ eventData, value: v }) => {
    v(
      'Изменение неактивной ветки A не вызвало пересчёт',
      () => eventData.runsAfterDeadBranchMutate === eventData.runsAfterSwitch,
      (t) => t.mustBeEquals('подписка от A снята', true)
    );
    v(
      'Активная ветка B обновилась корректно',
      () => [eventData.finalBranch, eventData.finalBranchRuns],
      (t) => t.mustBeEquals('B2 за 3 запуска', ['B2', 3])
    );
    v(
      'Глубокая цепочка из 10 computed дошла до конца',
      () => eventData.finalTail,
      (t) => t.mustBeEquals('равно 20', 20)
    );
  });
});
// ============================================================================
// 5. Статичные keyDescriptors и динамические comparableKeys (совместно и раздельно)
// ============================================================================
test('5. Фильтрация обновлений через keyDescriptors и comparableKeys', ({
  value,
  event,
  when,
}) => {
  const { sm } = createTestStore();

  const user = sm.reactiveCell({ id: 1, name: 'Alex', age: 25, role: 'user' });
  const settings = sm.reactiveCell({ theme: 'dark', sound: true });

  let dynamicRuns = 0;
  const userName = sm.computedCell(() => {
    dynamicRuns++;
    return user.get((u) => [u.name]).name;
  });

  let staticRuns = 0;
  const themeBadge = sm.computedCell(
    () => {
      staticRuns++;
      return `${user.hushGet() !== awaiting ? (user.get() as any).role : ''}:${settings.get().theme}`;
    },
    {
      keyDescriptors: [
        keyDescriptor(user, (u) => [u.role]),
        keyDescriptor(settings, (s) => [s.theme]),
      ],
    }
  );

  value(
    'Начальные значения с ключами',
    () => [userName.get(), themeBadge.get()],
    (v) => v.mustBeEquals('Alex и user:dark', ['Alex', 'user:dark'])
  );

  event(
    'keysFilterStep',
    'Меняем нерелевантные поля (age и sound), затем релевантные (name и theme)',
    async ({ happend }) => {
      // 1. Меняем только age и sound — оба computed должны промолчать!
      user.set({ id: 1, name: 'Alex', age: 26, role: 'user' });
      settings.set({ theme: 'dark', sound: false });
      await flushMicrotasks();
      await flushMicrotasks();

      const runsAfterNoise = { dynamicRuns, staticRuns };

      // 2. Меняем name (триггерит только userName) и theme (триггерит только themeBadge)
      user.set({ id: 1, name: 'Max', age: 26, role: 'user' });
      await flushMicrotasks();
      await flushMicrotasks();

      const afterNameChange = {
        dynamicRuns,
        staticRuns,
        userName: userName.get(),
        themeBadge: themeBadge.get(),
      };

      settings.set({ theme: 'light', sound: false });
      await flushMicrotasks();
      await flushMicrotasks();

      happend(true, {
        runsAfterNoise,
        afterNameChange,
        finalStaticRuns: staticRuns,
        finalThemeBadge: themeBadge.get(),
      });
    },
    { timeout: 500 }
  );

  when('keysFilterStep', ({ eventData, value: v }) => {
    v(
      'Нерелевантные поля age и sound проигнорированы (подписки не слетели)',
      () => eventData.runsAfterNoise,
      (t) => t.mustBeEquals('по 1 запуску', { dynamicRuns: 1, staticRuns: 1 })
    );
    v(
      'Изменение name разбудило только userName, но не themeBadge',
      () => eventData.afterNameChange,
      (t) =>
        t.mustBeEquals('dynamicRuns=2, staticRuns=1', {
          dynamicRuns: 2,
          staticRuns: 1,
          userName: 'Max',
          themeBadge: 'user:dark',
        })
    );
    v(
      'Изменение theme после игнорирования sound всё равно сработало (подписка сохранилась)',
      () => [eventData.finalStaticRuns, eventData.finalThemeBadge],
      (t) => t.mustBeEquals('2 запуска и user:light', [2, 'user:light'])
    );
  });
});

// ============================================================================
// 6. Реактивные массивы: точечный доступ по ID и индексу, сортировка и size()
// ============================================================================
test('6. Реактивные массивы: getItemCellById, getBindItemCellByIndex, sort() и size()', ({
  value,
  event,
  when,
}) => {
  const { sm } = createTestStore();

  const initialList = [
    { id: '1', text: 'first', order: 2 },
    { id: '2', text: 'second', order: 1 },
  ];
  const list = sm.reactiveCell(initialList);

  const item1ById = list.getItemCellById('1');
  const bindSlot0 = list.getItemCellByIndex(0);
  const slot0NoWatchOrder = list.getItemCellByIndex(0);

  let item1Runs = 0;
  const item1Watcher = sm.computedCell(() => {
    item1Runs++;
    return item1ById.get()?.text;
  });

  let bindSlot0Runs = 0;
  const bindSlot0Watcher = sm.computedCell(() => {
    bindSlot0Runs++;
    return bindSlot0.get()?.id;
  });

  let sizeRuns = 0;
  const sizeWatcher = sm.computedCell(() => {
    sizeRuns++;
    return list.size();
  });

  value(
    'Начальное состояние ячеек массива',
    () => [
      item1Watcher.get(),
      bindSlot0Watcher.get(),
      slot0NoWatchOrder.get()?.id,
      sizeWatcher.get(),
    ],
    (v) => v.mustBeEquals('first, 1, 1, size=2', ['first', '1', '1', 2])
  );

  event(
    'arrayMutationsStep',
    'Мутирующая сортировка, обновление соседнего элемента, удаление и очистка',
    async ({ happend }) => {
      // 1. Мутирующая сортировка: меняет порядок элементов, но не их состав и длину
      list.sort((a, b) => a.order - b.order);
      await flushMicrotasks();
      await flushMicrotasks();

      const afterSort = {
        item1Runs,
        bindSlot0Runs,
        sizeRuns,
        slot0IdAfterSort: slot0NoWatchOrder.get()?.id,
        orderOf1: list.getOrderById('1'),
        orderOf2: list.getOrderById('2'),
      };

      // 2. Обновляем элемент id='2' с сохранением ссылки на элемент id='1'
      const keptItem1 = list.get().find((x) => x.id === '1')!;
      list.set([{ id: '2', text: 'second_updated', order: 1 }, keptItem1]);
      await flushMicrotasks();
      await flushMicrotasks();

      const afterNeighborUpdate = {
        item1Runs,
        sizeRuns,
      };

      // 3. Удаляем элемент id='1' из массива -> item1Watcher должен получить undefined
      list.set([{ id: '2', text: 'second_updated', order: 1 }]);
      await flushMicrotasks();
      await flushMicrotasks();

      const afterDeleteItem1 = {
        item1Val: item1Watcher.get(),
        sizeVal: sizeWatcher.get(),
        orderOfDeleted: list.getOrderById('1'),
      };

      // 4. Полная очистка массива в []
      list.set([]);
      await flushMicrotasks();
      await flushMicrotasks();

      happend(true, {
        afterSort,
        afterNeighborUpdate,
        afterDeleteItem1,
        emptySize: sizeWatcher.get(),
      });
    },
    { timeout: 500 }
  );

  when('arrayMutationsStep', ({ eventData, value: v }) => {
    v(
      'После sort(): item1ById (watchOrder: false) не дёрнулся, bindSlot0 пересчитался',
      () => [
        eventData.afterSort.item1Runs,
        eventData.afterSort.bindSlot0Runs,
        eventData.afterSort.slot0IdAfterSort,
      ],
      (t) =>
        t.mustBeEquals('item1Runs=1, bindSlot0Runs=2, slot0=2', [1, 2, '2'])
    );
    v(
      'getOrderById вернул актуальные индексы после сортировки',
      () => [eventData.afterSort.orderOf1, eventData.afterSort.orderOf2],
      (t) => t.mustBeEquals('id=1 на 1 месте, id=2 на 0 месте', [1, 0])
    );
    v(
      'Изменение соседнего элемента не задело watcher первого и не дёрнуло size()',
      () => eventData.afterNeighborUpdate,
      (t) =>
        t.mustBeEquals('item1Runs=1, sizeRuns=1', { item1Runs: 1, sizeRuns: 1 })
    );
    v(
      'После удаления элемента id=1 ячейка возвращает undefined, а size() обновился',
      () => eventData.afterDeleteItem1,
      (t) =>
        t.mustBeEquals('item1Val=undefined, size=1, order=null', {
          item1Val: undefined,
          sizeVal: 1,
          orderOfDeleted: null,
        })
    );
    v(
      'После очистки массива в [] size() равен 0',
      () => eventData.emptySize,
      (t) => t.mustBeEquals('size=0', 0)
    );
  });
});

// ============================================================================
// 7. Цепочки массивов (.filter -> .map -> .reduce) и немутирующий sort
// ============================================================================
test('7. Цепочка массивов (filter -> map -> reduce) и немутирующий sort в computedCell', ({
  value,
  event,
  when,
}) => {
  const { sm } = createTestStore();
  const tasks = sm.reactiveCell([
    { id: 1, done: false, score: 10 },
    { id: 2, done: true, score: 30 },
    { id: 3, done: true, score: 20 },
  ]);

  const doneTasks = tasks.filter((t) => t.done);
  const titles = doneTasks.map((t) => ({ id: t.id, label: `#${t.id}` }));
  const totalDoneScore = doneTasks.reduce((acc, t) => acc + t.score, 0);

  // Немутирующий sort оформленный как отдельный computedCell (не портит исходный массив)
  const sortedDoneByScore = sm.computedCell(
    () => [...doneTasks.get()].sort((a, b) => a.score - b.score),
    { isArray: true }
  );

  value(
    'Начальные значения цепочки и немутирующего sort',
    () => ({
      titlesCount: titles.get().length,
      totalScore: totalDoneScore.get(),
      sortedIds: sortedDoneByScore.get().map((x) => x.id),
      rawOrderUntouched: tasks.get().map((x) => x.id),
    }),
    (v) =>
      v.mustBeEquals('2 элемента, сумма 50, сортировка, исходный [1, 2, 3]', {
        titlesCount: 2,
        totalScore: 50,
        sortedIds: [3, 2],
        rawOrderUntouched: [1, 2, 3],
      })
  );

  event(
    'arrayChainUpdate',
    'Обновление элемента в исходном массиве и пересчёт всей цепочки',
    async ({ happend }) => {
      tasks.set([
        { id: 1, done: true, score: 15 },
        { id: 2, done: true, score: 30 },
        { id: 3, done: true, score: 20 },
      ]);
      await flushMicrotasks();
      await flushMicrotasks();
      await flushMicrotasks();

      happend(true, {
        titlesCount: titles.get().length,
        totalScore: totalDoneScore.get(),
        sortedIds: sortedDoneByScore.get().map((x) => x.id),
      });
    },
    { timeout: 500 }
  );

  when('arrayChainUpdate', ({ eventData, value: v }) => {
    v(
      'Цепочка filter -> map -> reduce и немутирующий sort обновились согласованно',
      () => eventData,
      (t) =>
        t.mustBeEquals('3 элемента, сумма 65, порядок [1, 3, 2]', {
          titlesCount: 3,
          totalScore: 65,
          sortedIds: [1, 3, 2],
        })
    );
  });
});
// ============================================================================
// 8. Асинхронный pipe: отмена устаревшего запроса, гонки и условная отписка в asyncStacking
// ============================================================================
test('8. Асинхронный pipe: отмена устаревшего запроса, гонки резолвов и условные ветки', ({
  value,
  event,
  when,
}) => {
  const { sm } = createTestStore();

  const mode = sm.reactiveCell<'fast' | 'slow'>('fast');
  const fastVal = sm.reactiveCell('F1');
  const slowVal = sm.reactiveCell('S1');

  let computeRuns = 0;
  let cleanupCalls = 0;
  const pendingResolvers: Array<() => void> = [];

  const asyncBranch = sm.computedCell(() => {
    computeRuns++;
    const currentMode = mode.get();
    const captureDeps = sm.asyncStacking();

    return sm.pipe<string>((put) => {
      pendingResolvers.push(() => {
        captureDeps(() => {
          if (currentMode === 'fast') {
            put(`fast:${fastVal.get()}`);
          } else {
            put(`slow:${slowVal.get()}`);
          }
        });
      });

      return () => {
        cleanupCalls++;
      };
    });
  });

  value(
    'До резолва pipe возвращает символ awaiting',
    () => asyncBranch.get() === awaiting,
    (v) => v.mustBeEquals('статус awaiting', true)
  );

  event(
    'asyncPipeLifecycle',
    'Резолв fast, переключение на slow до резолва старого, проверка отписки от fastVal',
    async ({ happend }) => {
      // 1. Резолвим первый запрос (ветка fast)
      pendingResolvers[0]();
      await flushMicrotasks();
      await flushMicrotasks();

      const afterFirstResolve = asyncBranch.get();

      // 2. Переключаем режим на slow -> должен вызваться cleanup предыдущего pipe
      mode.set('slow');
      await flushMicrotasks();
      await flushMicrotasks();

      const cleanupAfterModeSwitch = cleanupCalls;

      // 3. Резолвим второй запрос (ветка slow)
      pendingResolvers[1]();
      await flushMicrotasks();
      await flushMicrotasks();

      const afterSecondResolve = asyncBranch.get();

      // 4. Меняем неактивную зависимость fastVal -> пересчёта быть НЕ должно!
      const runsBeforeDeadAsyncDep = computeRuns;
      fastVal.set('F2_DEAD');
      await flushMicrotasks();
      await flushMicrotasks();

      const runsAfterDeadAsyncDep = computeRuns;

      // 5. Меняем активную зависимость slowVal -> запускается 3-й pipe,
      // но до его резолва пробуем дёрнуть старый pendingResolvers[1] (гонка!)
      slowVal.set('S2');
      await flushMicrotasks();
      await flushMicrotasks();

      pendingResolvers[1](); // устаревший резолвер — должен быть проигнорирован!
      await flushMicrotasks();
      const afterStaleResolve = asyncBranch.get();

      pendingResolvers[2](); // актуальный резолвер
      await flushMicrotasks();
      await flushMicrotasks();

      happend(true, {
        afterFirstResolve,
        cleanupAfterModeSwitch,
        afterSecondResolve,
        runsBeforeDeadAsyncDep,
        runsAfterDeadAsyncDep,
        afterStaleResolve,
        finalValue: asyncBranch.get(),
      });
    },
    { timeout: 500 }
  );

  when('asyncPipeLifecycle', ({ eventData, value: v }) => {
    v(
      'Первый резолв установил fast:F1',
      () => eventData.afterFirstResolve,
      (t) => t.mustBeEquals('fast:F1', 'fast:F1')
    );
    v(
      'При смене зависимости вызвался cleanup предыдущего pipe',
      () => eventData.cleanupAfterModeSwitch,
      (t) => t.mustBeEquals('1 вызов cleanup', 1)
    );
    v(
      'После переключения на slow изменение старой async-зависимости fastVal не триггерит пересчёт',
      () =>
        eventData.runsAfterDeadAsyncDep === eventData.runsBeforeDeadAsyncDep,
      (t) => t.mustBeEquals('отписка в asyncStacking сработала', true)
    );
    v(
      'Устаревший резолвер после перезапуска pipe был проигнорирован, а свежий применился',
      () => [eventData.afterStaleResolve, eventData.finalValue],
      (t) =>
        t.mustBeEquals('сначала awaiting, потом slow:S2', [awaiting, 'slow:S2'])
    );
  });
});

// ============================================================================
// 9. asyncStackedAction (автоотмена) и поведение массива в статусе awaiting
// ============================================================================
test('9. asyncStackedAction: автоотмена при повторном вызове и awaiting-массив с .map()', ({
  value,
  event,
  when,
}) => {
  const { sm } = createTestStore();

  let cancelCount = 0;
  let runAction!: (tag: string) => string | null;

  const controller = sm.computedCell(() => {
    runAction = sm.asyncStackedAction((tag: string) => ({
      result: `ok:${tag}`,
      cancelAction: () => {
        cancelCount++;
      },
    }));
    return true;
  });

  controller.get();

  const r1 = runAction('req1');
  const r2 = runAction('req2');

  value(
    'asyncStackedAction возвращает результат и отменяет предыдущий вызов при повторном',
    () => ({ r1, r2, cancelCount }),
    (v) =>
      v.mustBeEquals('первый отменён, оба вернули результат', {
        r1: 'ok:req1',
        r2: 'ok:req2',
        cancelCount: 1,
      })
  );

  // Регрессионный тест: асинхронный массив в статусе awaiting + производный .map()
  let resolveAsyncList!: (items: Array<{ id: number; val: number }>) => void;

  const asyncList = sm.computedCell(
    () =>
      sm.pipe<Array<{ id: number; val: number }>>((put) => {
        resolveAsyncList = put;
      }),
    { isArray: true }
  );

  const mappedAsyncList = asyncList.map((item) => item.val * 10);

  value(
    'Асинхронный массив до резолва возвращает awaiting и size() === 0',
    () => [asyncList.get() === awaiting, asyncList.size()],
    (v) => v.mustBeEquals('awaiting и size=0', [true, 0])
  );

  event(
    'resolveAwaitingArray',
    'Резолв асинхронного массива и проверка производного .map()',
    async ({ happend }) => {
      resolveAsyncList([
        { id: 1, val: 2 },
        { id: 2, val: 5 },
      ]);
      await flushMicrotasks();
      await flushMicrotasks();

      happend(true, {
        rawList: asyncList.get(),
        mapped: mappedAsyncList.get(),
        sizeAfter: asyncList.size(),
      });
    },
    { timeout: 500 }
  );

  when('resolveAwaitingArray', ({ eventData, value: v }) => {
    v(
      'После резолва массив и производный .map() обновились корректно',
      () => [eventData.sizeAfter, eventData.mapped],
      (t) => t.mustBeEquals('size=2 и [20, 50]', [2, [20, 50]])
    );
  });
});
// ============================================================================
// 10. eventCell: точечная и общая подписка, addHandler и смена слушаемого события
// ============================================================================
test('10. eventCell: listen(), addHandler(), смена активного события и отписка', ({
  value,
  event,
  when,
}) => {
  const { sm } = createTestStore();

  let currentEvent: [string, { eventData: any[] }] = [
    'ping',
    { eventData: [1] },
  ];
  const bus = sm.eventCell(() => currentEvent, ['ping', 'pong', 'reset']);

  const handlerLog: string[] = [];
  bus.addHandler((evName, payload) => {
    handlerLog.push(`${evName}:${payload}`);
  }, 'pong');

  const activeChannel = sm.reactiveCell<'ping' | 'pong'>('ping');
  let watcherRuns = 0;

  const channelWatcher = sm.computedCell(() => {
    watcherRuns++;
    bus.listen(activeChannel.get());
    return watcherRuns;
  });

  value(
    'Инициализация слушателя канала ping',
    () => channelWatcher.get(),
    (v) => v.mustBeEquals('1 запуск при инициализации', 1)
  );

  event(
    'eventBusFlow',
    'Отправка событий ping/pong, переключение канала и проверка отписки',
    async ({ happend }) => {
      // 1. Шлём pong (слушатель подписан на ping, но addHandler подписан на pong)
      currentEvent = ['pong', { eventData: [10] }];
      bus.notify();
      await flushMicrotasks();
      await flushMicrotasks();

      const afterPongOnPing = {
        watcherRuns: channelWatcher.get(),
        handlerLog: [...handlerLog],
      };

      // 2. Шлём ping -> channelWatcher должен проснуться
      currentEvent = ['ping', { eventData: [20] }];
      bus.notify();
      await flushMicrotasks();
      await flushMicrotasks();

      const afterPing = channelWatcher.get();

      // 3. Переключаем слушатель с ping на pong
      activeChannel.set('pong');
      await flushMicrotasks();
      await flushMicrotasks();

      const runsAfterChannelSwitch = channelWatcher.get();

      // 4. Снова шлём ping -> после переключения на pong watcher НЕ должен проснуться!
      currentEvent = ['ping', { eventData: [30] }];
      bus.notify();
      await flushMicrotasks();
      await flushMicrotasks();

      const runsAfterOldPing = channelWatcher.get();

      // 5. Шлём pong -> watcher просыпается
      currentEvent = ['pong', { eventData: [40] }];
      bus.notify();
      await flushMicrotasks();
      await flushMicrotasks();

      happend(true, {
        afterPongOnPing,
        afterPing,
        runsAfterChannelSwitch,
        runsAfterOldPing,
        finalRuns: channelWatcher.get(),
        handlerLog,
      });
    },
    { timeout: 500 }
  );

  when('eventBusFlow', ({ eventData, value: v }) => {
    v(
      'Событие pong не разбудило слушателя ping, но сработал addHandler("pong")',
      () => eventData.afterPongOnPing,
      (t) =>
        t.mustBeEquals('watcherRuns=1, handlerLog=["pong:10"]', {
          watcherRuns: 1,
          handlerLog: ['pong:10'],
        })
    );
    v(
      'Целевое событие ping разбудило watcher',
      () => eventData.afterPing,
      (t) => t.mustBeEquals('watcherRuns=2', 2)
    );
    v(
      'После смены подписки на pong старое событие ping больше не триггерит watcher',
      () => eventData.runsAfterOldPing === eventData.runsAfterChannelSwitch,
      (t) => t.mustBeEquals('отписка от старого события сработала', true)
    );
    v(
      'Новое событие pong разбудило watcher и addHandler',
      () => [eventData.finalRuns, eventData.handlerLog],
      (t) =>
        t.mustBeEquals('finalRuns=4, handlerLog=["pong:10","pong:40"]', [
          4,
          ['pong:10', 'pong:40'],
        ])
    );
  });
});

// ============================================================================
// 11. Каскадная мутация изнутри actionCell и защита от вызова вне контекста
// ============================================================================
test('11. Мутация reactiveCell изнутри actionCell и ошибки контекста asyncStacking', ({
  value,
  event,
  when,
}) => {
  const { sm } = createTestStore();

  value(
    'Вызов asyncStacking() вне контекста реактивности выбрасывает ошибку',
    () => sm.asyncStacking(),
    (v) =>
      v.mustBeCatched(
        'Поймана ошибка контекста',
        /вне какого-либо контекста/,
        Error
      )
  );

  value(
    'Вызов asyncStackedAction() вне контекста реактивности выбрасывает ошибку',
    () => sm.asyncStackedAction(() => 1),
    (v) =>
      v.mustBeCatched(
        'Поймана ошибка контекста',
        /вне какого-либо контекста/,
        Error
      )
  );

  const trigger = sm.reactiveCell(1);
  const mirror = sm.reactiveCell(0);

  // Экшен, который при изменении trigger мутирует другую ячейку mirror
  const syncMirror = sm.actionCell(() => {
    const val = trigger.get();
    mirror.set(val * 100);
  });
  syncMirror();

  event(
    'actionCascade',
    'Мутация другой ячейки внутри actionCell',
    async ({ happend }) => {
      await flushMicrotasks();
      await flushMicrotasks();

      const initialMirror = mirror.get();

      trigger.set(5);
      // Ждём 2 волны: волна 1 (trigger -> action -> mirror.set) и волна 2 (mirror commit)
      await flushMicrotasks();
      await flushMicrotasks();
      await flushMicrotasks();
      await flushMicrotasks();

      happend(true, { initialMirror, finalMirror: mirror.get() });
    },
    { timeout: 500 }
  );

  when('actionCascade', ({ eventData, value: v }) => {
    v(
      'Каскадная мутация изнутри actionCell корректно обновила вторую ячейку',
      () => eventData,
      (t) =>
        t.mustBeEquals('initialMirror=100, finalMirror=500', {
          initialMirror: 100,
          finalMirror: 500,
        })
    );
  });
});

// ============================================================================
// 12. Стресс-бенчмарк дедупликации: 5 000 мутаций на 100 узлах
// ============================================================================
test('12. Стресс-бенчмарк: 5 000 мутаций на 100 узлах с дедупликацией', ({
  event,
  when,
}) => {
  const { sm } = createTestStore();
  const CELLS = 100;
  const MUTATIONS = 50;
  const payload = Array.from({ length: 100 }, (_, i) => i);

  event(
    'stressDeduplication',
    'Прогон 5 000 set() на 100 тяжёлых computed-узлах',
    async ({ happend, eventTesting }) => {
      const cells = Array.from({ length: CELLS }, (_, i) => sm.reactiveCell(i));
      let heavyComputes = 0;

      const views = cells.map((cell) =>
        sm.computedCell(() => {
          heavyComputes++;
          const base = cell.get();
          return payload.reduce((acc, x) => acc + ((x + base) % 7), 0);
        })
      );

      views.forEach((v) => v.get());
      heavyComputes = 0;

      for (let m = 0; m < MUTATIONS; m++) {
        for (let c = 0; c < CELLS; c++) {
          cells[c].set(c + m);
        }
      }

      await flushMicrotasks();
      await flushMicrotasks();

      eventTesting.mustBeFasterThan(150);
      happend(true, { heavyComputes });
    },
    { timeout: 1000 }
  );

  when('stressDeduplication', ({ eventData, value: v }) => {
    v(
      'Дедупликация отсекла 4 900 лишних вычислений',
      () => eventData.heavyComputes,
      (t) => t.mustBeEquals('выполнено ровно 100 вычислений из 5000', 100)
    );
  });
});
// ============================================================================
// 13. Вложенные вызовы computedCell / actionCell при инициализации (изоляция стека)
// ============================================================================
test('13. Изоляция стека зависимостей при вложенной инициализации computedCell и actionCell', ({
  value,
  event,
  when,
}) => {
  const { sm } = createTestStore();

  const outerDep = sm.reactiveCell('OUTER_1');
  const innerDep = sm.reactiveCell('INNER_1');
  const afterDep = sm.reactiveCell('AFTER_1');

  let outerRuns = 0;
  let innerRuns = 0;

  let innerComputed!: ReturnType<typeof sm.computedCell<string>>;

  const outerAction = sm.actionCell(() => {
    outerRuns++;
    const o = outerDep.get();

    // Создаём и впервые читаем вложенный computedCell прямо во время выполнения outerAction
    if (!innerComputed) {
      innerComputed = sm.computedCell(() => {
        innerRuns++;
        return innerDep.get();
      });
    }
    const i = innerComputed.get();

    // Продолжаем читать зависимости внешнего экшена ПОСЛЕ popStack внутреннего computed
    const a = afterDep.get();

    void `${o}:${i}:${a}`;
  });

  outerAction(); // init: outerRuns=1, innerRuns=1

  value(
    'Первичная вложенная инициализация прошла по 1 разу',
    () => [outerRuns, innerRuns],
    (v) => v.mustBeEquals('outer=1, inner=1', [1, 1])
  );

  event(
    'nestedStackIsolation',
    'Меняем отдельно innerDep, затем afterDep',
    async ({ happend }) => {
      // 1. Меняем innerDep -> должен пересчитаться innerComputed и через него outerAction
      innerDep.set('INNER_2');
      await flushMicrotasks();
      await flushMicrotasks();

      const afterInnerChange = { outerRuns, innerRuns };

      // 2. Меняем afterDep (читается ПОСЛЕ popStack внутреннего) -> innerComputed НЕ должен дёрнуться!
      afterDep.set('AFTER_2');
      await flushMicrotasks();
      await flushMicrotasks();

      happend(true, {
        afterInnerChange,
        finalRuns: { outerRuns, innerRuns },
      });
    },
    { timeout: 500 }
  );

  when('nestedStackIsolation', ({ eventData, value: v }) => {
    v(
      'Изменение innerDep обновило оба уровня',
      () => eventData.afterInnerChange,
      (t) => t.mustBeEquals('outer=2, inner=2', { outerRuns: 2, innerRuns: 2 })
    );
    v(
      'Зависимость afterDep привязалась только к внешнему action, не задев внутренний computed',
      () => eventData.finalRuns,
      (t) => t.mustBeEquals('outer=3, inner=2', { outerRuns: 3, innerRuns: 2 })
    );
  });
});

// ============================================================================
// 14. Несколько вызовов .get(selector) к одной ячейке с разными comparableKeys
// ============================================================================
test('14. Мульти-селекторы comparableKeys на одну и ту же ячейку', ({
  value,
  event,
  when,
}) => {
  const { sm } = createTestStore();

  const profile = sm.reactiveCell({
    name: 'Ivan',
    role: 'viewer',
    lastLogin: 100,
  });

  let runs = 0;
  const summary = sm.computedCell(() => {
    runs++;
    // Два независимых чтения одной ячейки с разными селекторами ключей
    const name = profile.get((p) => [p.name]).name;
    const role = profile.get((p) => [p.role]).role;
    return `${name} (${role})`;
  });

  value(
    'Инициализация мульти-селектора',
    () => [summary.get(), runs],
    (v) => v.mustBeEquals('Ivan (viewer) за 1 запуск', ['Ivan (viewer)', 1])
  );

  event(
    'multiSelectorTest',
    'Меняем lastLogin (игнор), затем role (срабатывает 2-й селектор), затем name (срабатывает 1-й)',
    async ({ happend }) => {
      // 1. Меняем только lastLogin -> оба селектора молчат
      profile.set({ name: 'Ivan', role: 'viewer', lastLogin: 200 });
      await flushMicrotasks();
      await flushMicrotasks();

      const afterNoise = { val: summary.get(), runs };

      // 2. Меняем только role -> 1-й селектор [name] не изменился, но 2-й [role] изменился -> пересчёт!
      profile.set({ name: 'Ivan', role: 'admin', lastLogin: 200 });
      await flushMicrotasks();
      await flushMicrotasks();

      const afterRoleChange = { val: summary.get(), runs };

      // 3. Меняем только name -> пересчёт!
      profile.set({ name: 'Petr', role: 'admin', lastLogin: 200 });
      await flushMicrotasks();
      await flushMicrotasks();

      happend(true, {
        afterNoise,
        afterRoleChange,
        afterNameChange: { val: summary.get(), runs },
      });
    },
    { timeout: 500 }
  );

  when('multiSelectorTest', ({ eventData, value: v }) => {
    v(
      'Нерелевантное поле lastLogin проигнорировано',
      () => eventData.afterNoise,
      (t) =>
        t.mustBeEquals('Ivan (viewer), runs=1', {
          val: 'Ivan (viewer)',
          runs: 1,
        })
    );
    v(
      'Изменение второго селектора (role) вызвало пересчёт',
      () => eventData.afterRoleChange,
      (t) =>
        t.mustBeEquals('Ivan (admin), runs=2', { val: 'Ivan (admin)', runs: 2 })
    );
    v(
      'Изменение первого селектора (name) вызвало пересчёт',
      () => eventData.afterNameChange,
      (t) =>
        t.mustBeEquals('Petr (admin), runs=3', { val: 'Petr (admin)', runs: 3 })
    );
  });
});
// ============================================================================
// 15. getItemCellByIndex при сжатии и повторном росте массива + reduce({ isArray: true })
// ============================================================================
test('15. Сжатие и повторный рост массива (getItemCellByIndex) и reduce как реактивный массив', ({
  value,
  event,
  when,
}) => {
  const { sm } = createTestStore();

  const items = sm.reactiveCell(['a', 'b', 'c'], {
    getListCellId: (_, index) => index,
  });

  const slot2 = items.getItemCellByIndex(2);
  let slot2Runs = 0;
  const slot2Watcher = sm.computedCell(() => {
    slot2Runs++;
    return slot2.get();
  });

  // reduce с { isArray: true } — должен вернуть декоратор массива (size, getItemCellById и т.д.)
  const rawNums = sm.reactiveCell([
    { id: 'x', val: 1 },
    { id: 'y', val: 2 },
  ]);

  const doubledItems = rawNums.reduce(
    (acc, item) => {
      acc.push({ id: item.id, val: item.val * 10 });
      return acc;
    },
    () => [] as Array<{ id: string; val: number }>,
    { isArray: true }
  );

  const reducedItemY = doubledItems.getItemCellById('y');

  value(
    'Начальное значение slot2 и элемента из reduce({ isArray: true })',
    () => [slot2Watcher.get(), doubledItems.size(), reducedItemY.get()?.val],
    (v) => v.mustBeEquals('"c", size=2, val=20', ['c', 2, 20])
  );

  event(
    'shrinkAndGrowArray',
    'Укорачиваем массив до 2 элементов, затем снова расширяем до 3',
    async ({ happend }) => {
      // 1. Укорачиваем массив -> slot2 должен стать undefined
      items.set(['a', 'b']);
      await flushMicrotasks();
      await flushMicrotasks();

      const valWhenShrunk = slot2Watcher.get();
      const runsWhenShrunk = slot2Runs;

      // 2. Расширяем массив обратно до 3 элементов -> тот же slot2 должен ожить и вернуть 'd'
      items.set(['a', 'b', 'd']);
      await flushMicrotasks();
      await flushMicrotasks();

      // 3. Обновляем rawNums -> проверяем обновление внутри reduce({ isArray: true })
      rawNums.set([
        { id: 'x', val: 1 },
        { id: 'y', val: 5 },
      ]);
      await flushMicrotasks();
      await flushMicrotasks();

      happend(true, {
        valWhenShrunk,
        runsWhenShrunk,
        valWhenRegrown: slot2Watcher.get(),
        runsWhenRegrown: slot2Runs,
        reducedYAfter: reducedItemY.get()?.val,
      });
    },
    { timeout: 500 }
  );

  when('shrinkAndGrowArray', ({ eventData, value: v }) => {
    v(
      'При укорачивании массива вышедший за границы slot2 вернул undefined',
      () => [eventData.valWhenShrunk, eventData.runsWhenShrunk],
      (t) => t.mustBeEquals('undefined и 2 запуска', [undefined, 2])
    );
    v(
      'При повторном росте массива тот же slot2 ожил и вернул новое значение "d"',
      () => [eventData.valWhenRegrown, eventData.runsWhenRegrown],
      (t) => t.mustBeEquals('"d" и 3 запуска', ['d', 3])
    );
    v(
      'reduce({ isArray: true }) корректно обновляет ячейки по ID',
      () => eventData.reducedYAfter,
      (t) => t.mustBeEquals('стало 50', 50)
    );
  });
});

// ============================================================================
// 16. Комбинация двух независимых pipe и подписка eventCell.listen() на все события
// ============================================================================
test('16. Комбинация двух pipe в одном computed и общая подписка eventCell.listen()', ({
  value,
  event,
  when,
}) => {
  const { sm } = createTestStore();

  let resolveFirst!: (v: number) => void;
  let resolveSecond!: (v: number) => void;

  const p1 = sm.computedCell(() =>
    sm.pipe<number>((put) => {
      resolveFirst = put;
    })
  );
  const p2 = sm.computedCell(() =>
    sm.pipe<number>((put) => {
      resolveSecond = put;
    })
  );

  // Комбинирующий computed ждёт, пока оба pipe выйдут из статуса awaiting
  const combined = sm.computedCell(() => {
    const v1 = p1.get();
    const v2 = p2.get();
    if (v1 === awaiting || v2 === awaiting) {
      return awaiting;
    }
    return v1 + v2;
  });

  // Проверка eventCell.listen() без аргументов (подписка на все события)
  let ev: [string, { eventData: any[] }] = ['init', { eventData: [] }];
  const globalBus = sm.eventCell(() => ev, ['start', 'stop', 'tick']);

  const receivedEvents: string[] = [];
  const allEventsWatcher = sm.computedCell(() => {
    globalBus.listen();
    receivedEvents.push(ev[0]);
    return receivedEvents.length;
  });

  value(
    'Начальное состояние combined === awaiting и инициализация globalBus',
    () => [
      combined.get() === awaiting,
      allEventsWatcher.get(),
      [...receivedEvents],
    ],
    (v) => v.mustBeEquals('awaiting, 1 запуск, ["init"]', [true, 1, ['init']])
  );

  event(
    'combinePipesAndGlobalListen',
    'Поочерёдный резолв двух pipe и отправка разных событий в globalBus',
    async ({ happend }) => {
      // 1. Резолвим только первый pipe -> combined всё ещё должен оставаться awaiting
      resolveFirst(10);
      await flushMicrotasks();
      await flushMicrotasks();

      const afterOnlyFirst = combined.get() === awaiting;

      // 2. Резолвим второй pipe -> combined должен стать 35
      resolveSecond(25);
      await flushMicrotasks();
      await flushMicrotasks();

      const afterBothResolved = combined.get();

      // 3. Шлём разные события в globalBus — watcher без аргументов в listen() ловит все
      ev = ['start', { eventData: [] }];
      globalBus.notify();
      await flushMicrotasks();
      await flushMicrotasks();

      ev = ['stop', { eventData: [] }];
      globalBus.notify();
      await flushMicrotasks();
      await flushMicrotasks();

      happend(true, {
        afterOnlyFirst,
        afterBothResolved,
        receivedEvents: [...receivedEvents],
      });
    },
    { timeout: 500 }
  );

  when('combinePipesAndGlobalListen', ({ eventData, value: v }) => {
    v(
      'Пока второй pipe не зарезолвился, combined остаётся awaiting',
      () => eventData.afterOnlyFirst,
      (t) => t.mustBeEquals('true', true)
    );
    v(
      'После резолва обоих pipe combined вычислил сумму',
      () => eventData.afterBothResolved,
      (t) => t.mustBeEquals('равно 35', 35)
    );
    v(
      'eventCell.listen() без аргументов поймал все события шины',
      () => eventData.receivedEvents,
      (t) =>
        t.mustBeEquals('["init", "start", "stop"]', ['init', 'start', 'stop'])
    );
  });
});
// ============================================================================
// 17. Реактивный порядок элементов: getOrderById, watchOrderById и watchOrderByIdRelativeNeighbors
// ============================================================================
test('17. Отслеживание позиции элемента: getOrderById, watchOrderById и watchOrderByIdRelativeNeighbors', ({
  value,
  event,
  when,
}) => {
  const { sm } = createTestStore();

  const items = sm.reactiveCell([
    { id: 'a', label: 'A' },
    { id: 'b', label: 'B' },
    { id: 'c', label: 'C' },
    { id: 'd', label: 'D' },
  ]);

  let absRunsC = 0;
  const absOrderC = sm.computedCell(() => {
    absRunsC++;
    return items.watchOrderById('c');
  });

  let relRunsC = 0;
  const relOrderC = sm.computedCell(() => {
    relRunsC++;
    return items.watchOrderByIdRelativeNeighbors('c');
  });

  value(
    'Начальные позиции элемента "c" (индекс 2, соседи b и d)',
    () => [
      items.getOrderById('c'),
      absOrderC.get(),
      relOrderC.get(),
      absRunsC,
      relRunsC,
    ],
    (v) => v.mustBeEquals('индекс 2 и по 1 запуску', [2, 2, 2, 1, 1])
  );

  event(
    'orderTrackingFlow',
    'Вставка в начало (меняется индекс, но не соседи), затем перестановка соседей и удаление',
    async ({ happend }) => {
      // 1. Вставляем 'x' в начало: ['x', 'a', 'b', 'c', 'd']
      // Индекс 'c' стал 3 (absOrderC должен сработать), но соседи 'b' и 'd' не изменились (relOrderC молчит!)
      items.set([
        { id: 'x', label: 'X' },
        { id: 'a', label: 'A' },
        { id: 'b', label: 'B' },
        { id: 'c', label: 'C' },
        { id: 'd', label: 'D' },
      ]);
      await flushMicrotasks();
      await flushMicrotasks();

      const afterPrepend = {
        rawOrder: items.getOrderById('c'),
        absVal: absOrderC.get(),
        absRuns: absRunsC,
        relVal: relOrderC.get(),
        relRuns: relRunsC,
      };

      // 2. Меняем местами 'b' и 'c': ['x', 'a', 'c', 'b', 'd']
      // Теперь изменились и индекс (стал 2), и соседи ('a' и 'b') -> должны сработать оба!
      items.set([
        { id: 'x', label: 'X' },
        { id: 'a', label: 'A' },
        { id: 'c', label: 'C' },
        { id: 'b', label: 'B' },
        { id: 'd', label: 'D' },
      ]);
      await flushMicrotasks();
      await flushMicrotasks();

      const afterSwap = {
        rawOrder: items.getOrderById('c'),
        absVal: absOrderC.get(),
        absRuns: absRunsC,
        relVal: relOrderC.get(),
        relRuns: relRunsC,
      };

      // 3. Удаляем элемент 'c' из массива -> все должны вернуть null
      items.set([
        { id: 'x', label: 'X' },
        { id: 'a', label: 'A' },
        { id: 'b', label: 'B' },
        { id: 'd', label: 'D' },
      ]);
      await flushMicrotasks();
      await flushMicrotasks();

      happend(true, {
        afterPrepend,
        afterSwap,
        afterDelete: {
          rawOrder: items.getOrderById('c'),
          absVal: absOrderC.get(),
          relVal: relOrderC.get(),
        },
      });
    },
    { timeout: 500 }
  );

  when('orderTrackingFlow', ({ eventData, value: v }) => {
    v(
      'При вставке в начало watchOrderById обновился на 3, а watchOrderByIdRelativeNeighbors (соседи b и d) не дёрнулся',
      () => eventData.afterPrepend,
      (t) =>
        t.mustBeEquals('abs=3 (2 запуска), rel=2 (1 запуск)', {
          rawOrder: 3,
          absVal: 3,
          absRuns: 2,
          relVal: 2,
          relRuns: 1,
        })
    );
    v(
      'При перестановке с соседом обновились оба реактивных ордера',
      () => eventData.afterSwap,
      (t) =>
        t.mustBeEquals('abs=2 (3 запуска), rel=2 (2 запуска)', {
          rawOrder: 2,
          absVal: 2,
          absRuns: 3,
          relVal: 2,
          relRuns: 2,
        })
    );
    v(
      'После удаления элемента все методы порядка возвращают null',
      () => eventData.afterDelete,
      (t) =>
        t.mustBeEquals('все равны null', {
          rawOrder: null,
          absVal: null,
          relVal: null,
        })
    );
  });
});
// ============================================================================
// 18. Методы массива (push, pop, shift, unshift, splice, slice) и watchAdded / watchDeleted
// ============================================================================
test('18. Мутирующие методы массива (батч в одном тике) и подписки watchAdded / watchDeleted / watchUpdateDetails', ({
  value,
  event,
  when,
}) => {
  const { sm } = createTestStore();

  const items = sm.reactiveCell([
    { id: 1, name: 'one' },
    { id: 2, name: 'two' },
    { id: 3, name: 'three' },
  ]);

  let addedRuns = 0;
  const addedWatcher = sm.computedCell(() => {
    addedRuns++;
    return items.watchAdded();
  });

  let deletedRuns = 0;
  const deletedWatcher = sm.computedCell(() => {
    deletedRuns++;
    return items.watchDeleted();
  });

  let detailsRuns = 0;
  const detailsWatcher = sm.computedCell(() => {
    detailsRuns++;
    return items.watchUpdateDetails();
  });

  value(
    'Начальное состояние getUpdateDetails и наблюдателей',
    () => ({
      syncDetails: items.getUpdateDetails(),
      added: addedWatcher.get(),
      deleted: deletedWatcher.get(),
      details: detailsWatcher.get(),
    }),
    (v) =>
      v.mustBeEquals('added=[1,2,3], deleted=[]', {
        syncDetails: { added: Array.of(1, 2, 3), deleted: [] },
        added: Array.of(1, 2, 3),
        deleted: [],
        details: { added: Array.of(1, 2, 3), deleted: [] },
      })
  );

  event(
    'arrayMethodsAndWatchers',
    'Серия push/unshift/splice в одном тике, затем pop/shift и немутирующий sort для computed',
    async ({ happend }) => {
      // 1. В одном тике делаем unshift(0), push(4, 5) и splice(2, 1) (удаляем id=2)
      const lenAfterUnshift = items.unshift({ id: 0, name: 'zero' });
      const lenAfterPush = items.push(
        { id: 4, name: 'four' },
        { id: 5, name: 'five' }
      );
      const splicedOut = items.splice(2, 1);

      // До микротаски current всё ещё не изменён
      const syncIdsBeforeTick = items.get().map((x) => x.id);

      await flushMicrotasks();
      await flushMicrotasks();

      const afterBatch1 = {
        lenAfterUnshift,
        lenAfterPush,
        splicedIds: splicedOut.map((x) => x.id),
        syncIdsBeforeTick,
        idsAfterTick: items.get().map((x) => x.id),
        added: addedWatcher.get(),
        deleted: deletedWatcher.get(),
        details: detailsWatcher.get(),
        runs: { addedRuns, deletedRuns, detailsRuns },
      };

      // 2. Только удаление через pop() и shift() в одном тике (added пуст -> addedWatcher молчит!)
      const popped = items.pop();
      const shifted = items.shift();
      await flushMicrotasks();
      await flushMicrotasks();

      const afterBatch2 = {
        poppedId: popped?.id,
        shiftedId: shifted?.id,
        idsAfterPopShift: items.get().map((x) => x.id),
        addedRunsAfterDeleteOnly: addedRuns,
        deleted: deletedWatcher.get(),
        details: detailsWatcher.get(),
      };

      // 3. Проверка slice() (как computed-ячейки) и немутирующего sort() на computed-массиве
      const sliced = items.slice(0, 2);
      const filtered = items.filter((x) => x.id >= 1);
      const sortedComputed = filtered.toSorted((a, b) => b.id - a.id);

      happend(true, {
        afterBatch1,
        afterBatch2,
        slicedIds: sliced.get().map((x) => x.id),
        sortedComputedIds: sortedComputed
          ? sortedComputed.get().map((x) => x.id)
          : [],
        filteredUntouchedIds: filtered.get().map((x) => x.id),
      });
    },
    { timeout: 500 }
  );

  when('arrayMethodsAndWatchers', ({ eventData, value: v }) => {
    v(
      'Батч unshift + push + splice выполнился за 1 коммит и вернул корректные значения',
      () => eventData.afterBatch1,
      (t) =>
        t.mustBeEquals('ids=[0, 1, 3, 4, 5], added=[0, 4, 5], deleted=[2]', {
          lenAfterUnshift: 4,
          lenAfterPush: 6,
          splicedIds: Array.of(2),
          syncIdsBeforeTick: Array.of(1, 2, 3),
          idsAfterTick: Array.of(0, 1, 3, 4, 5),
          added: Array.of(0, 4, 5),
          deleted: Array.of(2),
          details: { added: Array.of(0, 4, 5), deleted: Array.of(2) },
          runs: { addedRuns: 2, deletedRuns: 2, detailsRuns: 2 },
        })
    );
    v(
      'При pop() и shift() обновился watchDeleted, а watchAdded не дёрнулся',
      () => eventData.afterBatch2,
      (t) =>
        t.mustBeEquals('popped=5, shifted=0, addedRuns остался 2', {
          poppedId: 5,
          shiftedId: 0,
          idsAfterPopShift: Array.of(1, 3, 4),
          addedRunsAfterDeleteOnly: 2,
          deleted: Array.of(0, 5),
          details: { added: [], deleted: Array.of(0, 5) },
        })
    );
    v(
      'slice() вернул computed-срез, а computed.sort() отсортировал копию без мутации исходного filtered',
      () => [
        eventData.slicedIds,
        eventData.sortedComputedIds,
        eventData.filteredUntouchedIds,
      ],
      (t) =>
        t.mustBeEquals(
          'slice=[1, 3], sorted=[4, 3, 1], filtered=[1, 3, 4]',
          Array.of(Array.of(1, 3), Array.of(4, 3, 1), Array.of(1, 3, 4))
        )
    );
  });
});
// ============================================================================
// 19. Реактивный список ID (watchSortedIds) и двусторонний маппинг index <-> id
// ============================================================================
test('19. watchSortedIds, getIdByIndex и watchIdByIndex (включая awaiting и выход за границы)', ({
  value,
  event,
  when,
}) => {
  const { sm } = createTestStore();

  const items = sm.reactiveCell([
    { id: 'u1', name: 'Alice', rank: 2 },
    { id: 'u2', name: 'Bob', rank: 1 },
    { id: 'u3', name: 'Charlie', rank: 3 },
  ]);

  let sortedIdsRuns = 0;
  const sortedIdsWatcher = sm.computedCell(() => {
    sortedIdsRuns++;
    return items.watchSortedIds();
  });

  let idAt0Runs = 0;
  const idAt0Watcher = sm.computedCell(() => {
    idAt0Runs++;
    return items.watchIdByIndex(0);
  });

  let idAt2Runs = 0;
  const idAt2Watcher = sm.computedCell(() => {
    idAt2Runs++;
    return items.watchIdByIndex(2);
  });

  // Проверка поведения watchSortedIds на awaiting-массиве
  let resolveAsyncArr!: (v: Array<{ id: string }>) => void;
  const asyncArr = sm.computedCell(
    () =>
      sm.pipe<Array<{ id: string }>>((put) => {
        resolveAsyncArr = put;
      }),
    { isArray: true }
  );

  value(
    'Начальные значения watchSortedIds, getIdByIndex, watchIdByIndex и awaiting-массива',
    () => ({
      sortedIds: sortedIdsWatcher.get(),
      syncId0: items.getIdByIndex(0),
      syncIdOut: items.getIdByIndex(99),
      watchId0: idAt0Watcher.get(),
      watchId2: idAt2Watcher.get(),
      awaitingSortedIds: asyncArr.watchSortedIds(),
    }),
    (v) =>
      v.mustBeEquals('исходный порядок [u1, u2, u3] и awaiting -> []', {
        sortedIds: ['u1', 'u2', 'u3'],
        syncId0: 'u1',
        syncIdOut: null,
        watchId0: 'u1',
        watchId2: 'u3',
        awaitingSortedIds: [],
      })
  );

  event(
    'sortedIdsAndIndexMappingFlow',
    'Мутация данных без смены порядка, сортировка, укорачивание массива и резолв awaiting',
    async ({ happend }) => {
      // 1. Меняем только поле name у u1, сохраняя состав и порядок -> watchSortedIds и watchIdByIndex НЕ должны дёрнуться!
      const current = items.get();
      items.set([
        { id: 'u1', name: 'Alice_Updated', rank: 2 },
        current[1],
        current[2],
      ]);
      await flushMicrotasks();
      await flushMicrotasks();

      const afterDataOnlyMutation = {
        sortedIdsRuns,
        idAt0Runs,
        idAt2Runs,
      };

      // 2. Сортируем по rank: порядок становится ['u2', 'u1', 'u3']
      // На индексе 0 теперь 'u2' (idAt0Watcher срабатывает), а на индексе 2 остался 'u3' (idAt2Watcher молчит!)
      items.sort((a, b) => a.rank - b.rank);
      await flushMicrotasks();
      await flushMicrotasks();

      const afterSort = {
        sortedIds: sortedIdsWatcher.get(),
        sortedIdsRuns,
        watchId0: idAt0Watcher.get(),
        idAt0Runs,
        watchId2: idAt2Watcher.get(),
        idAt2Runs,
        syncId1: items.getIdByIndex(1),
        orderOfU2: items.getOrderById('u2'),
      };

      // 3. Укорачиваем массив до 2 элементов -> индекс 2 выходит за границы и должен вернуть null
      items.set([
        { id: 'u2', name: 'Bob', rank: 1 },
        { id: 'u1', name: 'Alice_Updated', rank: 2 },
      ]);
      await flushMicrotasks();
      await flushMicrotasks();

      const afterShrink = {
        sortedIds: sortedIdsWatcher.get(),
        watchId2: idAt2Watcher.get(),
        idAt2Runs,
        syncId2: items.getIdByIndex(2),
      };

      // 4. Резолвим асинхронный массив -> watchSortedIds должен вернуть актуальные id
      resolveAsyncArr([{ id: 'async_1' }, { id: 'async_2' }]);
      await flushMicrotasks();
      await flushMicrotasks();

      happend(true, {
        afterDataOnlyMutation,
        afterSort,
        afterShrink,
        resolvedAsyncIds: asyncArr.watchSortedIds(),
      });
    },
    { timeout: 500 }
  );

  when('sortedIdsAndIndexMappingFlow', ({ eventData, value: v }) => {
    v(
      'Обновление внутренних полей элемента без смены порядка не разбудило watchSortedIds и watchIdByIndex',
      () => eventData.afterDataOnlyMutation,
      (t) =>
        t.mustBeEquals('все счётчики остались равны 1', {
          sortedIdsRuns: 1,
          idAt0Runs: 1,
          idAt2Runs: 1,
        })
    );
    v(
      'После sort() обновились watchSortedIds и watchIdByIndex(0), а watchIdByIndex(2) промолчал',
      () => eventData.afterSort,
      (t) =>
        t.mustBeEquals('порядок [u2, u1, u3], idAt0Runs=2, idAt2Runs=1', {
          sortedIds: ['u2', 'u1', 'u3'],
          sortedIdsRuns: 2,
          watchId0: 'u2',
          idAt0Runs: 2,
          watchId2: 'u3',
          idAt2Runs: 1,
          syncId1: 'u1',
          orderOfU2: 0,
        })
    );
    v(
      'При сжатии массива watchIdByIndex(2) и getIdByIndex(2) вернули null',
      () => eventData.afterShrink,
      (t) =>
        t.mustBeEquals('sortedIds=[u2, u1], index 2 -> null (2 запуска)', {
          sortedIds: ['u2', 'u1'],
          watchId2: null,
          idAt2Runs: 2,
          syncId2: null,
        })
    );
    v(
      'После резолва awaiting-массива watchSortedIds вернул список его ID',
      () => eventData.resolvedAsyncIds,
      (t) => t.mustBeEquals('["async_1", "async_2"]', ['async_1', 'async_2'])
    );
  });
});
// ============================================================================
// 20. Граничные случаи watchSortedIds / watchIdByIndex:
//     no-op sort(), перестановка через set() без смены состава и кастомный getListCellId
// ============================================================================
test('20. No-op sort(), перестановка элементов через set() и кастомный getListCellId', ({
  value,
  event,
  when,
}) => {
  const { sm } = createTestStore();

  // Массив без поля id — используем кастомный getListCellId
  const list = sm.reactiveCell(
    [
      { key: 'alpha', weight: 1 },
      { key: 'beta', weight: 2 },
      { key: 'gamma', weight: 3 },
    ],
    {
      getListCellId: (item) => item.key,
    }
  );

  let sortedIdsRuns = 0;
  const sortedIds = sm.computedCell(() => {
    sortedIdsRuns++;
    return list.watchSortedIds();
  });

  let index1Runs = 0;
  const idAt1 = sm.computedCell(() => {
    index1Runs++;
    return list.watchIdByIndex(1);
  });

  value(
    'Начальное состояние с кастомным getListCellId',
    () => ({
      sortedIds: sortedIds.get(),
      idAt1: idAt1.get(),
      syncOrderBeta: list.getOrderById('beta'),
      syncId2: list.getIdByIndex(2),
    }),
    (v) =>
      v.mustBeEquals('["alpha", "beta", "gamma"], idAt1="beta"', {
        sortedIds: ['alpha', 'beta', 'gamma'],
        idAt1: 'beta',
        syncOrderBeta: 1,
        syncId2: 'gamma',
      })
  );

  event(
    'edgeOrderFlow',
    'No-op сортировка (порядок не меняется), затем перестановка тех же элементов через set()',
    async ({ happend }) => {
      // 1. Сортируем в том же порядке (1, 2, 3) -> реальный порядок не меняется
      list.sort((a, b) => a.weight - b.weight);
      await flushMicrotasks();
      await flushMicrotasks();

      const afterNoOpSort = {
        sortedIds: sortedIds.get(),
        idAt1: idAt1.get(),
        index1Runs,
      };

      // 2. Переставляем элементы местами через set() без добавления/удаления элементов:
      // ['gamma', 'alpha', 'beta']
      const [alpha, beta, gamma] = list.get();
      list.set([gamma, alpha, beta]);
      await flushMicrotasks();
      await flushMicrotasks();

      const afterReorderViaSet = {
        sortedIds: sortedIds.get(),
        sortedIdsRuns,
        idAt1: idAt1.get(),
        index1Runs,
        orderGamma: list.getOrderById('gamma'),
        orderBeta: list.getOrderById('beta'),
      };

      happend(true, {
        afterNoOpSort,
        afterReorderViaSet,
      });
    },
    { timeout: 500 }
  );

  when('edgeOrderFlow', ({ eventData, value: v }) => {
    v(
      'При сортировке, не меняющей порядок, watchIdByIndex(1) не сработал вхолостую',
      () => eventData.afterNoOpSort,
      (t) =>
        t.mustBeEquals('index1Runs=1, idAt1="beta"', {
          sortedIds: ['alpha', 'beta', 'gamma'],
          idAt1: 'beta',
          index1Runs: 1,
        })
    );
    v(
      'При перестановке существующих элементов через set() watchSortedIds и watchIdByIndex обновились',
      () => eventData.afterReorderViaSet,
      (t) =>
        t.mustBeEquals(
          'новый порядок ["gamma", "alpha", "beta"], idAt1="alpha"',
          {
            sortedIds: ['gamma', 'alpha', 'beta'],
            sortedIdsRuns: 2,
            idAt1: 'alpha',
            index1Runs: 2,
            orderGamma: 0,
            orderBeta: 2,
          }
        )
    );
  });
});
// ============================================================================
// 21. watchSortedIds и watchIdByIndex на производных computed-массивах
//     (.filter -> .map -> .slice -> .toSorted) и реакция actionCell
// ============================================================================
test('21. watchSortedIds и watchIdByIndex в computed-цепочках (.filter, .map, .slice, .toSorted) и actionCell', ({
  value,
  event,
  when,
}) => {
  const { sm } = createTestStore();

  const tasks = sm.reactiveCell([
    { id: 't1', active: true, priority: 3 },
    { id: 't2', active: false, priority: 1 },
    { id: 't3', active: true, priority: 2 },
    { id: 't4', active: true, priority: 4 },
  ]);

  const activeTasks = tasks.filter((t) => t.active);
  const sortedActive = activeTasks.toSorted((a, b) => a.priority - b.priority);
  const topTwoLabels = sortedActive
    .slice(0, 2)
    .map((t) => ({ id: t.id, title: `#${t.id}` }));

  let sortedActiveIdsRuns = 0;
  const sortedActiveIds = sm.computedCell(() => {
    sortedActiveIdsRuns++;
    return sortedActive.watchSortedIds();
  });

  let topFirstIdRuns = 0;
  const topFirstId = sm.computedCell(() => {
    topFirstIdRuns++;
    return topTwoLabels.watchIdByIndex(0);
  });

  const actionSnapshots: string[] = [];
  const syncDomListAction = sm.actionCell(() => {
    const ids = sortedActive.watchSortedIds();
    const leader = topTwoLabels.watchIdByIndex(0);
    actionSnapshots.push(`${ids.join(',')}|leader=${leader}`);
  });
  syncDomListAction(); // init: 't3,t1,t4|leader=t3'

  value(
    'Начальное состояние производных массивов и actionCell',
    () => ({
      sortedActiveIds: sortedActiveIds.get(),
      topFirstId: topFirstId.get(),
      actionSnapshots: [...actionSnapshots],
    }),
    (v) =>
      v.mustBeEquals('отсортированные активные [t3, t1, t4], лидер t3', {
        sortedActiveIds: ['t3', 't1', 't4'],
        topFirstId: 't3',
        actionSnapshots: ['t3,t1,t4|leader=t3'],
      })
  );

  event(
    'derivedArraysOrderFlow',
    'Активация t2 с приоритетом 1 (меняет порядок и лидера), затем изменение приоритета у неактивного t2',
    async ({ happend }) => {
      // 1. Делаем t2 активным (priority=1) -> попадает в начало sortedActive и становится лидером в slice(0, 2)
      tasks.set([
        { id: 't1', active: true, priority: 3 },
        { id: 't2', active: true, priority: 1 },
        { id: 't3', active: true, priority: 2 },
        { id: 't4', active: true, priority: 4 },
      ]);
      await flushMicrotasks();
      await flushMicrotasks();
      await flushMicrotasks();
      await flushMicrotasks();

      const afterActivateT2 = {
        sortedActiveIds: sortedActiveIds.get(),
        sortedActiveIdsRuns,
        topFirstId: topFirstId.get(),
        topFirstIdRuns,
        actionSnapshots: [...actionSnapshots],
      };

      // 2. Выключаем t2 обратно и меняем priority у t4 с 4 на 1 -> порядок активных становится [t4, t3, t1]
      tasks.set([
        { id: 't1', active: true, priority: 3 },
        { id: 't2', active: false, priority: 1 },
        { id: 't3', active: true, priority: 2 },
        { id: 't4', active: true, priority: 1 },
      ]);
      await flushMicrotasks();
      await flushMicrotasks();
      await flushMicrotasks();
      await flushMicrotasks();

      const afterReorderActive = {
        sortedActiveIds: sortedActiveIds.get(),
        topFirstId: topFirstId.get(),
        lastActionSnapshot: actionSnapshots[actionSnapshots.length - 1],
      };

      happend(true, {
        afterActivateT2,
        afterReorderActive,
      });
    },
    { timeout: 500 }
  );

  when('derivedArraysOrderFlow', ({ eventData, value: v }) => {
    v(
      'Активация t2 перестроила .filter -> .toSorted -> .slice -> .map и уведомила actionCell',
      () => eventData.afterActivateT2,
      (t) =>
        t.mustBeEquals('порядок [t2, t3, t1, t4], лидер t2', {
          sortedActiveIds: ['t2', 't3', 't1', 't4'],
          sortedActiveIdsRuns: 2,
          topFirstId: 't2',
          topFirstIdRuns: 2,
          actionSnapshots: ['t3,t1,t4|leader=t3', 't2,t3,t1,t4|leader=t2'],
        })
    );
    v(
      'Деактивация t2 и поднятие приоритета t4 перестроили порядок на [t4, t3, t1] и сменили лидера на t4',
      () => eventData.afterReorderActive,
      (t) =>
        t.mustBeEquals('порядок [t4, t3, t1], лидер t4', {
          sortedActiveIds: ['t4', 't3', 't1'],
          topFirstId: 't4',
          lastActionSnapshot: 't4,t3,t1|leader=t4',
        })
    );
  });
});
// ============================================================================
// 22. Полная очистка массива в [] и повторное наполнение с нуля:
//     watchSortedIds, getSortedIds, watchIdByIndex и order-методы
// ============================================================================
test('22. Полная очистка массива в [] и повторное наполнение: watchSortedIds, watchIdByIndex и order-методы', ({
  value,
  event,
  when,
}) => {
  const { sm } = createTestStore();

  const items = sm.reactiveCell([
    { id: 'k1', val: 1 },
    { id: 'k2', val: 2 },
  ]);

  let sortedIdsRuns = 0;
  const sortedIdsWatcher = sm.computedCell(() => {
    sortedIdsRuns++;
    return items.watchSortedIds();
  });

  let id0Runs = 0;
  const id0Watcher = sm.computedCell(() => {
    id0Runs++;
    return items.watchIdByIndex(0);
  });

  let orderK1Runs = 0;
  const orderK1Watcher = sm.computedCell(() => {
    orderK1Runs++;
    return items.watchOrderById('k1');
  });

  let relOrderK1Runs = 0;
  const relOrderK1Watcher = sm.computedCell(() => {
    relOrderK1Runs++;
    return items.watchOrderByIdRelativeNeighbors('k1');
  });

  value(
    'Начальное состояние до очистки',
    () => ({
      sortedIds: sortedIdsWatcher.get(),
      syncSortedIds: items.getSortedIds(),
      id0: id0Watcher.get(),
      orderK1: orderK1Watcher.get(),
      relOrderK1: relOrderK1Watcher.get(),
    }),
    (v) =>
      v.mustBeEquals('["k1", "k2"], id0="k1", orderK1=0', {
        sortedIds: ['k1', 'k2'],
        syncSortedIds: ['k1', 'k2'],
        id0: 'k1',
        orderK1: 0,
        relOrderK1: 0,
      })
  );

  event(
    'clearAndRefillFlow',
    'Очистка массива в [], проверка no-op повторного set([]), затем наполнение новыми элементами и возврат k1',
    async ({ happend }) => {
      // 1. Полностью очищаем массив в []
      items.set([]);
      await flushMicrotasks();
      await flushMicrotasks();

      const afterClear = {
        sortedIds: sortedIdsWatcher.get(),
        syncSortedIds: items.getSortedIds(),
        sortedIdsRuns,
        id0: id0Watcher.get(),
        id0Runs,
        orderK1: orderK1Watcher.get(),
        relOrderK1: relOrderK1Watcher.get(),
      };

      // 2. Повторно передаём новый пустой массив [] -> счётчики не должны расти вхолостую
      items.set([]);
      await flushMicrotasks();
      await flushMicrotasks();

      const afterSecondEmptySet = {
        sortedIdsRuns,
        id0Runs,
      };

      // 3. Наполняем массив заново: сначала новым элементом k3, затем возвращаем k1
      items.set([
        { id: 'k3', val: 3 },
        { id: 'k1', val: 10 },
      ]);
      await flushMicrotasks();
      await flushMicrotasks();

      const afterRefill = {
        sortedIds: sortedIdsWatcher.get(),
        syncSortedIds: items.getSortedIds(),
        id0: id0Watcher.get(),
        orderK1: orderK1Watcher.get(),
        relOrderK1: relOrderK1Watcher.get(),
      };

      happend(true, {
        afterClear,
        afterSecondEmptySet,
        afterRefill,
      });
    },
    { timeout: 500 }
  );

  when('clearAndRefillFlow', ({ eventData, value: v }) => {
    v(
      'После очистки в [] watchSortedIds=[], watchIdByIndex(0)=null, orderK1=null',
      () => eventData.afterClear,
      (t) =>
        t.mustBeEquals('все коллекции пусты, индексы null', {
          sortedIds: [],
          syncSortedIds: [],
          sortedIdsRuns: 2,
          id0: null,
          id0Runs: 2,
          orderK1: null,
          relOrderK1: null,
        })
    );
    v(
      'Повторный set([]) для уже пустого массива не вызвал лишних пересчётов',
      () => eventData.afterSecondEmptySet,
      (t) =>
        t.mustBeEquals('счётчики остались равны 2', {
          sortedIdsRuns: 2,
          id0Runs: 2,
        })
    );
    v(
      'После повторного наполнения массива все наблюдатели ожили с актуальными значениями',
      () => eventData.afterRefill,
      (t) =>
        t.mustBeEquals('["k3", "k1"], id0="k3", orderK1=1', {
          sortedIds: ['k3', 'k1'],
          syncSortedIds: ['k3', 'k1'],
          id0: 'k3',
          orderK1: 1,
          relOrderK1: 1,
        })
    );
  });
});
// ============================================================================
// 23. Стресс-тест списка (1 000 элементов): точечная мутация строки и Swap
//     с проверкой отсутствия лишних пересчётов watchSortedIds и соседних ячеек
// ============================================================================
test('23. Стресс-тест 1 000 элементов: точечное обновление строки и Swap двух позиций', ({
  event,
  when,
}) => {
  const { sm } = createTestStore();
  const COUNT = 1000;

  const initialRows = Array.from({ length: COUNT }, (_, i) => ({
    id: `row_${i}`,
    label: `Item ${i}`,
    score: i,
  }));

  const rows = sm.reactiveCell(initialRows);

  let sortedIdsRuns = 0;
  const sortedIds = sm.computedCell(() => {
    sortedIdsRuns++;
    return rows.watchSortedIds();
  });

  // Создаём 1000 точечных ячеек по ID (имитация 1000 смонтированных строк listRender)
  let itemComputes = 0;
  const itemViews = initialRows.map((row) => {
    const cell = rows.getItemCellById(row.id);
    return sm.computedCell(() => {
      itemComputes++;
      return cell.get()?.label;
    });
  });

  // Подписываемся watchIdByIndex на две позиции, которые будем менять местами (1 и 998)
  let slot1Runs = 0;
  const slot1Id = sm.computedCell(() => {
    slot1Runs++;
    return rows.watchIdByIndex(1);
  });

  let slot500Runs = 0;
  const slot500Id = sm.computedCell(() => {
    slot500Runs++;
    return rows.watchIdByIndex(500);
  });

  // Прогрев
  sortedIds.get();
  itemViews.forEach((v) => v.get());
  slot1Id.get();
  slot500Id.get();

  sortedIdsRuns = 0;
  itemComputes = 0;
  slot1Runs = 0;
  slot500Runs = 0;

  event(
    'stressList1000Flow',
    'Обновление 1 элемента из 1000, затем Swap элементов 1 и 998 на 1000 смонтированных ячейках',
    async ({ happend, eventTesting }) => {
      // 1. Точечное обновление текста только у row_500 (состав и порядок не меняются)
      rows.set((current) => {
        const next = [...current];
        next[500] = { ...next[500], label: 'Item 500 UPDATED' };
        return next;
      });
      await flushMicrotasks();
      await flushMicrotasks();

      const afterSingleRowUpdate = {
        sortedIdsRuns,
        itemComputes,
        slot1Runs,
        slot500Runs,
        updatedLabel: itemViews[500].get(),
      };

      // 2. Swap строк на позициях 1 и 998 (имитация JS Framework Benchmark Swap Rows)
      rows.set((current) => {
        const next = [...current];
        const tmp = next[1];
        next[1] = next[998];
        next[998] = tmp;
        return next;
      });
      await flushMicrotasks();
      await flushMicrotasks();

      eventTesting.mustBeFasterThan(150);

      happend(true, {
        afterSingleRowUpdate,
        afterSwap: {
          sortedIdsRuns,
          itemComputes,
          slot1Runs,
          slot500Runs,
          newSlot1Id: slot1Id.get(),
          orderOfRow1: rows.getOrderById('row_1'),
          orderOfRow998: rows.getOrderById('row_998'),
        },
      });
    },
    { timeout: 1000 }
  );

  when('stressList1000Flow', ({ eventData, value: v }) => {
    v(
      'Обновление 1 строки из 1000 пересчитало ровно 1 ячейку и не разбудило watchSortedIds',
      () => eventData.afterSingleRowUpdate,
      (t) =>
        t.mustBeEquals('sortedIdsRuns=0, itemComputes=1', {
          sortedIdsRuns: 0,
          itemComputes: 1,
          slot1Runs: 0,
          slot500Runs: 0,
          updatedLabel: 'Item 500 UPDATED',
        })
    );
    v(
      'Swap строк 1 и 998 обновил watchSortedIds и slot1, но не пересчитал ни одну из 1000 ячеек данных',
      () => eventData.afterSwap,
      (t) =>
        t.mustBeEquals(
          'itemComputes остался 1, sortedIdsRuns=1, slot1="row_998"',
          {
            sortedIdsRuns: 1,
            itemComputes: 1,
            slot1Runs: 1,
            slot500Runs: 0,
            newSlot1Id: 'row_998',
            orderOfRow1: 998,
            orderOfRow998: 1,
          }
        )
    );
  });
});
// ============================================================================
// 24. Стресс-тест 1 000 элементов: мутирующий .sort(), массовое удаление 100 строк
//     и полная очистка (имитация JS Framework Benchmark Clear Rows)
// ============================================================================
test('24. Стресс-тест 1 000 элементов: .sort() на месте, удаление 100 строк и полная очистка', ({
  event,
  when,
}) => {
  const { sm } = createTestStore();
  const COUNT = 1000;

  const initialRows = Array.from({ length: COUNT }, (_, i) => ({
    id: `r_${i}`,
    value: i,
  }));

  const rows = sm.reactiveCell(initialRows);

  let sortedIdsRuns = 0;
  const sortedIds = sm.computedCell(() => {
    sortedIdsRuns++;
    return rows.watchSortedIds();
  });

  let deletedWatcherRuns = 0;
  const deletedWatcher = sm.computedCell(() => {
    deletedWatcherRuns++;
    return rows.watchDeleted();
  });

  let itemComputes = 0;
  const itemViews = initialRows.map((row) => {
    const cell = rows.getItemCellById(row.id);
    return sm.computedCell(() => {
      itemComputes++;
      return cell.get()?.value;
    });
  });

  // Прогрев
  sortedIds.get();
  deletedWatcher.get();
  itemViews.forEach((v) => v.get());

  sortedIdsRuns = 0;
  deletedWatcherRuns = 0;
  itemComputes = 0;

  event(
    'stressSortAndClear1000',
    'Разворот 1000 строк через .sort(), удаление 100 строк и полная очистка в []',
    async ({ happend, eventTesting }) => {
      // 1. Мутирующая сортировка в обратном порядке (1000 -> 0)
      rows.sort((a, b) => b.value - a.value);
      await flushMicrotasks();
      await flushMicrotasks();

      const currentAfterSort = sortedIds.get();
      const afterReverseSort = {
        sortedIdsRuns,
        deletedWatcherRuns,
        itemComputes,
        firstId: currentAfterSort[0],
        lastId: currentAfterSort[COUNT - 1],
        firstSyncId: rows.getIdByIndex(0),
        orderOfR0: rows.getOrderById('r_0'),
      };

      // 2. Удаляем каждую 10-ю строку (ровно 100 элементов)
      rows.set((current) => current.filter((_, idx) => idx % 10 !== 0));
      await flushMicrotasks();
      await flushMicrotasks();

      const afterDelete100 = {
        remainingCount: sortedIds.get().length,
        deletedCount: deletedWatcher.get().length,
        deletedWatcherRuns,
        // Пересчитаться должны ТОЛЬКО 100 удалённых ячеек (получив undefined), остальные 900 молчат!
        itemComputes,
      };

      // 3. Полная очистка оставшихся 900 строк в []
      rows.set([]);
      await flushMicrotasks();
      await flushMicrotasks();

      eventTesting.mustBeFasterThan(200);

      happend(true, {
        afterReverseSort,
        afterDelete100,
        afterClear: {
          remainingCount: sortedIds.get().length,
          deletedCount: deletedWatcher.get().length,
          totalItemComputes: itemComputes,
          sampleDeletedVal: itemViews[5].get(),
        },
      });
    },
    { timeout: 1000 }
  );

  when('stressSortAndClear1000', ({ eventData, value: v }) => {
    v(
      'Мутирующий .sort() развернул 1000 элементов без пересчёта ячеек и без ложного watchDeleted',
      () => eventData.afterReverseSort,
      (t) =>
        t.mustBeEquals(
          'sortedIdsRuns=1, itemComputes=0, r_999 первый, r_0 на 999 месте',
          {
            sortedIdsRuns: 1,
            deletedWatcherRuns: 0,
            itemComputes: 0,
            firstId: 'r_999',
            lastId: 'r_0',
            firstSyncId: 'r_999',
            orderOfR0: 999,
          }
        )
    );
    v(
      'Удаление 100 строк обновило watchDeleted(100) и пересчитало ровно 100 удалённых ячеек из 1000',
      () => eventData.afterDelete100,
      (t) =>
        t.mustBeEquals('remaining=900, deleted=100, itemComputes=100', {
          remainingCount: 900,
          deletedCount: 100,
          deletedWatcherRuns: 1,
          itemComputes: 100,
        })
    );
    v(
      'Полная очистка в [] обнулила список и довела счётчик пересчётов ячеек ровно до 1000',
      () => eventData.afterClear,
      (t) =>
        t.mustBeEquals('remaining=0, deleted=900, totalItemComputes=1000', {
          remainingCount: 0,
          deletedCount: 900,
          totalItemComputes: 1000,
          sampleDeletedVal: undefined,
        })
    );
  });
});
