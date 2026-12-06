# Карта реализации: смена водителя, пробег, топливо, маршрут, путевой лист

Отчёт агента в режиме только чтение, 2026-12-06. Ссылки `путь:строка` — на момент разбора, от корня репозитория Putevo (d:\Татьяна).

Режим: только чтение, ничего не запускалось, `.env*` не открывались. Все ссылки — `путь:строка`. В конце разделов G и F факты отделены от догадок.

## Резюме

- **Пробег уже собирается**: водитель вводит одометр на старте и в конце смены в боте, значения лежат в `shifts.odometer_start/odometer_end` (целые км). Больше ничего с ними не делается: ни админка, ни отчёты их не показывают, разность и расход не считаются.
- **Топлива и заправок нет** ни на одном уровне: `vehicles.fuel_norm` и `settings.fuel` — пустые заготовки, «Топливо» в настройках живёт только в localStorage браузера.
- **Маршрута как сущности нет**: таблицы `routes`/`route_stops` и API `/api/routes` существуют с Этапа 1, но фронт их не вызывает; реальный «маршрут» — это порядок заявок `orders.seq` внутри водителя. Полигон (`settings.landfill`) — только сид, без UI и использования.
- **Готовые кирпичи для путевого листа**: печатная ведомость `Reconcile.jsx` + CSS печати (`admin.css:2184-2233`), реквизиты организации в `settings.org`, адрес и координаты базы в `settings.base`, машина смены в `shifts.vehicle_id`.
- **Главные риски**: админка может одним кликом «снять» водителя с фактической смены или удалить строку смены вместе с пробегом; `orders.vehicle_id` расходится с машиной смены; в ботах нет валидации пробега; «сегодня» в ботах зависит от TZ контейнера, который не задан.

---

## A. Модель данных по теме

| Таблица | Колонки с типами | Миграция |
|---|---|---|
| `shifts` | `id` serial PK; `driver_id` int FK→drivers NOT NULL; `date` date NOT NULL; `shift_type` enum(day\|night) NOT NULL; `status` enum(planned\|present\|sick\|vacation\|absent) NOT NULL default `planned`; `vehicle_id` int FK→vehicles NULL; `note` text; UNIQUE(`driver_id`,`date`,`shift_type`) | `server/src/migrations/004_ops.js:2-11` |
| `shifts` (добавлено) | `odometer_start` int NULL; `odometer_end` int NULL | `server/src/migrations/028_shift_odometer.js:5-6` |
| `vehicles` | `id` serial; `gov_number` text UNIQUE NOT NULL; `capacity_slots` int NOT NULL default 3; `fuel_norm` decimal(6,2) NULL; `status` enum(active\|broken\|repair) default `active`; `mileage` int default 0; `model` text; `created_at` ts | `server/src/migrations/002_parties.js:25-34` |
| `vehicles` (добавлено) | `empty_capacity` int NOT NULL default 2; `kind` text (slug, бывший enum container\|grapple, CHECK снят) | `023_vehicle_empty_capacity.js:7`; `048_grapple_vehicle_and_service.js:7`; снятие CHECK `050_vehicle_types_and_sizes.js:30` |
| `vehicle_types` | `id`; `slug` text UNIQUE NOT NULL; `name` text NOT NULL; `carries_containers` bool NOT NULL default false; `is_default` bool NOT NULL default false; `sort` int NOT NULL default 0; `archived` bool NOT NULL default false. Сид: container, grapple, gazelle, samosval | `050_vehicle_types_and_sizes.js:12-27` |
| `vehicle_container_types` | `id`; `vehicle_id` FK CASCADE; `container_type_id` FK CASCADE; `is_default` bool default false; UNIQUE(`vehicle_id`,`container_type_id`) | `050_vehicle_types_and_sizes.js:34-41` |
| `drivers` | `id`; `name` text NOT NULL; `phone` text; `is_active` bool NOT NULL default true; `default_vehicle_id` int FK→vehicles NULL; `created_at` | `002_parties.js:35-42` |
| `drivers` (добавлено) | `messenger` text; `pin_hash` text, `pin_attempts` int NOT NULL default 0, `pin_locked_until` ts; `first_name` text, `last_name` text | `013_trusted_persons.js:5-7`; `027_driver_pin.js:5-9`; `032_person_names_and_city.js:6` |
| `routes` | `id`; `driver_id` FK NOT NULL; `vehicle_id` FK NULL; `date` date NOT NULL; `shift_type` enum NOT NULL; UNIQUE(`driver_id`,`date`,`shift_type`) | `004_ops.js:12-19` |
| `route_stops` | `id`; `route_id` FK CASCADE NOT NULL; `seq` int NOT NULL; `stop_type` enum(object\|landfill\|base) NOT NULL; `order_id` FK NULL; `object_id` FK NULL | `004_ops.js:20-27` |
| `orders` (по теме) | `id`; `number`; `client_id`; `object_id`; `payment_method`; `desired_date`; `desired_time`; `status`; `assigned_driver_id` FK NULL; `vehicle_id` FK NULL; `shift_date` date NULL; `shift_type` enum NULL; `note`; `created_at`; `done_at`; `closed_at` | `003_orders.js:2-18` |
| `orders` (добавлено) | `accepted_at`, `fail_reason`; `amount` decimal(10,2); `trusted_person_id`; `distance_km` decimal(8,2), `trips` int, `load_score` decimal(8,3); `seq` int; `public_token`; статус `awaiting_confirmation` + `split_from_order_id`; `service_type` (slug), `grapple_runs` int | `006_stage2_lifecycle.js:8-11`; `012_order_amount.js:5`; `014_sections.js:20`; `021_geo_distribution.js:9-11`; `022_order_seq.js:5`; `034_order_public_token.js:5`; `036_awaiting_confirmation.js:20-33`; `048:10-11` |
| `order_items` | `id`; `order_id` FK CASCADE; `action` enum(place\|replace\|haul); `container_type_id` FK (nullable с 025); `quantity` int default 1; `waste_class` enum('4','5') NULL | `003_orders.js:19-26`; `025_order_item_container_type_nullable.js:7` |
| `order_items` (добавлено) | `section_id` FK SET NULL + index; `container_numbers` text; `trusted_person_id` FK SET NULL | `026_order_item_section.js:5-6`; `042_order_item_container_numbers.js:9`; `052_order_item_trusted_person.js:6` |
| `order_subtasks` | `id`; `order_id` FK CASCADE; `section_id` FK SET NULL; `sub_no` int; `status` enum(pending\|done\|failed) default `pending`; `reason_code` text; `comment` text; `completed_at` ts; `completed_by_driver_id` FK SET NULL; `created_at`; UNIQUE(`order_id`,`section_id`) | `029_order_subtasks.js:5-16` |
| `order_subtasks` (добавлено) | `proof_status` enum(unreviewed\|accepted\|rejected) default `unreviewed`; `reviewed_by` FK users; `reviewed_at`; `review_comment`; `reject_count` int default 0 | `033_proof_review.js:4-9` |
| `container_movements` | `id`; `order_id` FK; `container_id` FK; `direction` enum(delelivered\|picked_up); `object_id` FK; `created_at` | `003_orders.js:34-41` |
| `attachments` | `id`; `order_id` FK CASCADE NOT NULL; `kind` enum(photo\|audio\|text) → CHECK расширен до +`video`; `file_url` text; `transcript` text; `author_driver_id` FK NULL; `created_at` | `003_orders.js:42-49`; `030_attachments_media.js:5-6` |
| `attachments` (добавлено) | `subtask_id` FK SET NULL; `tg_file_id` text (кэш TG; в MAX сюда пишется token вложения) | `030_attachments_media.js:8-9`; `server/src/bot/maxDriverBot.js:283` |
| `channels` (привязка бота) | `id`; `owner_kind` enum(client\|driver); `owner_id`; `type` enum(telegram\|max\|phone); `external_id`; + `verify_code`, `verify_expires_at`, `verified_at`, UNIQUE(`type`,`external_id`) | `005_stage2_scaffold.js:2-7`; `006_stage2_lifecycle.js:19-25` |
| `bot_sessions` (FS бота) | `chat_id` bigint; `driver_id` FK SET NULL; `state` text; `context` jsonb NOT NULL default `{}`; `updated_at`; + `channel` text NOT NULL default `telegram`, PK → (`channel`,`chat_id`) | `031_bot_sessions.js:4-9`; `045_max_channels.js:25-30` |
| `settings` | `key` text PK; `value` jsonb NOT NULL | `004_ops.js:37-40` |
| `companies` (+`trial_started_at`, `access_until`, `is_trial`), `app_sessions`, `company_payments` | биллинг тенантов и журнал посещений **сотрудников админки**, к сменам водителей отношения не имеет | `049_company_billing.js:17-19, 22-34, 36-50` |

**Ключи `settings` и их использование (факты из grep по `server/src` и `src`):**

| Ключ | Формат | Кто читает | Кто пишет | Статус |
|---|---|---|---|---|
| `base` | `{address, lat, lng}` | `services/distribution.js:40,122`; `services/orderMetrics.js:27`; `services/geocoding.js:50` | API `routes/settings.js:44-58` (геокодит адрес при сохранении); UI `src/pages/Settings.jsx:285-298` | работает |
| `landfill` | `{address, lat, lng}` | никто | только сид `server/src/seeds/defaults.sql:4` | заглушка (runbook `docs/DISASTER-RECOVERY.md:428` говорит «редактируется в админке» — в коде этого нет) |
| `fuel` | `{\"tolerance\":0.1}` | никто | только сид `seeds/defaults.sql:5` | заглушка |
| `distribution` | `{km_weight, locality_weight, cluster_km, region, geocoder}` | `distribution.js:41`; `orderMetrics.js:28`; `lib/geocode.js:86,120` | сид `021_geo_distribution.js:14-16`; API `routes/settings.js:61-77`; UI `Settings.jsx:147-157` (пишет только `km_weight`, `region`, `geocoder`) | работает; `locality_weight`/`cluster_km` в UI полей не имеют |
| `org` | реквизиты оператора: `company_name`, `legal_name`, `inn`, `kpp`, `ogrn`, `legal_address`, `phone`, `email`, `manager_name`, `manager_phone`, `bank_*`, `support_chat_id` | `services/clientMessaging.js:362`, `services/supportNotify.js:11` | API `routes/settings.js:99-137`; UI `Settings.jsx:197-280` | работает — готовая шапка для печатной формы |
| `dispatcher_settings` (localStorage, не БД) | `{day_start, day_end, fuel_price, fuel_default_norm}` | только `Settings.jsx` | `Settings.jsx:64-81` | топливо и часы смены живут в браузере, никем не читаются (`Settings.jsx:360`) |

---

## B. Сценарии водительского бота

Ниже — Telegram (`server/src/bot/index.js`); для MAX (`server/src/bot/maxDriverBot.js`) всё дословно то же, отличия вынесены в B9.

### B1. `/start` и привязка (`index.js:348-368`, `551-563`)

1. **С кодом** (`/start <code>` или deep-link): `bindByCode(code, chatId)` → `channels.verifyCode` (`services/channels.js:23-40`): находит строку канала с `verify_code` и неистёкшим `verify_expires_at`, привязывает `external_id=chat_id`, ставит `verified_at`, гасит код. Если этот chat уже был привязан — старую строку удаляет. Ответ: `{Имя}, приветствую! Вы привязаны к боту.` → меню. Ошибка: `Ссылка недействительна или истекла. Попросите менеджера сгенерировать новую.`
2. **Без кода**: `resolveDriverByChat(chatId)` (`services/driverAuth.js:25-31`) по `channels` с `verified_at`. Не найден → `Вы ещё не привязаны. Откройте личную ссылку, которую дал менеджер.` Найден → в сессию пишется `driverId`, `authed=true`; меню, + приветствие `startGreeting` (`greetings.js:52-65`), если не на смене.
3. **Неавторизованный текст**: ищет 6 цифр `/(\d{6})/` → привязка; ошибка: `Код недействителен или истёк. Попросите менеджера новую ссылку.`; без кода: `Войдите: /start — или пришлите ссылку/код привязки от менеджера.`
4. Ссылку генерирует менеджер: `POST /drivers/:id/bot-link?channel=telegram|max` (`routes/index.js:89-95`) → `issueLink` (`driverAuth.js:7-17`) → `channels.issueCode` (6 цифр, TTL сутки — `channels.js:3-20`). UI: `src/pages/Drivers.jsx:140-158`, переключатель Telegram/MAX.
5. Кнопки «Выйти» нет; обработчик `logout` — заглушка `Этот раздел пока в разработке.` (`index.js:382-385`). PIN (`drivers.pin_hash`) — только колонки, логики `setPin/verifyPin` в коде нет.

Сессия (FSM): `{driverId, authed, step, data, nav}` в `bot_sessions` (`index.js:341-345`), переживает рестарт; ключ — `chat_id`. `step` принимает `null | 'odo_start' | 'odo_end' | 'proof' | 'fail_reason'`; в БД пишется `driver_id` и `state=step` (`services/botSession.js:10-17`). Любая навигация по кнопкам меню/задач сбрасывает `step` (`index.js:213`).

### B2. Выход на смену (`index.js:386-403`, `500-507`; `services/driverShift.js:9-19`)

1. Кнопка `🚐 Вышел на смену` (callback `shift`) → список **всех** машин со `status='active'` по алфавиту госномера. Пусто: `Нет доступных машин. Обратитесь к менеджеру.`
2. Сообщение `🚐 Выберите машину для смены:` и кнопки `{⭐ }{модель · госномер}` (`veh:{id}`); `⭐` — машина по умолчанию водителя.
3. Выбор → «Машина: {label}. Теперь введите пробег на старте смены (км):», `step='odo_start'`, `data={vehicleId}`.
4. Ответ водителя: `parseInt(text, 10)`; если не число (в т.ч. пришло фото) → `Введите число (км):`
5. `goOnShift(driverId, {date: today(), vehicleId, odometerStart: km})`: upsert строки `shifts` со `status='present'`, `vehicle_id`, `odometer_start`, `odometer_end=null`, `shift_type='day'` (заглушка `driverShift.js:5`); затем `vehicles.mileage = odometerStart` (`driverShift.js:16`).
6. Меню со случайным `shiftGreeting` (15 шаблонов, `greetings.js:4-27`).

Что вводит водитель: **только машина и целое число км**. Проверок нет: не отрицательность, не «не меньше предыдущего пробега машины», не «машина не занята другим водителем», не соответствие типа машины (контейнеровоз/грейфер). Подтверждения ввода нет.

Условие «на смене» (`index.js:32-35`): строка `shifts` за `today()` с `status='present'` и `odometer_end IS NULL`. `today()` — локальное время процесса (`index.js:24-26`).

### B3. Меню (`index.js:143-151`, `186-198`)

Текст: `[приветствие\n\n]` + `✅ Вы на смене.` + (`\n🚐 {модель · госномер}` если есть) либо `⬜ Вы не на смене.` Пробег в меню **не показывается**.

Кнопки: `📋 Задачи на сегодня (дд.мм)` → `tasks`; `🗓 Задачи на завтра (дд.мм)` → `tomorrow`; `📅 Задачи на дату…` → `datepick`; `🏁 Завершить смену` → `fin` (на смене) или `🚐 Вышел на смену` → `shift` (вне смены).

К каждому исходящему сообщению без кнопок навигации автоматически добавляется ряд `⬅️ Главное меню` (`index.js:309-339`); сообщения с `menu/logout/back/tasks` не трогаются.

Просмотр задач (`index.js:216-251`):
- `tasks`: заявки водителя на сегодня в статусе `in_progress`, по `seq`. Пусто: `Заявок в работе пока нет. Менеджер ещё не отправил их в работу.` Вне смены: `⬜ Вы не на смене — сейчас только просмотр. Выйдите на смену в меню, чтобы отмечать работу.`
- `tomorrow`: статусы `assigned, review, in_progress`, без кнопок; шапка `🗓 Задачи на завтра (дд.мм) — предпросмотр:`.
- `datepick`: сетка 14 дней по 3 в ряд, кнопки `Пн 15.07 (8)` → `day:YYYY-MM-DD` (число = заявки на дату, `index.js:154-182`).
- `day:`: `🗓 Задачи на дд.мм:`; с кнопками — только `in_progress` на сегодняшнюю дату и на смене.

### B4. Карточка заявки и выполнение (`index.js:38-141`, `279-307`, `418-469`)

Карточка (`orderText`): `<b>Заявка №N</b>`; `🕓 Ещё не в работе` (если статус вне `in_progress/done/closed`); объект; `Участок: …`; `📍 <a href="яндекс.карты">адрес</a>`; `🕐 К ЧЧ:ММ` или `⚡ Как можно быстрее`; доверенное лицо уровня объекта; затем `Задание водителю по участкам 📍:` / `Задание водителю:` с блоками `📍 {Участок}: → Установить N · №номера` (стрелки: `→ Установить`, `⇄ Заменить`, `← Забрать`) и контактом под участком; `С базы взять: 📦📦…` (до 6 эмодзи, дальше `×N`); `💵 Оплата НАЛИЧНЫМИ: S ₽`; `🔁 N рейса`; `↩️ Переснять «Участок»: комментарий` для возвращённых. Для навального вывоза: `🚛 Грейфер — вывоз навалом` + `🔁 N ходок`.

Кнопки (`index.js:131-141`): на каждую подзадачу — pending: `✅ Уч. {имя}` (`sd:{subId}:{orderId}`) и `⚠️` (`sf:{subId}:{orderId}`); done: `✅ Уч. X` (noop); failed: `⚠️ Уч. X — не смог` (noop); без участка метка `Объект`. Внизу `🏁 Завершить заявку` (`oc:{orderId}`). Вне смены карточка уходит без кнопок (`index.js:200-209`).

**Счётчиков контейнеров водитель не вводит**: только отметка участка + пруфы. `container_movements` из бота не пишутся вообще (только вручную менеджером через `OrderModal` → `complete()`, `services/orders.js:335-350`).

«Выполнено» (`sd:` → `startProof`, `index.js:279-290`):
- `step='proof'`, `data={subtaskId, orderId, mode:'done', count:0, photoCount:0, photoRequired}`; `photoRequired = objects.requires_photo !== false` (`index.js:272-276`).
- Приглашение: `📷 По этому объекту обязателен фотоотчёт: приложите минимум одно ФОТО (можно дополнить видео/голосом/текстом). Материалы попадут в отчёт заказчику — снимайте аккуратно. Затем «Готово».` или `Приложите подтверждение работы: фото / видео / голосовое или текст. Эти материалы попадут в отчёт заказчику — снимайте аккуратно и комментируйте по делу. Можно несколько, затем «Готово».` Кнопка `✅ Готово` (`pdone`).
- Каждое сообщение → строка `attachments` (`kind` photo/video/audio/text; `tg_file_id`; `author_driver_id`; `subtask_id`), файл в фоне качается в своё хранилище `putFromTelegram` (`services/mediaStore.js:19-32`). Ответ: `Принято (N).[ 📷 Нужно ещё фото — заказчик требует фотоотчёт.] Пришлите ещё фото/текст или нажмите «Готово».`
- `pdone` (`index.js:423-444`): нет пруфов → `Нужен хотя бы один пруф: фото / видео / голос или текст.`; нет фото при обязательном → `📷 По этому объекту обязателен фотоотчёт — приложите хотя бы одно фото, затем «Готово».`; `markSubtask(done)` (`services/subtasks.js:49-73`: проверка владельца, статус заявки `assigned|in_progress`, наличие фото при `requires_photo !== false`, иначе 422); успех: `✅ Участок отмечен выполненным (пруфов: N).` → карточка.

«Не смог» (`sf:` → `index.js:446-469`): `Причина:` и кнопки `🚧 Перекопано/нет проезда`, `🛻 Не подъехать (грязь)`, `🗑 Контейнер переполнен`, `🔒 Нет доступа`, `✋ Клиент отменил`, `✍️ Другое`. Выбор (кроме «Другое») → `markSubtask(failed, reason_code, comment=подпись)` → `Отмечено: не выполнено (подпись).` → опциональный пруф: `По желанию приложите подтверждение, почему не вышло: фото / видео / голосовое или текст. Это тоже увидит заказчик — формулируйте корректно. Можно несколько, затем «Готово».` «Другое» → `Опишите, что произошло — одним сообщением (фото можно добавить следующим шагом):` → `Отмечено: не выполнено. Причина записана.` → пруф. Завершение: `Подтверждение сохранено (N).` или `Ок.`

### B5. Завершение заявки (`index.js:471-491`; `services/subtasks.js:82-122`)

- Есть `pending`-подзадачи → `Сначала отметьте по каждому участку «✅ выполнено» или «⚠️ не смог». Осталось: «A», «B».`
- `commitOrderByDriver`: чужой водитель → 403 (`Заявка уже не за вами.`); уже подтверждена → `Заявка уже отправлена менеджеру.`; есть выполненные → заявка `awaiting_confirmation` + outbox-событие `order_attempt_committed` → `✅ Работа по заявке отправлена менеджеру на подтверждение. Спасибо!` (или `…Выполненные участки отправлены менеджеру на подтверждение. Невыполненные передали на ручную обработку. Спасибо!`); ни одного выполненного → заявка обратно `new`, водитель/дата/машина сняты.

### B6. Завершение смены (`index.js:404`, `508-516`; `services/driverShift.js:22-28`)

1. `🏁 Завершить смену` → `step='odo_end'` → `Введите пробег в конце смены (км):`
2. `parseInt`; `Введите число (км):`
3. `finishShift(driverId, {date: today(), odometerEnd: km})` — UPDATE `shifts` по (`driver_id`,`date`,`shift_type`) без проверки `status`/`odometer_end IS NULL`; нет строки → 409 → `Вы не на смене.` Успех → меню со случайным `shiftFarewell` (10 шаблонов, `greetings.js:30-48`).

Сохраняется **только `odometer_end`**. `status` остаётся `present`; `vehicles.mileage` не обновляется; `end ≥ start` не проверяется; незакрытые заявки не блокируют завершение. После завершения заявки водителя становятся read-only (он «не на смене»).

### B7. Что можно вне смены

Меню, просмотр задач на сегодня/завтра/датy (карточки без кнопок), выход на смену. Любые `pdone|sd|sf|sr|oc` вне смены → `Вы не на смене — сейчас только просмотр. Выйдите на смену в меню, чтобы отмечать работу.` (`index.js:412-416`). «На смене по графику» (все активные по умолчанию) и «вышел в боте» — разные вещи: назначенные заявки водитель, не выходивший через бота, видит только на просмотр.

### B8. Приветствия (`greetings.js`)

`shiftGreeting(name)` — 15 шаблонов при выходе; `shiftFarewell(name)` — 10 при завершении; `startGreeting(name)` — 6 при `/start` вне смены. Имя — `drivers.first_name`, отсутствие → `коллега`. Все уходит одним сообщением со строкой статуса (`index.js:186-198`).

### B9. Telegram vs MAX

**Одинаковое (дословные копии):** все тексты, кнопки, callback-данные, шаги FSM, проверки, `orderText`, `orderKeyboard`, `menuKeyboard`, `sendMenu`, `renderScreen`, `startProof`, обработка `odo_start`/`odo_end`; общие сервисы `driverAuth/driverShift/driverScope/subtasks`.

**Различия (факты):**

| Аспект | Telegram `bot/index.js` | MAX `bot/maxDriverBot.js` |
|---|---|---|
| Фреймворк | grammY (`:1`) | своя обёртка `lib/maxgram.js` (`:1`), транспорт `lib/maxApi.js` |
| Сессии | `pgStorage` = канал `telegram` (`:343`; `sessionStore.js:12`) | `pgStorageFor('max')` (`:325`) |
| Привязка | `bindByCode(code, chatId)` (`:353`), `resolveDriverByChat(chatId)` (`:363`) | те же с третьим аргументом `CHANNEL='max'` (`:14, 335, 344`) |
| Медиа в хранилище | `putFromTelegram` (`:10`) | `putFromMax` (`:9`) |
| Нав-кнопки | transformer `bot.api.config.use` на `sendMessage` (`:325-339`) | `bot.beforeSend` + `kbRows/withNav` (`:292-321`) |
| Разметка | `parse_mode: 'HTML'` | то же в коде, конвертируется в `format:'html'` (`maxgram.js:118`) |
| `ingestProof` | одно вложение ИЛИ текст на сообщение; boolean (`:292-307`) | текст **и** массив вложений; `{count, photoCount}` (`:273-290`) |
| Поддерживаемые типы | photo (последний размер), video, voice, text; `video_note`, `document`, `caption` — мимо (`:294-298`) | image→photo, video, audio, остальное → `kind='file'` (`:273-287`) |
| «Другое» + сразу фото | счётчики пруфа инкрементируются (`:530-533`) | вложение сохраняется, счётчики **нет** (`:499`) |
| `/start` | команда с payload | `bot_started` payload или typed `/start` (`maxgram.js:67-69, 171-178`) |

---

## C. Пробег, топливо, заправки

### Пробег по спидометру

- **Где вводится**: в начале смены (после выбора машины) и в конце — только в ботах (`index.js:402, 404`).
- **Где хранится**: `shifts.odometer_start`, `shifts.odometer_end` (integer, км; `028_shift_odometer.js:5-6`); побочно `vehicles.mileage` = стартовому значению последней смены (`driverShift.js:15-17`).
- **Где показывается**: нигде. `GET /shifts?from&to` отдаёт строки целиком (`services/shifts.js:12-14`), фронт кладёт их в `shiftsStore.shifts` (`src/store/shiftsStore.js:10-20`), но `Schedule.jsx` читает только `date/driver_id/shift_type/status` (`:54-61`). Бот после ввода пробег не повторяет.
- **Что считается**: ничего. Нет разности, нет «км за смену», нет списания mileage при завершении. Комментарий миграции: «Для будущего расчёта топлива (…сейчас только сбор данных)» (`028_shift_odometer.js:1-2`).
- **API не даёт править пробег**: `upsertShiftInput` — `.strict()` без полей одометра (`server/src/validators/shift.js:3-10`).

### «Условный километраж» (не спидометр)

`orders.distance_km` — гаверсинус объект→база по прямой (`lib/distribute.js:14-22`), пишется при назначении вместе с `trips` и `load_score` (`services/orderMetrics.js:21-43`; вызов `services/orders.js:206, 266`). Показывается: карта (`ShiftMap.jsx:115-118, 179`), плашка `DriverLoad` (`src/components/admin/DriverLoad.jsx:5-17`; сумма по заявкам водителя — `src/lib/orderUi.js:133-147`), отчёт нагрузки (`Reports.jsx:89, 97`), таблица предложенной раскладки (`Distribution.jsx:262-275`). Для путевого листа непригоден: это оценка до базы, не маршрут и не факт.

### Топливо и заправки

- `vehicles.fuel_norm decimal(6,2)` (`002_parties.js:29`) — редактируется в админке как «Норма л/100км» (`Vehicles.jsx:95, 106, 177-179`), валидатор `z.number().optional()` (`validators/vehicle.js:9`). В расчётах не участвует нигде.
- `settings.fuel {\"tolerance\":0.1}` — сид, не читается. `landfill` — сид, не читается.
- `Settings.jsx:342-352` — «Цена топлива, ₽/л» и «Норма по умолчанию, л/100км», только `localStorage` (`:64-81`), никем не потребляются (`:360`).
- Заправок нет ни в БД, ни в API, ни в UI, ни в ботах.

## D. Админка

| Экран / файл | Что умеет по теме |
|---|---|
| **График** `src/pages/Schedule.jsx` (`/schedule`) | Сетка 21 день × активные водители, по умолчанию все «на смене». Клик по фамилии циклит Смена → Выходной → Болеет → Смена (`:13, 74-78`); «Смена» = удаление строки. DnD водителя на день/в пул (`:87-106`). Архив по 21 дню, только просмотр (`:127-129, 182-188`). `shift_type` всегда `'day'` (`:29`). **Не показывает** машину, пробег, факт выхода через бота. «Отпуск» есть в легенде (`:18`), кликом не ставится. |
| `src/store/shiftsStore.js` | `fetchRange` → `GET /shifts`; `upsertShift` → `PUT /shifts` (только `driver_id,date,shift_type,status`); `removeShift` → `DELETE /shifts`; `fetchAvailable` → `GET /shifts/available` (`:10-44`). |
| `src/store/scheduleStore.js` | Мёртвый mock 3/3, нигде не импортируется. |
| **Сводка** `src/pages/Dashboard.jsx` | Плитка «На смене (день)» = число доступных по графику, а не фактически вышедших (`:61`). |
| **Распределение** `src/pages/Distribution.jsx` | Колонки доступных водителей с `DriverLoad` (условный км + балл) и тегом накопленной нагрузки за 7 дней (`:27-33, 113-126`); «⚖ Распределить» → `/distribution/suggest`, таблица Водитель/Заявок/Заезды/Км/Балл (`:260-275`); «Применить» (`:191-203`). Ручное назначение передаёт `vehicle_id` водителя (`:145`). |
| **На проверке** `src/pages/Review.jsx` | Колонки по водителям; «↧ Авто-порядок» — эвристика `autoRouteOrder` (`src/lib/orderUi.js:56-75`) → `orders.seq`; «Отправить в Работу →» (`:114-132`). Это единственный «маршрут» в системе. |
| **В работе** `src/pages/InWork.jsx` | Заявки `in_progress`, перенос между водителями и очередность DnD (`:127-159`), возврат, отмена. |
| **Карта смены** `src/pages/ShiftMap.jsx` (`/map`) | Яндекс.Карты (`src/lib/yandexMaps.js:4-16`); метки заявок, цвет по водителю из `DRIVER_COLORS` (`yandexMaps.js:19-23`; `ShiftMap.jsx:62-67`); метка «База» из `settings.base` (`:107-111`); порог «дальние ≥ N км» и подпись `~X км` из `distance_km` (`:115-122`); легенда с фильтром по водителю (`:199-217`); переназначение заявки с карты (`:52-60`); предупреждения «без координат»/«База не задана» (`:218-227`). **Не рисует** линии маршрута, полигон, фактический пробег. |
| **Водители** `src/pages/Drivers.jsx` | CRUD, «Машина по умолч.», мессенджер, «В отпуск/Вернуть» (`is_active`), «Доступ в бот»: Telegram\|MAX, «Сгенерировать ссылку», «Копировать» (`:140-158`). |
| **Машины** `src/pages/Vehicles.jsx` | Таблица: Госномер, Марка, Тип, Размеры м³, Пустых/рейс, **Норма л/100км**, Статус (`:95-107`); модалка с теми же полями (`:132-186`). `mileage` не показывается и не редактируется (в `payload` нет — `:54-64`). |
| **Отчёты** `src/pages/Reports.jsx` | Вкладка «Статистика и нагрузка»: «Нагрузка по водителям за период» из `/distribution/load` — Водитель/Заявок/Заезды/Км (усл.)/Балл тяжести + «Итого» (`:74-115`). «Экспорт и аналитика» — заглушка `Выгрузка реестров (Excel/PDF) появится на следующем этапе.` (`:117-122`). Вкладка «Сверка с водителем» (`:60`). |
| **Сверка с водителем** `src/pages/Reconcile.jsx` | Печатные ведомости по дням: Водитель, **`Машина: №{default_vehicle_id}`** (выводит id, не госномер — `:110`), «Заявок», таблица № / Заказ / Заказчик / Объект / Улица / Рейсы / Оплата, «Итого рейсов за день», «Итого получено наличными за день», подписи `Водитель: ____ / ФИО`, `Менеджер: ____ /` (`:100-168`). Печать `window.print()` (`:79`). |
| Печать CSS `src/admin.css` | `@page { size: A4 portrait; margin: 14mm }`; `@media print` прячет `.a-sidebar, .a-topbar, .no-print`, `.recon-sheet { page-break-after: always }`, `print-color-adjust: exact` (`:2216-2233`); стили «бумажного» листа `:2185-2214`. Готовый шаблон для путевого листа. |
| **Настройки** `src/pages/Settings.jsx` | «База (точка отсчёта километража)» (`:285-298`); «Распределение нагрузки» — пресеты веса км (`:56-62, 300-340`); «Топливо» — localStorage (`:342-352`); реквизиты «Наша компания» (`:197-280`); блок «Смены» (часы) скрыт (`:282-283`). |
| `src/components/admin/OrderModal.jsx` | Показывает водителя и дату (`:246-251`), машину — нет (`veh_gov` выбирается в `assembleOrder`, `services/orders.js:38`, но не рендерится). Назначение: селект водителя с «· на смене», машина не выбирается — `onShift?.vehicle_id ?? default_vehicle_id` (`:89-99`). |
| `src/components/admin/ReassignModal.jsx` | То же для переноса участка: `vehicle_id` из available/default (`:38`). |

API `/api/routes` (маршруты дня) и таблицы `routes`/`route_stops` фронт **не использует** (нет обращений в `src/`).

---

## E. Серверные функции по теме

| Функция | Что делает | `путь:строка` → где используется |
|---|---|---|
| `goOnShift(driverId, {date, vehicleId=null, odometerStart=null, shiftType='day'})` | upsert `shifts` present + машина + `odometer_start`, `odometer_end=null`; `vehicles.mileage=odometerStart` | `server/src/services/driverShift.js:9-19` → оба бота |
| `finishShift(driverId, {date, odometerEnd, shiftType='day'})` | UPDATE `odometer_end` по (`driver_id,date,shift_type`); нет строки → 409 | `driverShift.js:22-28` → оба бота |
| `upsertShift(data)` | insert … onConflict(`driver_id,date,shift_type`).merge | `services/shifts.js:3-10` → `goOnShift`, `PUT /shifts` |
| `range(from, to)` | список смен за период | `shifts.js:12-14` → `GET /shifts` |
| `removeShift({driver_id,date,shift_type})` | DELETE строки | `shifts.js:16-18` → `DELETE /shifts` |
| `availableDrivers(date, shiftType)` | активные минус `absent/sick/vacation`; машина = `COALESCE(shifts.vehicle_id, drivers.default_vehicle_id)` + её `capacity_slots`, `empty_capacity`, `kind`, размеры | `shifts.js:25-51` → `GET /shifts/available`, `suggestDistribution` |
| `assertAvailable(driver_id, date, shift_type)` | водитель активен и не отсутствует, иначе 409 | `services/orders.js:191-197` |
| `assign(id, {driver_id, shift_date, shift_type, vehicle_id=null})` | машина = аргумент или `shifts.vehicle_id ?? default`; метрики; статус `assigned` | `orders.js:199-218` |
| `metricsForOrder(orderId, {vehicleId, conn})` → `{distance_km, trips, load_score}` | км до базы (гаверсинус), заезды по `empty_capacity` машины или `grapple_runs`, балл | `services/orderMetrics.js:21-43` → `assign`, `moveToDriver` |
| `emptyCapForVehicle(vehicleId, conn)`, `tripsForOrder(orderId, emptyCap, conn)` | вместимость пустых; заезды по позициям | `orderMetrics.js:6-16` |
| `haversineKm(a, b)` | прямое расстояние, км; `null` без координат | `lib/distribute.js:14-22` → `orderMetrics`, `distribution`, `geocoding` |
| `tripsFor`, `tripsFromCounts(empties, fulls, emptyCap)`, `tripsForItems(items, emptyCap)` | рейсы = `max(ceil(E/cap), F, 1)` | `lib/distribute.js:25-54` |
| `suggest({orders, drivers, kmWeight, locality, priorScores, localityWeight, clusterKm, maxPolish})` | жадный старт + полировка; совместимость по типу и размерам машины | `lib/distribute.js:88-255` |
| `suggestDistribution(date, shiftType)` | входные данные + `availableDrivers` + `driverLoadHistory` → `suggest` | `services/distribution.js:39-118` → `POST /distribution/suggest` |
| `applyDistribution(date, shiftType, assignments)` | `assign` по списку | `distribution.js:223-237` |
| `mapData(date, shiftType)` | заявки дня с координатами + база | `distribution.js:121-150` → `GET /distribution/map` |
| `loadReport(from, to)` | сумма `trips/distance_km/load_score` по водителям | `distribution.js:153-166` → `GET /distribution/load` |
| `driverLoadHistory(date, days=7)` | накопленный балл на «смену» (число дней с назначениями) | `distribution.js:180-220` → `GET /distribution/load-history` |
| `listVehicles(conn)`, `getVehicle(id, conn)`, `createVehicle(payload)`, `updateVehicleSvc(id, payload)`, `removeVehicle(id)` | CRUD машин с типом и размерами | `services/vehicles.js:13-63` → `routes/vehicles.js` |
| `geocode(input)`, `regionPrefix()` | адрес → координаты (yandex/nominatim) | `lib/geocode.js:95-116, 119-122` |
| `geocodeObject(id, {force})`, `setManualCoords(id, lat, lng)`, `backfillObjects()` | координаты объекта; отсечка >200 км от базы | `services/geocoding.js:34-82` |
| `issueLink(driverId, channel)`, `bindByCode(code, chatId, channel)`, `resolveDriverByChat(chatId, channel)`, `unbind(chatId, channel)` | привязка водителя | `services/driverAuth.js:7-35` |
| `ordersForDriver(driverId, {date, statuses})`, `assertOwnership(orderId, driverId)`, `orderCardForDriver(orderId, driverId)` | изоляция водителя | `services/driverScope.js:9-48` |
| `readSession/writeSession/deleteSession(channel, chatId[, value])` | FSM в `bot_sessions` | `services/botSession.js:5-21` |
| `markSubtask(subtaskId, {status, reason_code, comment, driverId})`, `commitOrderByDriver(orderId, driverId)` | исход участка, коммит заявки | `services/subtasks.js:49-73, 82-122` |
| `putFromTelegram(fileId, {token, fetchImpl, dir})`, `putFromMax(att, …)`, `put(buffer, ext, dir)` | медиа в своё хранилище (`MEDIA_DIR`, `/media/…`) | `services/mediaStore.js:19-32, 53-69, 10-15` |
| `getDriverBotToken/Username`, `getMaxDriverBotToken/Username` | токены/username с приоритетом Настроек над `.env` | `services/botConfig.js:7-10, 39-52, 57-60, 69-81` |
| Роуты | `GET /shifts/available`, `GET/PUT/DELETE /shifts` — `routes/shifts.js:7-27`; `POST/GET /routes`, `PUT /routes/:id/stops` — `routes/dailyRoutes.js:7-43`; `/vehicle-types` — `routes/vehicleTypes.js:21-53`; `/settings/base`, `/settings/distribution` — `routes/settings.js:44-77`; `/distribution/*` — `routes/distribution.js:22-63`; `POST /drivers/:id/bot-link` — `routes/index.js:89-95` | |

Как учитываются смена и машина при распределении: машина водителя = `shifts.vehicle_id` на дату распределения, иначе `default_vehicle_id` (`shifts.js:40`). Распределение обычно идёт на завтра (`Distribution.jsx:76`), когда строки смены ещё нет → почти всегда берётся машина по умолчанию; `orders.vehicle_id` фиксируется при назначении и **не пересчитывается**, когда водитель выходит на смену с другой машиной.

Точка входа: `server/src/bot.js:8-18` (Telegram), `server/src/maxBot.js:8-17` (MAX): `waitForToken` (опрос Настроек раз в 60 с — `bot/waitToken.js:3-14`), long-polling, username пишется в Настройки при старте.

---

## F. Чего не хватает до полноценного путевого листа

**Данные**
1. Время выезда и возврата — в `shifts` нет ни `started_at`, `finished_at`; `goOnShift`/`finishShift` не пишут timestamp (косвенно есть только `bot_sessions.updated_at`).
2. Пробег: нет вычисляемого «км за смену»; нет валидации (целое, ≥ 0, конец ≥ старт, старт ≥ предыдущего mileage); нет времени на ввод (0 допускается, отрицательное проходит).
3. Остатки топлива на выезде/возврате — ни колонок, ни ввода.
4. Заправки (литры, сумма, чек, АЗС, время) — ни таблицы, ни ввода.
5. Расход: `vehicles.fuel_norm` есть, но нет расчёта «факт по норме = км × норма / 100», нет цены топлива в БД (только localStorage), нет доп. норм (простой, груз), нет поля «выдано топлива».
6. Полигон: `settings.landfill` — сид без UI и без использования; число заездов на полигон нигде не фиксируется.
7. Маршрут как последовательность: `routes`/`route_stops` пусты (фронт не пишет); `orders.seq` — только порядок, без времени прибытия на точку.
8. Фактические контейнеры за рейс: водитель их не вводит, `container_movements` пишутся только менеджером вручную.
9. Смена одна на (водитель, день): повторный выход в тот же день перезаписывает `odometer_start` и сбрасывает `odometer_end` (`driverShift.js:10-14`; тест `driver-shift.test.js:45-53`) — история двух выездов за день не сохраняется.
10. Машина в заявке (`orders.vehicle_id`) может не совпадать с машиной смены.

**Админка и API**
11. Нет экрана «Смены за период» с пробегом; `Schedule.jsx` не distinguishing факт выхода; нет правки пробега менеджером (`validators/shift.js:3-10` strict).
12. Нет ни одного отчёта по пробегу/топливу; экспорт (Excel/PDF) — заглушка (`Reports.jsx:117-122`).
13. Нет печатной формы путевого листа; нет подписей (водитель, механик, диспетчер) с датой/временем; нет номера путевого листа.
14. Нет данных для шапки: гаражный номер машины (есть только `gov_number`, `model`), ФИО водителя есть (`drivers.first_name/last_name`), реквизиты организации есть (`settings.org`), база есть (`settings.base`).

**Боты**
15. Нет шагов «остаток топлива на выезде/возврате», «заправка», «время выезда/возврата» (автоматически) — тексты и FSM легко расширить по образцу `odo_start/odo_end`.
16. Нет подтверждения введённых значений и показа итога («км за смену: N»).

## G. Замечания о качестве и рисках

**Непоследовательность Telegram / MAX (факты)**
- `maxDriverBot.js:281` пишет `kind='file'` для неизвестных вложений, а CHECK допускает только `photo/audio/text/video` (`030_attachments_media.js:6`) → вставка документа из MAX нарушит constraint. Догадка (высокая уверенность): ошибка уйдёт в `bot.catch` (`maxgram.js:192-194`), водитель не получит ответа.
- В шаге «Другое» + сразу фото MAX не инкрементирует счётчики пруфа (`maxDriverBot.js:499`), TG — инкрементирует (`index.js:530-533`).
- TG теряет `caption` к фото, не принимает `video_note`/`document` (`index.js:294-298`).
- `tg_file_id` в MAX используется под token вложения (`maxDriverBot.js:283`) — семантика колонки размазана.
- Мёртвый код в обоих: обработчики `back`/`goBack` (`index.js:262-267, 405`; `maxDriverBot.js:245-250, 385`) — кнопка «Шаг назад» удалена коммитом `dae7e45`; комментарий «Шаг назад / Главное меню» (`maxDriverBot.js:292`) устарел.
- `channel='phone'` в enum `channels.type` (`005:6`) нигде не используется.

**Риски данных (факты + вывод)**
- **Админка снимает водителя с фактической смены.** Клик по фамилии в «Графике» ставит `status='absent'` через `upsertShift` (`Schedule.jsx:65-68, 74-78`); `isOnShift` бота требует `present` (`index.js:33`) → водитель мгновенно «не на смене», заявки read-only; `availableDrivers` исключает его. Возврат в «Смена» = `DELETE /shifts` → **строка с пробегом удалена**. То же при переносе водителя на другой день (`Schedule.jsx:96-104`: `remove` + `place`).
- **`finishShift` без статуса-гарда** (`driverShift.js:23-25`): перезапишет `odometer_end` даже в строке `absent`; TG и MAX могут перезаписать друг друга.
- **Повторное нажатие старой кнопки машины** (`veh:` не под guard «на смене», `index.js:398-403`) перезапишет `vehicle_id` и `odometer_start` действующей смены.
- **Смена через полночь**: `today()` в `isOnShift/goOnShift/finishShift` — локальное время процесса. `TZ=Europe/Moscow` задан **только сервису n8n** (`docker-compose.prod.yml:105-119`), для `api/bot/maxbot` — нет (`:11-84`), `server/Dockerfile` — `node:22-alpine` без TZ; runbook подтверждает «TZ заданы только у n8n» (`docs/DISASTER-RECOVERY.md:384-385`). Догадка: процесс в UTC → «сегодня» меняется в 03:00 МСК; ночная смена, начатая до этого, получит «Вы не на смене» при завершении.
- **Пробег без валидации**: `parseInt('-5')`, `parseInt('0')`, `parseInt('12abc')` проходят (`index.js:501-503`); конец меньше старта не отсекается; `vehicles.mileage` можно «скрутить» вводом.
- **`vehicles.mileage` отстаёт на смену**: пишется только старт, конец не списывается (`driverShift.js:15-17`); фронт его не видит.
- **`orders.vehicle_id` ≠ машина смены** (`orders.js:201-204`): заявки назначаются до выхода водителя, метрики `trips/load_score` считаются по `default_vehicle_id`.

**Заглушки и несоответствия (факты)**
- `drivers.pin_hash/pin_attempts/pin_locked_until` (`027`) — без логики; `setPin/verifyPin` отсутствуют.
- `shift_type` day/night — заглушка: бот пишет `'day'` (`driverShift.js:5`), админ тоже (`Schedule.jsx:29` и др.).
- `shifts.status='planned'` — есть в enum/валидаторе, никто не пишет; `availableDrivers` считает такого водителя доступным (`shifts.js:23-33`).
- `settings.fuel`, `settings.landfill` — не используются; runbook (`DISASTER-RECOVERY.md:428`) утверждает, что полигон «редактируется в админке» — в коде UI нет.
- «Топливо» и часы смены — localStorage, «пока локально в браузере» (`Settings.jsx:360`); блок «Смены» скрыт (`:282-283`).
- `Reconcile.jsx:110` печатает `Машина: №{default_vehicle_id}` — внутренний id вместо госномера, и это машина по умолчанию, а не машина смены.
- Плитка «На смене» на Сводке (`Dashboard.jsx:61`) и «доступные» в распределении — план, а не факт.
- `scheduleStore.js` — мёртвый mock; `routes`/`route_stops` — API без потребителя; коммит `77707e8` удалил «План дня» (`DayModal.jsx`).
- Тест `shifts.test.js:28-37` называется «available возвращает только present», но проверяет лишь исключение `sick`; комментарий `shifts.js:20-22` («статус-отсутствие — выходной/болеет/отпуск») точнее.
- `bot_sessions` для водителя не чистится по `updated_at` (в спеке была «чистка», `2026-06-08-driver-bot-design.md:81`).
- `bot_sessions.state` дублирует `context.step`, `driver_id` — `context.driverId` (для индексации, не критично).

**Покрытие тестами (факты)**
- `driver-shift.test.js`: 5 сценариев — создание present-строки + mileage (`:14-22`), поверх отсутствующей строки (`:24-31`), `finishShift` пишет конец (`:33-38`), без выхода → ошибка (`:40-43`), повторный выход сбрасывает конец (`:45-53`). Нет: валидация значений, конец < старт, смена через полночь.
- `driver-auth.test.js`: 4 — ссылка (`:16-22`), привязка + идемпотентность (`:24-39`), непривязанный → null (`:41-43`), unbind (`:45-50`).
- `driver-scope.test.js`: 2 — только свои заявки, чужая → 403.
- `shifts.test.js`: 2 — upsert идемпотентен, available исключает `sick`.
- `distribution-load.test.js`: 2 — нормировка балла на смену, водитель без заявок.
- `max.test.js:115-123` — привязка по MAX изолирована от Telegram, ссылка `max.ru`.
- `ops-extra.test.js:21-38` — маршруты дня (единственный потребитель `/api/routes`).
- Хендлеры ботов (шаги `odo_*`, `proof`, тексты) тестами не покрыты — подтверждено и планом MAX (`2026-06-14-max-bots-full-parity.md:240`, R5).

---

## H. Конспект решений из docs

- **`2026-05-31-dispatcher-core-design.md`**: исходная модель — `shifts` хранит план и факт одним статусом (`:138-143`); `vehicles.fuel_norm` и `mileage` — «норма расхода, пробег» (`:134-135`); `routes` — «Этап 1: последовательность объездов; Этап 2: авто-вставка заездов на свалку по ёмкости + расстояния» (`:166-169`); `settings` — «адрес+гео базы и свалки; параметры (погрешность топлива и т.п.)» (`:172-173`); Этап 2 — «Гео-расчёт маршрута и топлива (база → объект → свалка → … → база) × норма × погрешность» (`:280`). Не реализовано.
- **`2026-06-07-fair-distribution-design.md`**: точка отсчёта километража — база; «Свалка (`landfill`) вне дизайна» (`:15`); метрики пишутся в заказ при назначении для «сравнения фактической нагрузки» (`:24-25`).
- **`2026-06-08-driver-bot-design.md`**: выход на смену = «подтверждение машины → пробег на старте → present» (`:21`); завершение = конечный пробег, «Расчёт топлива — будущее (только сбор данных)» (`:25, 152`); `odometer_start/end INT NULL` поверх present-by-default, `shift_type` — заглушка (`:78`); FSM `awaiting_start_odometer → on_shift → awaiting_end_odometer` (`:49-57`). В спеке остался PIN и «Выйти» (`:20, 56, 65`) — в коде не реализованы/удалены.
- **`plans/2026-06-08-driver-bot.md`**: Task 4 фиксирует `goOnShift`/`finishShift` и обновление `vehicles.mileage` (`:86-89`); Task 9 — «подтверждение машины (`default_vehicle_id`, сменить) → запрос пробега» (`:120`).
- **`2026-06-08-order-mechanics-and-ui.md`**: модель round-trip «база→объект→база на каждый заезд», межрайонный TSP не делается (`:69`); авто-порядок маршрута (`:65-68`).
- **`plans/2026-06-14-max-bots-full-parity.md`**: MAX — зеркало, бизнес-логика общая (`:10-11`); deep-link `https://max.ru/<bot>?start=<payload>` (`:43`); media: фото `type:"image"` (`:63`).

---

**Не проверял:** `services/clientMessaging.js` (`confirmOrder` — ставится ли `orders.done_at` при подтверждении), `bot/clientBot.js`, `bot/maxClientBot.js`, `middleware/authUser.js`, страницу `ProofReview.jsx`, `docs/deploy-timeweb.md`; ничего не запускал, состояние прод-БД неизвестно.

**Главный риск для проектировщика:** закладывая путевой лист на `shifts`, учтите, что админка сегодня может удалить или «выключить» строку смены одним кликом, а `orders.vehicle_id` не равен машине смены — сначала нужны гард `DELETE /shifts` и источник «машина смены = `shifts.vehicle_id`».
