## `0.0.1-beta.1` --> `0.6.0-beta.0`

- Поток экспериментов и правок

---

## `0.6.0-beta.0` --> `0.7.0-beta.0`

- Добавил `change_log.md`

- Добавил методы для получения реактивного order элементов массива, для подписок на порядок, также есть метод со стратегией ориентированной на анализ `id` соседей: `getComputedOrderByIdRelative`, `getComputedOrderById`

- добавил методы для подписки на добавление удаление элементов в массивах

- Добавил мутирующие методы массивов для reactive: `push`, `pop`, `shift`, `unshift`, `splice`

- Добавил метод `.slice` как новый реактивный слой

- Добавил `.toSorted` для computed как новый сортированный слой реактивности

---

## `0.7.0-beta.0` --> `???`

- Добавил `getIdByIndex` по аналогии с `getOrderById`;

- Заменил `getComputedOrderByIdRelative` и `getComputedOrderById` на `watchOrderByIdRelativeNeighbors` и `watchOrderById`

- Исправил баги отслеживания изменений при сортировке ил set() нового массива

- Добавил `watchSortedIds`, `watchIdByIndex`,

- Обновил тесты, обновил readme.md

---
