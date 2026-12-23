# STREET FC: OVERDRIVE — PROGRESS

## M1 — Каркас, чистая физика 120 Гц, автотесты ✅
- Создана структура repo, git init, SPEC.md.
- `src/core/constants.js` — геометрия поля 36×22, ворота 5×2, 5 пресетов покрытий (трение/отскок/Магнус/ветер/борта), параметры игрока, Овердрайв, ульты, статистика.
- `src/core/math.js` — векторы, smoothDamp (скаляр + вектор), segment/cylinder colliders, reflect, makeRng (mulberry32).
- `src/core/physics.js` — 120 Гц ядро мяча: гравитация −19.6, квадратичное сопротивление, полный 3D Магнус `a = k·(ω×v)`, жёсткое сцепление при отскоке (импульс на контактной точке, топспин разгоняет, бэкспин тормозит), борта 0.78 (0.88 Неон), штанги/перекладина как 3D-цилиндры, сетка с гашением 0.25, predictPlaneX.
- `src/core/dribble.js` — импульсный дриблинг (pocket 0.65/1.25 м, микро-касания к шагу, прогноз 0.18 с), First-Touch (damp 0.22 ↔ 0.62 спринт), sharp-cut доводка, knock-on ~3 м, пас с опережением, удар (charge 0–750 мс, зелёная зона 40–75%, finesse spinY), мягкий ассист 28% к открытому углу, predictArc, финт/панна 1.0–2.1 м.
- `src/core/playerPhysics.js` — инерция, спринт/стамина, резкий разворот >105° на >65% скорости, стойка/жокей (+25%), стоячий отбор 1.3 м, подкат 3.1 м, фол при контакте сзади >110°, resolveBodies.
- `src/core/inputBuffer.js` — буфер 220 мс, hold-время, заряд удара, fake-shot (PASS во время заряда / финт стика >120° за <180 мс).
- `src/core/overdrive.js` — шкала, 4 ульты (finesse/cannon/phantom/wall), таймеры.
- `src/core/matchPlay.js` — контакты мяча, интенты (pass/through/shoot/tackle/slide/finta/knockon), взвешенный выбор цели паса (0.55/0.25/0.20), laneOpenness, wall-pass.
- `src/core/matchEngine.js` — фазы kickoff/play/goal/foul/ended, таймер, голы, фолы → штрафной/пенальти, бонус рикошета x1.5, blitz до 2 голов.
- `tests/sim.test.mjs` — 26 тестов, все зелёные (`node tests/sim.test.mjs`).

Команда проверки: `node tests/sim.test.mjs` → 26 passed, 0 failed.

## M2 — Умный ИИ (полевые + вратарь + 5 боссов) ✅
- `src/ai/aiKeeper.js` — дуга позиции по биссектрисе (1.3–3.0 м от линии), прогноз точки перехвата с учётом спина (predictPlaneX), честная задержка реакции 0.10–0.21 с (от ОТБ и дистанции), гистерезис сопровождения мяча, захват (<порога) → пас свободному партнёру через 0.8 с, отбив в фланг/над перекладиной, выход 1-в-1.
- `src/ai/aiField.js` — выбор преследующего (ближайший к прогнозной точке мяча), поддержка на противоположном фланге, рывок с мячом к дальнему углу, удар по дистанции/углу, пас под давлением (в ноги / в разрез), финт на 1.0–2.1 м, knock-on, стоячий отбор (троттлинг 0.5 с), подкат только спереди/сбоку, жокей, линия обороны по тактике.
- `src/ai/bossProfiles.js` — 3 тактики (Прессинг/Баланс/Контратака), 5 боссов дивизионов с ростом skill/aggression/statBoost/реакции, `applyBossProfile` без мутации ростера, `difficultyProfile(level)`.
- Исправления ядра: `noTouchUntil` после паса/удара/выброса вратаря (мяч не «гасится» повторным касанием бьющего сразу после удара — раньше скорость удара падала 24→5 м/с), AI-интенты доходят до `handleActions`, clamp игроков в фазе kickoff.
- Тесты: `tests/sim.test.mjs` + `tests/ai.test.mjs` (подключается из sim) + `tests/harness.mjs` — 33 теста, включая 30-секундную headless-симуляцию 3v3 (нет NaN, никто не выходит за поле, не застревает в углах, вратарь реагирует и ловит, выход 1v1, боссы/тактики).

## M3 — 3D-Рендер, камера «ТВ ПРО», арены, VFX, звук, HUD ✅
- `src/render/sceneManager.js` — WebGLRenderer, пресеты Ультра/Стандарт/Эко (`setQuality`), свет (hemi/key/rim), туман (`setFog`), тряска камеры (`addShake`), `resize/update/render`, геттер `size`.
- `src/render/arenas.js` — `buildArena(scene, preset, baseLights)`: 5 процедурных арен по пресетам `ARENAS` (асфальт, бетон+ветер, мокрый порт, неон, газон), борта сегментами вокруг ворот, сетка с `kickNet(side, speed)` и `kickWall(side, speed)`.
- `src/render/playerMesh.js` — `createPlayerMesh(opts)` (скульптурные фигуры, скин/причёска/бутсы из `look`, аура икон, анимация бега/подката/стана, `setActive/setCandidate/setUlt`) + `createBallMesh()`.
- `src/render/cameraRig.js` — critically-damped ТВ-камера: взвешенный фокус (0.52 мяч / 0.28 активный / 0.20 направление атаки), `smoothDamp` 0.24/0.16 с, авто-вписывание 16–27 м, портретный `aspectComp`, 3 пресета (ТВ ПРО / ДИНАМИКА / ТАКТИКА), `setReplay`, `replayPose`, `worldToScreen`.
- `src/render/vfx.js` — пул частиц (soft/glow Points + InstancedMesh конфетти/обломков + кольца шоквейва), `spawn/setBallTrail/updateBall/shockwave/update/setQuality/clear/dispose`, 448 строк.
- `src/render/shotArc.js` — 3D-дуга удара (`previewArc` + `createShotArc`, `LineDashedMaterial`).
- `src/render/glbStudio.js` — подгрузка пользовательских .glb/.gltf + AnimationMixer.
- `src/audio/soundEngine.js` — полностью процедурный Web Audio (380 строк, 19 звуков, крауд-петля, мастер-громкость, node-safe).
- `src/ui/inputTouch.js` — плавающий стик (мультитач), свайп-подкрутка, контекстные кнопки, двойной тап РЫВОК = проброс, удержание ОТБОР = подкат, зарядка УДАР/ПАС, клавиатура, редактор HUD.
- `src/ui/hudController.js` — табло, таймер, шкала Овердрайва, баннеры, 2D-радар, стрелки за кадром, REPLAY-оверлей.
- `src/matchSession.js` (399) — связка матча: ростер из сейва + химия, ИИ, 120 Гц шаг, меши/камера/VFX/звук/HUD, запись повтора 3.8 с при 30 Гц и воспроизведение на 0.45x, события движка → эффекты.
- `src/main.js` (361) — загрузка профиля, рендер, арена, сенсорный ввод, роутер экранов, пауза, награды после матча (`matchReward`, XP состава), настройки.
- Проверка: `node --check` по всем `src/**/*.js` — чисто.

## M4 (часть) — Мета-слой ✅
- `src/meta/rosterData.js` — 24 игрока (6 Bronze / 6 Silver / 5 Gold / 4 Elite / 3 Icon), RARITIES, overallOf, getRosterByRarity/Role.
- `src/meta/chemistry.js` — OVR состава, синергии 2/3 одного стиля/района (+3/+7), командные перки (Тики-така / Уличный прессинг / Железная клетка).
- `src/meta/progression.js` — Lv.1–20 (25 с осколками ранга), XP, 10 осколков на ранг, дубликаты → осколки, квесты (QUESTS), 5 дивизионов, matchReward.
- `src/meta/gachaBoxes.js` — 4 бокса, таблицы шансов, Pity-счётчики (Silver+ на 5-м, Gold+ на 10-м, Elite на 10-м, Icon на 40-м), бокс позиции.
- `src/meta/ghostPvp.js` — Base64url-код `SFC-…` с версией и контрольной суммой, encode/decode без исключений на битых данных.
- `src/meta/saveManager.js` — IndexedDB → localStorage → память (в node), экспорт/импорт сейва.
- Тесты: `tests/meta.test.mjs` — 27 тестов (химия, прокачка, дубликаты, 1000 симуляций боксов, ghost roundtrip, сейв).

Команды проверки: `node tests/sim.test.mjs` → 33 passed; `node tests/meta.test.mjs` → 27 passed.


## M5 — Экраны меты, 3D-выбег, PWA ✅
- `src/ui/menuScreens.js` (450) — главное меню, Лига (5 дивизионов с боссами), Режимы (Блиц, 3 челленджа, Арена Призраков: свой код + импорт `SFC-…`), Настройки (графика/звук/вибро/левша/экспорт-импорт/сброс), Как играть.
- `src/ui/squadScreen.js` (444) — состав 3+2 (GK/DF/FW + запас), пикер, карточка с бонусами химии, прокачка за монеты (до Lv.20/25).
- `src/ui/shopScreen.js` (402) — 4 бокса с pity-барами, выбор позиции, открытие через 3D-выбег, итоговая карточка, кулдаун бесплатного кейса 4 ч (`gachaState.freeAt`).
- `src/render/walkoutScene.js` (434) — отдельная тёмная сцена с прожекторами цвета редкости, дымом, бегущим игроком, вспышкой и DOM-карточкой; `play/skip/update/setVisible/dispose`.
- `manifest.json`, `sw.js` — PWA: precache 34 файлов, offline-fallback, network-first для CDN, регистрация SW в `src/main.js` (после `load`).
- `tests/check_imports.mjs` — обход `src/` и `tests/`: `node --check`, резолв относительных импортов и экспортов, чистота `src/core|meta` от three/DOM, лимит 450 строк.
- Исправления по итогам браузерной проверки: `sceneManager.resize()` без аргументов, `buildArena` → `{lights}` в `buildMoodLights`, экспорт `app.hud/app.touch/app.startMatch`, регистрация SW, скрытие экранов во время выбега, умерены прожекторы выбега, HUD: скрытие имён команд на узких экранах, кнопка СМЕНА перенесена из-под радара, фон меню пропускает 3D-арену.

## M6 — Верификация и полировка ✅
- `node tests/sim.test.mjs` → 33 passed, 0 failed.
- `node tests/meta.test.mjs` → 27 passed, 0 failed.
- `node tests/check_imports.mjs` → 40 файлов, OK.
- `tests/browser.smoke.mjs` (puppeteer-core + headless Chrome 159, SwiftShader): boot без ошибок, все экраны, матч (ИИ двигает игроков и мяч, Овердрайв растёт), магазин (открытие бокса, 3D-выбег, запись в профиль), ошибок в консоли нет.
- Скриншоты: `/root/.hermes/cache/scratch/sfc-shots/`.
