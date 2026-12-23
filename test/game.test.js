'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const G = require('../server/game');
const cards = require('../server/defaultCards');

// Детерминированный генератор: возвращает значения по очереди.
const seq = (...values) => {
  let i = 0;
  return () => values[i++ % values.length];
};
// Значение rng, при котором pick() выберет элемент с индексом idx из списка длины len.
const at = (idx, len) => (idx + 0.5) / len;

function setup(teamCount = 2) {
  const game = G.createGame('Тест');
  for (let i = 0; i < teamCount; i += 1) {
    const team = G.createTeam(game, `Команда ${i + 1}`);
    const a = G.addPlayer(game, `Игрок ${i}a`);
    const b = G.addPlayer(game, `Игрок ${i}b`);
    G.joinTeam(game, a.id, team.id);
    G.joinTeam(game, b.id, team.id);
  }
  G.startGame(game);
  return game;
}

function playTurn(game, face, result, { doubled = false } = {}) {
  const faceIdx = G.DIE_FACES.indexOf(face);
  G.roll(game, cards, seq(at(faceIdx, G.DIE_FACES.length), 0.1, 0.1));
  if (doubled) G.setDouble(game, true);
  G.startTimer(game);
  G.stopTimer(game);
  return G.resolve(game, result);
}

test('команды получают разные цвета и не больше 3 игроков', () => {
  const game = G.createGame('x');
  const t1 = G.createTeam(game, '');
  const t2 = G.createTeam(game, '');
  assert.notEqual(t1.color, t2.color);
  assert.equal(t1.name, 'Красные');
  const players = ['А', 'Б', 'В', 'Г'].map((n) => G.addPlayer(game, n));
  G.joinTeam(game, players[0].id, t1.id);
  G.joinTeam(game, players[1].id, t1.id);
  G.joinTeam(game, players[2].id, t1.id);
  assert.throws(() => G.joinTeam(game, players[3].id, t1.id), /3 игрока/);
  G.joinTeam(game, players[1].id, t2.id);
  assert.deepEqual(t1.players, [players[0].id, players[2].id]);
  assert.deepEqual(t2.players, [players[1].id]);
});

test('пустое имя не принимается', () => {
  const game = G.createGame('x');
  assert.throws(() => G.addPlayer(game, '   '), G.GameError);
});

test('успешное задание двигает фишку на количество баллов', () => {
  const game = setup();
  const res = playTurn(game, 'yesno', { success: true });
  assert.equal(res.delta, 3);
  assert.equal(game.teams[0].position, 4);
  assert.equal(game.currentTeamIdx, 1);
});

test('провал без удвоения — фишка стоит на месте', () => {
  const game = setup();
  playTurn(game, 'gestures', { success: false });
  assert.equal(game.teams[0].position, 1);
});

test('удвоение: успех — двойные баллы, провал — назад на двойные баллы', () => {
  const game = setup(1);
  playTurn(game, 'drawing', { success: true }, { doubled: true });
  assert.equal(game.teams[0].position, 5);
  assert.equal(game.teams[0].doubles, 2);
  playTurn(game, 'talk', { success: false }, { doubled: true });
  assert.equal(game.teams[0].position, 3);
  assert.equal(game.teams[0].doubles, 1);
});

test('назад не дальше старта', () => {
  const game = setup(1);
  playTurn(game, 'yesno', { success: false }, { doubled: true });
  assert.equal(game.teams[0].position, 1);
});

test('фишки удвоения заканчиваются', () => {
  const game = setup(1);
  game.teams[0].doubles = 0;
  G.roll(game, cards, seq(at(1, 6), 0.1));
  assert.throws(() => G.setDouble(game, true), /закончились/);
});

test('грань «?» выбирает одно из трёх заданий: словами, жестами, рисование', () => {
  const game = setup();
  G.roll(game, cards, seq(at(5, 6), at(1, 3), 0.2));
  assert.equal(game.turn.face, 'random');
  assert.equal(game.turn.category, 'gestures');
  assert.equal(game.turn.seconds, 60);
  assert.deepEqual(G.RANDOM_TASKS, ['talk', 'gestures', 'drawing']);
  G.adminCancelTurn(game);
  G.roll(game, cards, seq(at(5, 6), at(2, 3), 0.2));
  assert.equal(game.turn.category, 'drawing');
  assert.equal(game.turn.seconds, 60);
});

test('на «?» выпадает и рисование, но никогда не выпадают «Да / Нет» и «Песни»', () => {
  const game = setup(1);
  const seen = new Set();
  for (let i = 0; i < 30; i += 1) {
    G.roll(game, cards, seq(at(5, 6), i / 30, Math.random()));
    seen.add(game.turn.category);
    G.adminCancelTurn(game);
  }
  assert.deepEqual([...seen].sort(), ['drawing', 'gestures', 'talk']);
});

test('клетки 10 и 21 — карточка «Кино» без кубика и без удвоения', () => {
  const game = setup();
  game.teams[0].position = 10;
  G.roll(game, cards);
  assert.equal(game.turn.kind, 'movie');
  assert.equal(game.turn.card.length, 5);
  assert.equal(game.turn.seconds, 60);
  assert.throws(() => G.setDouble(game, true), /не действует/);
  G.startTimer(game);
  G.stopTimer(game);
  G.resolve(game, { guessed: 4 });
  assert.equal(game.teams[0].position, 14);
  assert.equal(game.teams[0].doubles, 3);
});

test('первая команда на клетке 30 побеждает', () => {
  const game = setup();
  game.teams[1].position = 28;
  playTurn(game, 'talk', { success: false });
  playTurn(game, 'yesno', { success: true });
  assert.equal(game.status, 'finished');
  assert.equal(game.winnerTeamId, game.teams[1].id);
  assert.equal(game.teams[1].position, 30);
  assert.throws(() => G.roll(game, cards), /окончена/);
});

test('объясняющий чередуется внутри команды', () => {
  const game = setup(1);
  const [a, b] = game.teams[0].players;
  G.roll(game, cards, seq(at(1, 6), 0.1));
  assert.equal(game.turn.explainerId, a);
  assert.equal(game.turn.guesserId, b);
  G.startTimer(game);
  G.stopTimer(game);
  G.resolve(game, { success: false });
  G.roll(game, cards, seq(at(1, 6), 0.1));
  assert.equal(game.turn.explainerId, b);
});

test('таймер истекает только по времени', () => {
  const game = setup();
  G.roll(game, cards, seq(at(1, 6), 0.1));
  G.startTimer(game, 1000);
  assert.equal(G.expireTimer(game, 1000 + 29_000), false);
  assert.equal(G.expireTimer(game, 1000 + 30_000), true);
  assert.equal(game.turn.phase, 'result');
});

test('карточки не повторяются, пока колода не закончится', () => {
  const game = setup(1);
  const deck = { ...cards, talk: ['a', 'b', 'c'] };
  const seen = new Set();
  for (let i = 0; i < 3; i += 1) {
    G.roll(game, deck, seq(at(1, 6), Math.random()));
    seen.add(game.turn.card);
    G.adminCancelTurn(game);
  }
  assert.equal(seen.size, 3);
});

test('администратор правит клетку и удвоения, отмена возвращает как было', () => {
  const game = setup();
  playTurn(game, 'yesno', { success: true });
  const team = game.teams[0];
  G.adminSetTeam(game, team.id, { position: 12, doubles: 1 });
  assert.deepEqual([team.position, team.doubles], [12, 1]);
  G.undo(game);
  assert.deepEqual([team.position, team.doubles], [4, 3]);
  G.undo(game);
  assert.equal(team.position, 1);
  assert.equal(game.currentTeamIdx, 0);
});

test('администратор может поставить команду на финиш — это победа', () => {
  const game = setup();
  G.adminSetTeam(game, game.teams[1].id, { position: 30 });
  assert.equal(game.status, 'finished');
  G.adminSetTeam(game, game.teams[1].id, { position: 25 });
  assert.equal(game.status, 'playing');
});

test('пропуск и передача хода', () => {
  const game = setup(3);
  G.adminSkipTurn(game);
  assert.equal(game.currentTeamIdx, 1);
  G.adminSetCurrentTeam(game, game.teams[0].id);
  assert.equal(game.currentTeamIdx, 0);
});

test('отмена броска возвращает потраченную фишку удвоения', () => {
  const game = setup();
  G.roll(game, cards, seq(at(0, 6), 0.1));
  G.setDouble(game, true);
  G.startTimer(game);
  assert.equal(game.teams[0].doubles, 2);
  G.adminCancelTurn(game);
  assert.equal(game.teams[0].doubles, 3);
  assert.equal(game.turn, null);
});

test('удаление текущей команды не ломает очередь', () => {
  const game = setup(3);
  G.adminSkipTurn(game);
  G.removeTeam(game, game.teams[0].id);
  assert.equal(game.teams[game.currentTeamIdx].name, 'Команда 2');
  G.removeTeam(game, game.teams[game.currentTeamIdx].id);
  assert.equal(game.teams[game.currentTeamIdx].name, 'Команда 3');
});

// ---------- Уникальность слов в рамках игры ----------

function drawTurn(game, deck, faceIdx, faceCount = G.DIE_FACES.length) {
  G.roll(game, deck, seq(at(faceIdx, faceCount), Math.random()));
  const turn = game.turn;
  G.adminCancelTurn(game);
  return turn;
}

test('стандартные колоды не содержат повторяющихся слов', () => {
  assert.deepEqual(G.duplicateWords(cards), []);
});

test('за всю игру ни одна карточка не выпадает дважды', () => {
  const game = setup(1);
  const seen = new Set();
  for (let i = 0; i < cards.talk.length; i += 1) {
    const turn = drawTurn(game, cards, 1);
    assert.equal(turn.category, 'talk');
    assert.ok(!seen.has(turn.card), `повтор: ${turn.card}`);
    seen.add(turn.card);
  }
  assert.equal(seen.size, cards.talk.length);
});

test('пустая грань пропадает до броска, новая карточка возвращает её без сброса', () => {
  const game = setup(1);
  const deck = { ...cards, talk: ['Один'] };
  assert.equal(drawTurn(game, deck, 1).card, 'Один');
  const empty = drawTurn(game, deck, 1, 5);
  assert.equal(empty.face, 'gestures');
  assert.equal(empty.category, empty.face);
  assert.ok(!empty.substitutedFrom);
  assert.ok(!game.log.some((e) => e.text.includes('задание заменено')));
  // Редактор передаёт новую колоду. Вариант уже показанного слова не открывает грань.
  const duplicate = { ...deck, talk: [' ОДИН! '] };
  assert.equal(drawTurn(game, duplicate, 1, 5).face, 'gestures');
  const updated = { ...duplicate, talk: [...duplicate.talk, 'Два'] };
  const again = drawTurn(game, updated, 1);
  assert.equal(again.face, 'talk');
  assert.equal(again.card, 'Два');
  assert.equal(G.remainingCards(game, updated).talk, 0);
  assert.equal(drawTurn(game, updated, 1, 5).face, 'gestures');
});

test('все сочетания колод дают равные доли только доступным граням', () => {
  const keys = ['yesno', 'talk', 'gestures', 'music', 'drawing', 'random'];
  for (let mask = 1; mask < 64; mask += 1) {
    const deck = Object.fromEntries(keys.map((key, i) => [key, mask & (1 << i) ? [key] : []]));
    const expected = keys.filter((key) => deck[key].length);
    if (!deck.random.length && (deck.talk.length || deck.gestures.length || deck.drawing.length)) expected.push('random');
    // По две точки в каждом интервале, включая крайние значения генератора.
    for (let i = 0; i < expected.length; i += 1) {
      for (const edge of [0.001, 0.999]) {
        const game = setup(1);
        const turn = G.roll(game, deck, seq((i + edge) / expected.length, edge, 0));
        assert.equal(turn.face, expected[i], `маска ${mask}, грань ${i}`);
        if (turn.face === 'random') {
          assert.ok(['talk', 'gestures', 'drawing'].includes(turn.category));
          assert.equal(turn.fromPool, Boolean(deck.random.length));
        } else {
          assert.equal(turn.category, turn.face);
        }
        assert.equal(turn.card, turn.fromPool ? 'random' : turn.category);
      }
    }
  }
});

test('когда закончились все карточки заданий — понятная ошибка', () => {
  const game = setup(1);
  const deck = { yesno: ['а'], talk: ['б'], gestures: ['в'], music: ['г / д'], drawing: ['е'], movies: [['1', '2', '3', '4', '5']] };
  for (let i = 0; i < 5; i += 1) drawTurn(game, deck, 0);
  assert.throws(() => G.roll(game, deck, seq(0.1, 0.1)), /уже использованы/);
  assert.equal(game.turn, null);
});

test('одинаковое слово в разных категориях разрешено — выпадает каждая карточка', () => {
  const game = setup(1);
  const deck = { ...cards, talk: ['Самолёт'], drawing: ['самолет'], music: ['Небо / САМОЛЁТ'] };
  assert.equal(drawTurn(game, deck, 1).card, 'Самолёт');
  // Карточки других категорий с тем же словом по-прежнему доступны.
  assert.equal(drawTurn(game, deck, 3, 5).card, 'самолет');
  assert.equal(drawTurn(game, deck, 2, 4).card, 'Небо / САМОЛЁТ');
  assert.equal(G.remainingCards(game, deck).talk, 0);
  assert.equal(G.remainingCards(game, deck).drawing, 0);
  assert.equal(G.remainingCards(game, deck).music, 0);
});

test('слово из пула «?» не мешает такой же карточке в обычной колоде', () => {
  const game = setup(1);
  const deck = { ...cards, talk: ['Кот Аси'], random: ['Кот Аси'] };
  G.roll(game, deck, seq(at(5, 6), at(0, 3), 0.1));
  assert.equal(game.turn.fromPool, true);
  G.adminCancelTurn(game);
  assert.equal(drawTurn(game, deck, 1).card, 'Кот Аси');
});

test('одинаковые строки в колоде считаются одной карточкой', () => {
  const game = setup(1);
  const deck = { ...cards, talk: ['Кот', 'кот', 'Пёс'] };
  const got = [drawTurn(game, deck, 1).card, drawTurn(game, deck, 1).card];
  assert.deepEqual(got.map(G.normalizeWord).sort(), ['кот', 'пес']);
  assert.equal(drawTurn(game, deck, 1, 5).face, 'gestures');
});

test('если карточки «Кино» закончились, на клетке 10 бросают кубик', () => {
  const game = setup(1);
  const deck = { ...cards, movies: [['A', 'B', 'C', 'D', 'E']] };
  game.teams[0].position = 10;
  assert.equal(drawTurn(game, deck, 0).kind, 'movie');
  const turn = drawTurn(game, deck, 0);
  assert.equal(turn.kind, 'die');
  assert.equal(turn.movieFallback, true);
});

test('сброс игры возвращает все карточки', () => {
  const game = setup(1);
  drawTurn(game, cards, 1);
  assert.equal(G.remainingCards(game, cards).talk, cards.talk.length - 1);
  G.resetGame(game);
  assert.equal(G.remainingCards(game, cards).talk, cards.talk.length);
});

test('старые игры с номерами карточек переводятся на новый учёт', () => {
  const game = setup(1);
  delete game.usedCardKeys;
  game.usedCards = { talk: [0, 1] };
  assert.equal(G.remainingCards(game, cards).talk, cards.talk.length - 2);
});

test('старые игры со списком использованных слов переводятся на новый учёт', () => {
  const game = setup(1);
  delete game.usedCardKeys;
  game.usedWords = [G.normalizeWord(cards.talk[0]), G.normalizeWord(cards.yesno[3])];
  const left = G.remainingCards(game, cards);
  assert.equal(left.talk, cards.talk.length - 1);
  assert.equal(left.yesno, cards.yesno.length - 1);
  assert.equal(game.usedWords, undefined);
});

// ---------- Ловушки и усложнения ----------

const COMPLICATIONS = {
  yesno: ['Вопросы одним словом'],
  talk: ['Без глаголов', 'Шёпотом'],
  gestures: ['Одной рукой'],
  music: ['Только детские песни'],
  drawing: ['Одной линией'],
  movies: ['Только жестами'],
};

test('у каждой команды свои ловушки на клетках 10–29', () => {
  const game = setup(3);
  for (const team of game.teams) {
    assert.equal(team.traps.length, G.DEFAULT_TRAPS_PER_TEAM);
    assert.equal(new Set(team.traps).size, team.traps.length);
    for (const c of team.traps) assert.ok(c >= 10 && c <= 29, `клетка ${c}`);
  }
});

test('ловушка срабатывает в начале хода и даёт усложнение выпавшей категории', () => {
  const game = setup(2);
  const [a, b] = game.teams;
  a.traps = [12];
  a.position = 12;
  b.traps = [];
  G.roll(game, cards, seq(at(2, 6), 0.1, 0.1), COMPLICATIONS);
  assert.equal(game.turn.category, 'gestures');
  assert.deepEqual(game.turn.trap, { cell: 12, text: 'Одной рукой' });
  assert.ok(game.log.some((e) => e.text.includes('ловушку на клетке 12')));
});

test('ловушки другой команды не действуют, как и клетки без ловушек', () => {
  const game = setup(2);
  const [a, b] = game.teams;
  a.traps = [15];
  b.traps = [12];
  a.position = 12;
  G.roll(game, cards, seq(at(1, 6), 0.1, 0.1), COMPLICATIONS);
  assert.equal(game.turn.trap, null);
});

test('усложнение не меняет очки', () => {
  const game = setup(1);
  const team = game.teams[0];
  team.traps = [14];
  team.position = 14;
  G.roll(game, cards, seq(at(0, 6), 0.1, 0.1), COMPLICATIONS);
  assert.ok(game.turn.trap);
  G.startTimer(game);
  G.stopTimer(game);
  G.resolve(game, { success: true });
  assert.equal(team.position, 17);
});

test('усложнения сначала выбираются из ещё не выпадавших', () => {
  const game = setup(1);
  const team = game.teams[0];
  team.traps = [11];
  const seen = new Set();
  for (let i = 0; i < 2; i += 1) {
    team.position = 11;
    G.roll(game, cards, seq(at(1, 6), 0.1, 0.1), COMPLICATIONS);
    seen.add(game.turn.trap.text);
    G.adminCancelTurn(game);
  }
  assert.deepEqual([...seen].sort(), ['Без глаголов', 'Шёпотом']);
});

test('если усложнений для категории нет, ловушка срабатывает без усложнения', () => {
  const game = setup(1);
  const team = game.teams[0];
  team.traps = [13];
  team.position = 13;
  G.roll(game, cards, seq(at(1, 6), 0.1, 0.1), { ...COMPLICATIONS, talk: [] });
  assert.deepEqual(game.turn.trap, { cell: 13, text: null });
});

test('администратор задаёт и перегенерирует ловушки', () => {
  const game = setup(2);
  const [a, b] = game.teams;
  G.adminSetTraps(game, a.id, '25, 12 12; 19');
  assert.deepEqual(a.traps, [12, 19, 25]);
  assert.throws(() => G.adminSetTraps(game, a.id, '5, 12'), /10–29/);
  assert.throws(() => G.adminSetTraps(game, a.id, '30'), /10–29/);
  G.adminSetTraps(game, a.id, '');
  assert.deepEqual(a.traps, []);
  G.adminRegenerateTraps(game, { count: 5 });
  assert.equal(game.trapsPerTeam, 5);
  assert.equal(a.traps.length, 5);
  assert.equal(b.traps.length, 5);
  G.adminRegenerateTraps(game, { teamId: a.id, count: 0 });
  assert.deepEqual(a.traps, []);
  assert.equal(b.traps.length, 5);
});

test('старые игры получают ловушки при загрузке', () => {
  const game = setup(1);
  delete game.trapsPerTeam;
  delete game.teams[0].traps;
  G.ensureTraps(game);
  assert.equal(game.teams[0].traps.length, G.DEFAULT_TRAPS_PER_TEAM);
});

test('у команд нет отдельных очков: старые очки убираются при загрузке и не возвращаются отменой', () => {
  const game = setup();
  const team = game.teams[0];
  assert.equal('score' in team, false);
  G.adminSetTeam(game, team.id, { position: 7 });
  team.score = 5;
  game.history.at(-1).state.teams[0].score = 5;
  G.ensureTraps(game);
  assert.equal('score' in team, false);
  G.undo(game);
  assert.equal(team.position, 1);
  assert.equal('score' in team, false);
});

test('ловушка срабатывает один раз и снимается с поля при любом результате', () => {
  for (const success of [true, false]) {
    const game = setup(1);
    const team = game.teams[0];
    team.traps = [12, 20];
    team.position = 12;
    G.roll(game, cards, seq(at(1, 6), 0.1, 0.1), COMPLICATIONS);
    assert.ok(game.turn.trap);
    assert.deepEqual(team.traps, [20]);
    assert.deepEqual(team.triggeredTraps, [12]);
    G.startTimer(game);
    G.stopTimer(game);
    G.resolve(game, { success });
    // Снова начинаем ход с клетки 12 — ловушки там больше нет.
    team.position = 12;
    G.roll(game, cards, seq(at(1, 6), 0.1, 0.1), COMPLICATIONS);
    assert.equal(game.turn.trap, null);
    assert.deepEqual(team.traps, [20]);
  }
});

test('отмена броска администратором возвращает сработавшую ловушку', () => {
  const game = setup(1);
  const team = game.teams[0];
  team.traps = [15];
  team.position = 15;
  G.roll(game, cards, seq(at(1, 6), 0.1, 0.1), COMPLICATIONS);
  assert.deepEqual(team.traps, []);
  G.adminCancelTurn(game);
  assert.deepEqual(team.traps, [15]);
  assert.deepEqual(team.triggeredTraps, []);
  G.roll(game, cards, seq(at(1, 6), 0.1, 0.1), COMPLICATIONS);
  assert.equal(game.turn.trap.cell, 15);
  assert.deepEqual(team.traps, []);
});

test('перерасстановка и сброс игры очищают список сработавших ловушек', () => {
  const game = setup(1);
  const team = game.teams[0];
  team.traps = [16];
  team.position = 16;
  G.roll(game, cards, seq(at(1, 6), 0.1, 0.1), COMPLICATIONS);
  assert.deepEqual(team.triggeredTraps, [16]);
  G.adminRegenerateTraps(game, { teamId: team.id });
  assert.deepEqual(team.triggeredTraps, []);
  assert.equal(team.traps.length, G.DEFAULT_TRAPS_PER_TEAM);
});

// ---------- Пул «?» про гостей ----------

const RANDOM_FACE = at(5, 6);
const withPool = (pool) => ({ ...cards, random: pool });

test('на «?» задание случайное, а слово из пула про гостей', () => {
  const game = setup(1);
  const deck = withPool(['Лыжи Миши', 'Кот Аси']);
  // «?» → задание «Жестами» (индекс 1 из 3) → первое свободное слово пула.
  G.roll(game, deck, seq(RANDOM_FACE, at(1, 3), 0.1));
  assert.equal(game.turn.face, 'random');
  assert.equal(game.turn.category, 'gestures');
  assert.equal(game.turn.seconds, 60);
  assert.equal(game.turn.fromPool, true);
  assert.equal(game.turn.card, 'Лыжи Миши');
});

test('слова пула не повторяются, после исчерпания «?» берёт обычную колоду', () => {
  const game = setup(1);
  const deck = withPool(['Раз', 'Два']);
  const got = [];
  for (let i = 0; i < 2; i += 1) {
    G.roll(game, deck, seq(RANDOM_FACE, at(0, 3), Math.random()));
    assert.equal(game.turn.fromPool, true);
    got.push(game.turn.card);
    G.adminCancelTurn(game);
  }
  assert.deepEqual(got.sort(), ['Два', 'Раз']);
  assert.equal(G.remainingCards(game, deck).random, 0);
  G.roll(game, deck, seq(RANDOM_FACE, at(0, 3), 0.1));
  assert.equal(game.turn.fromPool, false);
  assert.equal(game.turn.poolFallback, true);
  assert.ok(cards.talk.includes(game.turn.card));
});

test('пустой пул: «?» работает по-старому, без пометки', () => {
  const game = setup(1);
  G.roll(game, withPool([]), seq(RANDOM_FACE, at(0, 3), 0.1));
  assert.equal(game.turn.fromPool, false);
  assert.equal(game.turn.poolFallback, false);
  assert.ok(cards.talk.includes(game.turn.card));
});

test('обычные грани кубика не берут слова из пула', () => {
  const game = setup(1);
  const deck = withPool(['Только для вопроса']);
  for (let face = 0; face < 5; face += 1) {
    G.roll(game, deck, seq(at(face, 6), 0.1));
    assert.equal(game.turn.fromPool, false);
    assert.notEqual(game.turn.card, 'Только для вопроса');
    G.adminCancelTurn(game);
  }
  assert.equal(G.remainingCards(game, deck).random, 1);
});

test('«?» выбирает задания из оставшихся колод и исчезает, когда доступны только «Да / Нет» и песни', () => {
  const game = setup(1);
  const deck = { ...withPool([]), talk: ['б'], gestures: ['в'], drawing: ['г'] };
  for (const category of ['talk', 'gestures', 'drawing']) {
    const turn = G.roll(game, deck, seq(0.999, 0, 0));
    assert.equal(turn.face, 'random');
    assert.equal(turn.category, category);
    G.adminCancelTurn(game);
  }
  assert.equal(drawTurn(game, deck, 1, 2).face, 'music');
  assert.equal(drawTurn(game, deck, 0, 2).face, 'yesno');
  deck.random.push('Новое слово гостя');
  const turn = drawTurn(game, deck, 2, 3);
  assert.equal(turn.face, 'random');
  assert.equal(turn.fromPool, true);
  assert.equal(turn.card, 'Новое слово гостя');
  assert.equal(drawTurn(game, deck, 1, 2).face, 'music');
});

test('когда закончились все задания, партию можно продолжить с новой карточкой', () => {
  const game = setup(1);
  const deck = { music: ['Раз / Два'] };
  assert.equal(drawTurn(game, deck, 0, 1).face, 'music');
  const before = JSON.stringify(game);
  assert.throws(() => G.roll(game, deck), /Добавьте новые/);
  assert.equal(JSON.stringify(game), before);
  deck.music.push('Три / Четыре');
  assert.equal(drawTurn(game, deck, 0, 1).card, 'Три / Четыре');
});

test('«Кино» на клетке 21 возвращается после пополнения, пока колода пуста работает обычный кубик', () => {
  const game = setup(1);
  game.teams[0].position = 21;
  const deck = { yesno: ['Персонаж'], movies: [['А', 'Б', 'В', 'Г', 'Д']] };
  assert.equal(drawTurn(game, deck, 0).kind, 'movie');
  assert.equal(drawTurn(game, deck, 0, 1).face, 'yesno');
  const next = ['Е', 'Ж', 'З', 'И', 'К'];
  deck.movies.push(next);
  assert.deepEqual(drawTurn(game, deck, 0).card, next);
});

test('код приглашения — 6 цифр без ведущего нуля, занятые коды пропускаются', () => {
  for (let i = 0; i < 200; i += 1) {
    const code = G.newJoinCode();
    assert.match(code, /^[1-9]\d{5}$/);
    assert.ok(G.isJoinCode(code));
  }
  assert.match(G.createGame('Тест').code, /^[1-9]\d{5}$/);
  const taken = new Set();
  for (let i = 0; i < 50; i += 1) taken.add(G.newJoinCode((c) => taken.has(c)));
  assert.equal(taken.size, 50);
  assert.equal(G.isJoinCode('b4xw2t5m'), false);
  assert.equal(G.isJoinCode('012345'), false);
});

test('введённый код очищается от пробелов и дефисов', () => {
  assert.equal(G.normalizeJoinCode(' 482 913 '), '482913');
  assert.equal(G.normalizeJoinCode('482-913'), '482913');
  assert.equal(G.normalizeJoinCode('B4XW2T5M'), 'b4xw2t5m');
  assert.equal(G.normalizeJoinCode(undefined), '');
});

test('ускорение: баллы за правильный ответ ×2, провал без удвоения — 0', () => {
  const game = setup();
  G.adminSetBoost(game, true);
  const res = playTurn(game, 'yesno', { success: true });
  assert.equal(res.delta, 6);
  assert.equal(res.boosted, true);
  assert.equal(game.teams[0].position, 7);
  const miss = playTurn(game, 'talk', { success: false });
  assert.equal(miss.delta, 0);
  assert.equal(miss.boosted, false);
});

test('ускорение с удвоением: успех ×4, провал — обычный штраф ×2', () => {
  const game = setup(1);
  G.adminSetBoost(game, true);
  assert.equal(playTurn(game, 'gestures', { success: true }, { doubled: true }).delta, 8);
  assert.equal(game.teams[0].position, 9);
  assert.equal(playTurn(game, 'gestures', { success: false }, { doubled: true }).delta, -4);
  assert.equal(game.teams[0].position, 5);
});

test('ускорение на «Кино» не действует: 1 балл за каждый угаданный фильм', () => {
  const game = setup();
  G.adminSetBoost(game, true);
  game.teams[0].position = 10;
  G.roll(game, cards);
  G.startTimer(game);
  G.stopTimer(game);
  const res = G.resolve(game, { guessed: 3 });
  assert.equal(res.delta, 3);
  assert.equal(res.boosted, false);
  assert.equal(game.teams[0].position, 13);
});

test('ускорение можно выключить, сброс игры его выключает', () => {
  const game = setup();
  G.adminSetBoost(game, true);
  G.adminSetBoost(game, false);
  assert.equal(playTurn(game, 'yesno', { success: true }).delta, 3);
  G.adminSetBoost(game, true);
  assert.equal(G.pointsMultiplier(game), 2);
  G.resetGame(game);
  assert.equal(G.pointsMultiplier(game), 1);
  const logs = game.log.map((e) => e.text).join('\n');
  assert.match(logs, /включил ускорение/);
  assert.match(logs, /выключил ускорение/);
});

test('команда из трёх: роли по кругу 1→2, 2→3, 3→1, третий ждёт', () => {
  const game = G.createGame('Тест');
  const team = G.createTeam(game, 'Тройка');
  const [p1, p2, p3] = ['Аня', 'Боря', 'Вика'].map((n) => G.addPlayer(game, n));
  [p1, p2, p3].forEach((p) => G.joinTeam(game, p.id, team.id));
  G.startGame(game);
  const seen = [];
  for (let i = 0; i < 4; i += 1) {
    G.roll(game, cards, seq(at(0, 6), 0.1, 0.1));
    const { explainerId, guesserId, waitingIds } = game.turn;
    const name = (id) => game.players[id].name;
    seen.push(`${name(explainerId)}→${name(guesserId)} (${waitingIds.map(name).join()})`);
    G.adminSkipTurn(game);
  }
  assert.deepEqual(seen, ['Аня→Боря (Вика)', 'Боря→Вика (Аня)', 'Вика→Аня (Боря)', 'Аня→Боря (Вика)']);
});

test('команда из двух: роли чередуются, ждущих нет', () => {
  const game = setup(1);
  const names = [];
  for (let i = 0; i < 3; i += 1) {
    G.roll(game, cards, seq(at(0, 6), 0.1, 0.1));
    assert.deepEqual(game.turn.waitingIds, []);
    names.push(`${game.players[game.turn.explainerId].name}→${game.players[game.turn.guesserId].name}`);
    G.adminSkipTurn(game);
  }
  assert.equal(names[0], names[2]);
  assert.notEqual(names[0], names[1]);
});

test('карточку видит объясняющий и соперники, но не угадывающий и не ждущий', () => {
  const game = G.createGame('Тест');
  const a = G.createTeam(game, 'А');
  const b = G.createTeam(game, 'Б');
  const [p1, p2, p3, q1, q2] = ['1', '2', '3', 'q1', 'q2'].map((n) => G.addPlayer(game, n));
  [p1, p2, p3].forEach((p) => G.joinTeam(game, p.id, a.id));
  [q1, q2].forEach((p) => G.joinTeam(game, p.id, b.id));
  G.startGame(game);
  G.roll(game, cards, seq(at(0, 6), 0.1, 0.1));
  assert.equal(G.seesCard(game, p1.id), true);
  assert.equal(G.seesCard(game, p2.id), false);
  assert.equal(G.seesCard(game, p3.id), false);
  assert.equal(G.seesCard(game, q1.id), true);
  assert.equal(G.seesCard(game, q2.id), true);
});

test('неполной при старте считается только команда меньше чем из 2 игроков', () => {
  const game = G.createGame('Тест');
  const a = G.createTeam(game, 'Пара');
  const b = G.createTeam(game, 'Тройка');
  const c = G.createTeam(game, 'Один');
  const ps = ['1', '2', '3', '4', '5', '6'].map((n) => G.addPlayer(game, n));
  G.joinTeam(game, ps[0].id, a.id); G.joinTeam(game, ps[1].id, a.id);
  G.joinTeam(game, ps[2].id, b.id); G.joinTeam(game, ps[3].id, b.id); G.joinTeam(game, ps[4].id, b.id);
  G.joinTeam(game, ps[5].id, c.id);
  G.startGame(game);
  const warn = game.log.map((e) => e.text).find((t) => t.includes('неполные'));
  assert.match(warn, /Один/);
  assert.doesNotMatch(warn, /Пара|Тройка/);
});

test('планшет: результат во время таймера останавливает его и засчитывает ход', () => {
  const game = setup();
  assert.ok(game.tabletCode);
  assert.notEqual(game.tabletCode, game.screenCode);
  const team = G.currentTeam(game);
  const from = team.position;
  G.roll(game, cards, seq(at(G.DIE_FACES.indexOf('drawing'), G.DIE_FACES.length), 0.1, 0.1));
  assert.throws(() => G.finishTurn(game, { success: true }), /недоступно/); // таймер ещё не запущен
  G.startTimer(game);
  G.finishTurn(game, { success: true });
  assert.equal(game.turn, null);
  assert.equal(team.position, from + G.CATEGORIES.drawing.points);
  // после «время вышло» — как обычный результат
  G.roll(game, cards, seq(at(G.DIE_FACES.indexOf('drawing'), G.DIE_FACES.length), 0.2, 0.2));
  G.startTimer(game);
  G.stopTimer(game);
  G.finishTurn(game, { success: false });
  assert.equal(game.turn, null);
});

// ---------- Подтверждение отмены ведущим ----------

test('отмена результата и броска — два шага, показанная карточка не возвращается', () => {
  const game = setup();
  const team = G.currentTeam(game);
  G.adminSetTeam(game, team.id, { position: 12, traps: [12, 14] });
  const turn = G.roll(game, cards, seq(at(1, 6), 0), COMPLICATIONS);
  G.setDouble(game, true);
  G.startTimer(game);
  G.finishTurn(game, { success: true });
  const result = G.previewUndo(game);
  assert.equal(result.action, 'Отменить результат');
  assert.match(result.label, /Команда 1.*успех/);
  assert.match(result.next, /Ход 1.*Команда 1.*результат/);
  assert.ok(result.changes.some(([, from, to]) => from === '14' && to === '12'));
  assert.ok(!JSON.stringify(result).includes(turn.card));
  G.undo(game, result.token);
  assert.deepEqual([game.turn.id, game.turn.phase, team.position, team.doubles], [turn.id, 'result', 12, 2]);
  assert.deepEqual(team.triggeredTraps, [12]);
  const before = JSON.stringify(game);
  const roll = G.previewUndo(game);
  assert.equal(roll.action, 'Отменить бросок');
  assert.match(roll.note, /останутся использованными/);
  assert.equal(JSON.stringify(game), before);
  G.undo(game, roll.token);
  assert.equal(game.turn, null);
  assert.equal(team.doubles, 3);
  assert.deepEqual(team.traps, [12, 14]);
  assert.deepEqual(team.triggeredTraps, []);
  assert.ok(!G.availableCards(game, 'talk', cards).includes(turn.card));
  assert.equal(G.previewUndo(game).action, 'Отменить правку');
});

test('новый бросок отменяется раньше результата предыдущей команды', () => {
  const game = setup();
  playTurn(game, 'yesno', { success: true });
  const first = game.lastTurn;
  const prev = G.previewUndo(game);
  const turn = G.roll(game, cards, seq(at(1, 6), 0));
  assert.throws(() => G.undo(game, prev.token), /изменилась/);
  const roll = G.previewUndo(game);
  G.startTimer(game);
  assert.throws(() => G.undo(game, roll.token), /изменилась/);
  assert.equal(game.turn.id, turn.id);
  const current = G.previewUndo(game).token;
  G.undo(game, current);
  assert.throws(() => G.undo(game, current), /изменилась/);
  assert.equal(game.lastTurn.id, first.id);
  assert.equal(game.currentTeamIdx, 1);
  assert.equal(game.teams[0].position, 4);
  assert.equal(game.usedCardKeys.length, 2);
});

test('ошибочную победу можно исправить на той же карточке без повторной оплаты удвоения', () => {
  const game = setup();
  const team = G.currentTeam(game);
  team.position = 29;
  playTurn(game, 'talk', { success: true }, { doubled: true });
  assert.equal(game.status, 'finished');
  const step = G.previewUndo(game);
  assert.ok(step.changes.some(([, from, to]) => from === 'Завершена' && to === 'Идёт игра'));
  G.undo(game, step.token);
  assert.equal(game.winnerTeamId, null);
  assert.equal(game.status, 'playing');
  assert.equal(team.turnsTaken, 0);
  G.resolve(game, { success: false });
  assert.equal(team.position, 27);
  assert.equal(team.doubles, 2);
  assert.equal(game.usedCardKeys.length, 1);
});

test('при отмене «Кино» и «?» остаются использованными карточки из нужной колоды', () => {
  const deck = withPool(['Личный вопрос']);
  for (const kind of ['movies', 'random']) {
    const game = setup();
    if (kind === 'movies') game.teams[0].position = 10;
    const turn = G.roll(game, deck, seq(RANDOM_FACE, 0, 0));
    const step = G.previewUndo(game);
    if (kind === 'movies') assert.equal(step.action, 'Отменить карточку');
    G.undo(game, step.token);
    assert.ok(!G.availableCards(game, kind, deck).some((c) => String(c) === String(turn.card)));
    assert.equal(game.usedCardKeys.length, 1);
  }
});

test('отмена сброса после перезапуска сохраняет показанные карточки обеих партий и состав', () => {
  const old = setup();
  const team = G.currentTeam(old);
  G.adminSetTeam(old, team.id, { position: 12, traps: [12, 23] });
  G.adminSetBoost(old, true);
  const first = G.roll(old, cards, seq(at(1, 6), 0), COMPLICATIONS);
  G.startTimer(old);
  G.finishTurn(old, { success: true });
  const expected = JSON.parse(JSON.stringify(old));
  G.resetGame(old);
  assert.equal(old.lastTurn, null);
  assert.equal(old.usedCardKeys.length, 0);
  const guest = G.addPlayer(old, 'Гость');
  G.startGame(old);
  const second = G.roll(old, cards, seq(at(1, 6), 0.99));
  assert.notEqual(first.card, second.card);
  G.undo(old); // бросок
  G.undo(old); // старт
  const game = JSON.parse(JSON.stringify(old));
  const step = G.previewUndo(game);
  assert.equal(step.action, 'Отменить сброс');
  G.undo(game, step.token);
  for (const key of ['teams', 'boost', 'status', 'usedComplications', 'lastTurn', 'currentTeamIdx', 'turnNumber']) {
    assert.deepEqual(game[key], expected[key], key);
  }
  assert.equal(game.players[guest.id].name, 'Гость');
  assert.equal(game.usedCardKeys.length, 2);
  for (const turn of [first, second]) assert.ok(!G.availableCards(game, 'talk', cards).includes(turn.card));
});

test('правка команды применяется и отменяется целиком, невалидные и пустые правки не засоряют историю', () => {
  const game = setup();
  const team = G.currentTeam(game);
  const n = game.history.length;
  const before = JSON.stringify(team);
  assert.throws(() => G.adminSetTeam(game, team.id, { position: 20, doubles: 2, traps: [50] }), G.GameError);
  G.adminSetTeam(game, team.id, { position: 1, doubles: 3, traps: team.traps });
  assert.equal(JSON.stringify(team), before);
  assert.equal(game.history.length, n);
  G.adminSetTeam(game, team.id, { position: 20, doubles: 2, traps: [19] });
  assert.equal(game.history.length, n + 1);
  G.undo(game, G.previewUndo(game).token);
  assert.equal(JSON.stringify(team), before);
  G.adminRegenerateTraps(game, { count: 0 });
  G.undo(game);
  assert.equal(game.trapsPerTeam, 3);
  assert.equal(JSON.stringify(team), before);
});

test('при отмене пропуска, передачи и завершения восстанавливается остаток времени', () => {
  for (const interrupt of [G.adminSkipTurn, (g) => G.adminSetCurrentTeam(g, g.teams[1].id), G.adminFinishGame]) {
    const game = setup();
    const turn = G.roll(game, cards, () => 0);
    G.startTimer(game, 1000);
    interrupt(game);
    game.history.at(-1).ts = turn.endsAt - 12500;
    const step = G.previewUndo(game, 200000);
    assert.match(step.next, /13 сек/);
    G.undo(game, step.token, 250000);
    assert.equal(game.turn.endsAt, 262500);
    assert.equal(game.currentTeamIdx, 0);
    assert.equal(game.turn.phase, 'timer');
    assert.equal(game.turn.id, turn.id);
  }
});

test('отмена настройки не перематывает активный таймер и не стирает рисунок', () => {
  const game = setup();
  const turn = G.roll(game, cards, seq(at(4, 6), 0));
  G.adminSetBoost(game, true);
  G.setDouble(game, true);
  G.startTimer(game);
  turn.strokes.push({ points: [[0, 0]] });
  const preview = G.previewUndo(game);
  assert.match(preview.next, /продолжит/);
  G.undo(game, preview.token);
  assert.equal(game.boost, false);
  assert.equal(game.turn.endsAt, turn.endsAt);
  assert.equal(game.turn.strokes.length, 1);
  assert.equal(game.teams[0].doubles, 2);
});

test('снимок предыдущей версии сохраняет текущие ловушки и ускорение, если полей ещё нет', () => {
  const game = setup();
  const team = G.currentTeam(game);
  game.boost = true;
  team.traps = [17];
  G.adminSetTeam(game, team.id, { position: 10 });
  const entry = game.history.at(-1);
  delete entry.id;
  delete entry.action;
  delete entry.state.boost;
  delete entry.state.teams[0].traps;
  G.undo(game, G.previewUndo(game).token);
  assert.deepEqual(team.traps, [17]);
  assert.equal(team.position, 1);
  assert.equal(game.boost, true);
});

test('сброс старого формата предупреждает о неполной истории и исключает известные карточки', () => {
  const game = setup();
  playTurn(game, 'yesno', { success: true });
  const used = game.usedCardKeys.slice();
  G.resetGame(game);
  const old = game.history.at(-1);
  old.label = 'сброс игры';
  delete old.state.usedCardKeys;
  delete old.state.usedComplications;
  const step = G.previewUndo(game);
  assert.match(step.note, /старой версии/);
  G.undo(game, step.token);
  assert.deepEqual(game.usedCardKeys, used);
});
