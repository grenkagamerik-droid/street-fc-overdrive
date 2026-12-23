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
