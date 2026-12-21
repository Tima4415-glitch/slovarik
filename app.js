// Логика сайта «Словарник» на чистом JS

const STORAGE_KEY = 'slovarnik_state_v1';
const LEARNED_THRESHOLD = 2;

let currentPage = 'home';
let activeLang = 'en';
let studyState = loadState();

// Состояние демо-карточки на главной
let demoIndex = 0;
let demoFlipped = false;

// Состояние карточек
let cardsIndex = 0;
let cardsFlipped = false;
let cardsRight = 0;
let cardsWrong = 0;
let cardsLoading = false;

// Состояние тренажёра
let quizMode = 'typing';
let quizQuestions = [];
let quizStep = 0;
let quizResults = [];
let quizAnswered = false;
let quizFinished = false;

function createEmptyState() {
  return {
    progress: {},
    customWords: [],
    streakDays: 0,
    lastStudyDate: null,
    totalAttempts: 0,
    totalCorrect: 0,
  };
}

function loadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return createEmptyState();
    const parsed = JSON.parse(raw);
    return {
      progress: parsed.progress || {},
      customWords: Array.isArray(parsed.customWords) ? parsed.customWords : [],
      streakDays: typeof parsed.streakDays === 'number' ? parsed.streakDays : 0,
      lastStudyDate: parsed.lastStudyDate || null,
      totalAttempts:
        typeof parsed.totalAttempts === 'number' ? parsed.totalAttempts : 0,
      totalCorrect:
        typeof parsed.totalCorrect === 'number' ? parsed.totalCorrect : 0,
    };
  } catch (e) {
    return createEmptyState();
  }
}

function saveState() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(studyState));
  } catch (e) {
    // Если localStorage недоступен, работаем только в памяти
  }
}

function getAllWords() {
  return studyState.customWords.concat(INITIAL_WORDS);
}

function getLangInfo(code) {
  return LANGUAGES.find((item) => item.code === code) || LANGUAGES[0];
}

function getWordStatus(wordId) {
  const prog = studyState.progress[wordId];
  if (!prog || (prog.correct === 0 && prog.wrong === 0)) return 'new';
  if (prog.streak >= LEARNED_THRESHOLD) return 'learned';
  return 'learning';
}

function getStatusLabel(status) {
  if (status === 'learned') return 'Выучено';
  if (status === 'learning') return 'В работе';
  return 'Новое';
}

function normalizeText(value) {
  return String(value).trim().toLowerCase().replace(/\s+/g, ' ');
}

function stripDiacritics(value) {
  return normalizeText(value)
    .replace(/ß/g, 'ss')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

function checkTypedAnswer(input, expected) {
  const userNorm = normalizeText(input);
  const expNorm = normalizeText(expected);

  if (!userNorm) {
    return { isCorrect: false, usedDiacriticFallback: false };
  }
  if (userNorm === expNorm) {
    return { isCorrect: true, usedDiacriticFallback: false };
  }

  // Разрешаем вводить немецкие и испанские существительные без артикля
  const match = expNorm.match(/^(der|die|das|el|la|los|las)\s+(.+)$/);
  if (match) {
    const nounOnly = match[2];
    if (userNorm === nounOnly) {
      return { isCorrect: true, usedDiacriticFallback: false };
    }
    if (stripDiacritics(userNorm) === stripDiacritics(nounOnly)) {
      return { isCorrect: true, usedDiacriticFallback: true };
    }
  }

  if (stripDiacritics(userNorm) === stripDiacritics(expNorm)) {
    return { isCorrect: true, usedDiacriticFallback: true };
  }

  return { isCorrect: false, usedDiacriticFallback: false };
}

function getDateKey(ts) {
  const d = new Date(ts);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return y + '-' + m + '-' + day;
}

function recordAnswer(wordId, isCorrect) {
  const now = Date.now();
  const prev = studyState.progress[wordId] || {
    streak: 0,
    correct: 0,
    wrong: 0,
    lastReviewed: null,
  };

  studyState.progress[wordId] = {
    streak: isCorrect ? prev.streak + 1 : 0,
    correct: prev.correct + (isCorrect ? 1 : 0),
    wrong: prev.wrong + (isCorrect ? 0 : 1),
    lastReviewed: now,
  };

  const today = getDateKey(now);
  const yesterday = getDateKey(now - 86400000);
  if (studyState.lastStudyDate !== today) {
    studyState.streakDays =
      studyState.lastStudyDate === yesterday ? studyState.streakDays + 1 : 1;
    studyState.lastStudyDate = today;
  }

  studyState.totalAttempts += 1;
  if (isCorrect) studyState.totalCorrect += 1;
  saveState();
}

function filterWords(options) {
  const query = options.query ? normalizeText(options.query) : '';
  return getAllWords().filter((item) => {
    if (options.lang && options.lang !== 'all' && item.lang !== options.lang) {
      return false;
    }
    if (
      options.topic &&
      options.topic !== 'all' &&
      item.topic !== options.topic
    ) {
      return false;
    }
    const status = getWordStatus(item.id);
    if (options.status && options.status !== 'all') {
      if (options.status === 'review') {
        if (status === 'learned') return false;
      } else if (status !== options.status) {
        return false;
      }
    }
    if (query) {
      const hay = (
        item.word +
        ' ' +
        item.translation +
        ' ' +
        (item.transcription || '') +
        ' ' +
        item.example +
        ' ' +
        item.topic
      ).toLowerCase();
      if (!hay.includes(query)) return false;
    }
    return true;
  });
}

function calcStats(words) {
  let learned = 0;
  words.forEach((w) => {
    if (getWordStatus(w.id) === 'learned') learned += 1;
  });
  const accuracy =
    studyState.totalAttempts > 0
      ? Math.round((studyState.totalCorrect / studyState.totalAttempts) * 100)
      : 0;
  return { total: words.length, learned, accuracy };
}

function speakWord(text, langCode) {
  if (!('speechSynthesis' in window)) return false;
  try {
    window.speechSynthesis.cancel();
    const msg = new SpeechSynthesisUtterance(text);
    msg.lang = getLangInfo(langCode).speechLang;
    msg.rate = 0.9;
    window.speechSynthesis.speak(msg);
    return true;
  } catch (e) {
    return false;
  }
}

function exportJson() {
  const blob = new Blob([JSON.stringify(studyState, null, 2)], {
    type: 'application/json',
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'slovarnik-progress.json';
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

function escapeHtml(text) {
  return String(text)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function shuffle(arr) {
  const copy = arr.slice();
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    const tmp = copy[i];
    copy[i] = copy[j];
    copy[j] = tmp;
  }
  return copy;
}

// Заполнение выпадающих списков и кнопок языков
function fillSelects() {
  const topicSelectIds = ['cards-topic', 'quiz-topic', 'dict-topic'];
  topicSelectIds.forEach((id) => {
    const el = document.getElementById(id);
    el.innerHTML = '<option value="all">Все темы</option>';
    TOPICS.forEach((t) => {
      const opt = document.createElement('option');
      opt.value = t;
      opt.textContent = t;
      el.appendChild(opt);
    });
  });

  const addTopic = document.getElementById('add-topic');
  addTopic.innerHTML = '';
  TOPICS.forEach((t) => {
    const opt = document.createElement('option');
    opt.value = t;
    opt.textContent = t;
    addTopic.appendChild(opt);
  });

  const addLang = document.getElementById('add-lang');
  addLang.innerHTML = '';
  LANGUAGES.forEach((l) => {
    const opt = document.createElement('option');
    opt.value = l.code;
    opt.textContent = l.name;
    addLang.appendChild(opt);
  });

  const dictLang = document.getElementById('dict-lang');
  dictLang.innerHTML = '<option value="all">Все</option>';
  LANGUAGES.forEach((l) => {
    const opt = document.createElement('option');
    opt.value = l.code;
    opt.textContent = l.name;
    dictLang.appendChild(opt);
  });
}

function renderLangButtons(containerId, onPick) {
  const box = document.getElementById(containerId);
  box.innerHTML = '';
  LANGUAGES.forEach((lang) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'seg-btn' + (lang.code === activeLang ? ' active' : '');
    btn.setAttribute('aria-pressed', String(lang.code === activeLang));
    btn.textContent = lang.shortName;
    btn.addEventListener('click', () => onPick(lang.code));
    box.appendChild(btn);
  });
}

// Навигация
function goToPage(page) {
  currentPage = page;
  const pages = ['home', 'cards', 'quiz', 'dictionary', 'terms', 'privacy'];
  pages.forEach((p) => {
    document.getElementById('page-' + p).classList.toggle('hidden', p !== page);
  });

  document.querySelectorAll('.nav-link, .mobile-nav-link').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.nav === page);
  });

  // Закрываем мобильное меню после перехода
  document.getElementById('mobile-nav').classList.add('hidden');
  document.getElementById('menu-toggle').textContent = 'Меню';
  document.getElementById('menu-toggle').setAttribute('aria-expanded', 'false');

  if (page === 'home') renderHome();
  if (page === 'cards') renderCards();
  if (page === 'quiz') {
    if (quizQuestions.length === 0) initQuiz();
    else renderQuiz();
  }
  if (page === 'dictionary') renderDictionary();

  window.scrollTo(0, 0);
}

// Главная
function renderHome() {
  const all = getAllWords();
  const stats = calcStats(all);
  document.getElementById('stat-total').textContent = stats.total;
  document.getElementById('stat-learned').textContent = stats.learned;
  document.getElementById('stat-accuracy').textContent = stats.accuracy + '%';
  document.getElementById('stat-streak').textContent = studyState.streakDays;

  renderLangButtons('demo-lang-group', (code) => {
    activeLang = code;
    demoIndex = 0;
    demoFlipped = false;
    renderHome();
  });

  const demoWords = filterWords({ lang: activeLang });
  const word = demoWords[demoIndex % Math.max(demoWords.length, 1)];
  if (word) {
    document.getElementById('demo-meta').textContent =
      word.topic +
      ' / ' +
      word.partOfSpeech +
      ' / ' +
      getStatusLabel(getWordStatus(word.id));
    document.getElementById('demo-word').textContent = word.word;
    const tr = document.getElementById('demo-transcription');
    tr.textContent = word.transcription || '';
    tr.classList.toggle('hidden', !word.transcription);

    document.getElementById('demo-translation').textContent = word.translation;
    document.getElementById('demo-example').textContent = word.example;
    document.getElementById('demo-example-ru').textContent = word.exampleRu;
  }

  document.getElementById('demo-answer').classList.toggle('hidden', !demoFlipped);
  document.getElementById('demo-flip-btn').classList.toggle('hidden', demoFlipped);
  document.getElementById('demo-rate-row').classList.toggle('hidden', !demoFlipped);
  document.getElementById('demo-speech-notice').classList.add('hidden');

  const tbody = document.getElementById('home-lang-table');
  tbody.innerHTML = '';
  LANGUAGES.forEach((lang) => {
    const langWords = all.filter((w) => w.lang === lang.code);
    const lStats = calcStats(langWords);
    const row = document.createElement('tr');
    row.innerHTML =
      '<td class="cell-word">' +
      escapeHtml(lang.name) +
      '</td>' +
      '<td class="mono small muted-text">' +
      escapeHtml(lang.levelHint) +
      '</td>' +
      '<td class="muted-text">' +
      escapeHtml(lang.note) +
      '</td>' +
      '<td>' +
      lStats.learned +
      ' из ' +
      lStats.total +
      '</td>' +
      '<td class="align-right"><button type="button" class="btn btn-small" data-study-lang="' +
      lang.code +
      '">Учить</button></td>';
    tbody.appendChild(row);
  });

  tbody.querySelectorAll('[data-study-lang]').forEach((btn) => {
    btn.addEventListener('click', () => {
      activeLang = btn.dataset.studyLang;
      cardsIndex = 0;
      cardsFlipped = false;
      goToPage('cards');
    });
  });
}

// Карточки
function getCardsDeck() {
  return filterWords({
    lang: activeLang,
    topic: document.getElementById('cards-topic').value,
    status: document.getElementById('cards-status').value,
  });
}

function renderCards() {
  renderLangButtons('cards-lang-group', (code) => {
    if (code === activeLang) return;
    cardsLoading = true;
    activeLang = code;
    cardsIndex = 0;
    cardsFlipped = false;
    cardsRight = 0;
    cardsWrong = 0;
    renderCards();
    setTimeout(() => {
      cardsLoading = false;
      renderCards();
    }, 180);
  });

  const deck = getCardsDeck();
  const safeIdx = deck.length > 0 ? cardsIndex % deck.length : 0;
  const word = deck[safeIdx];

  document.getElementById('cards-counter').textContent =
    deck.length > 0
      ? 'Карточка ' + (safeIdx + 1) + ' из ' + deck.length
      : 'Очередь пуста';
  document.getElementById('cards-score').textContent =
    'Помню: ' + cardsRight + ' / Не помню: ' + cardsWrong;

  document
    .getElementById('cards-skeleton')
    .classList.toggle('hidden', !cardsLoading);
  document
    .getElementById('cards-stage')
    .classList.toggle('hidden', cardsLoading || !word);
  document
    .getElementById('cards-empty')
    .classList.toggle('hidden', cardsLoading || Boolean(word));

  if (!word || cardsLoading) return;

  const langInfo = getLangInfo(activeLang);
  document.getElementById('cards-meta').textContent =
    langInfo.name +
    ' / ' +
    word.topic +
    ' / ' +
    word.partOfSpeech +
    ' / ' +
    getStatusLabel(getWordStatus(word.id));
  document.getElementById('cards-word').textContent = word.word;

  const tr = document.getElementById('cards-transcription');
  tr.textContent = word.transcription || '';
  tr.classList.toggle('hidden', !word.transcription);

  document.getElementById('cards-translation').textContent = word.translation;
  document.getElementById('cards-example').textContent = word.example;
  document.getElementById('cards-example-ru').textContent = word.exampleRu;

  const note = document.getElementById('cards-note');
  if (word.note) {
    note.textContent = 'Примечание: ' + word.note;
    note.classList.remove('hidden');
  } else {
    note.classList.add('hidden');
  }

  document
    .getElementById('cards-answer')
    .classList.toggle('hidden', !cardsFlipped);
  document
    .getElementById('cards-flip-btn')
    .classList.toggle('hidden', cardsFlipped);
  document
    .getElementById('cards-rate-row')
    .classList.toggle('hidden', !cardsFlipped);
  document.getElementById('cards-speech-error').classList.add('hidden');
}

function answerCurrentCard(isCorrect) {
  const deck = getCardsDeck();
  if (deck.length === 0) return;
  const word = deck[cardsIndex % deck.length];
  recordAnswer(word.id, isCorrect);
  if (isCorrect) {
    cardsRight += 1;
  } else {
    cardsWrong += 1;
    cardsIndex += 1;
  }
  cardsFlipped = false;
  renderCards();
}

// Тренажёр
function initQuiz() {
  const topic = document.getElementById('quiz-topic').value;
  const pool = filterWords({ lang: activeLang, topic: topic });
  const allLang = getAllWords().filter((w) => w.lang === activeLang);
  const selected = shuffle(pool).slice(0, Math.min(6, pool.length));

  quizQuestions = selected.map((word) => {
    const fallback = allLang.length >= 4 ? allLang : pool;
    const distractors = [];
    shuffle(fallback).forEach((cand) => {
      if (
        cand.id !== word.id &&
        normalizeText(cand.translation) !== normalizeText(word.translation) &&
        distractors.indexOf(cand.translation) === -1 &&
        distractors.length < 3
      ) {
        distractors.push(cand.translation);
      }
    });
    return {
      word: word,
      options: shuffle([word.translation].concat(distractors)),
    };
  });

  quizStep = 0;
  quizResults = [];
  quizAnswered = false;
  quizFinished = false;
  document.getElementById('quiz-input').value = '';
  document.getElementById('quiz-form-error').classList.add('hidden');
  renderQuiz();
}

function renderQuiz() {
  renderLangButtons('quiz-lang-group', (code) => {
    activeLang = code;
    initQuiz();
  });

  document.querySelectorAll('[data-quiz-mode]').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.quizMode === quizMode);
  });

  const emptyEl = document.getElementById('quiz-empty');
  const stageEl = document.getElementById('quiz-stage-wrap');
  const resultsEl = document.getElementById('quiz-results');

  if (quizQuestions.length === 0) {
    emptyEl.classList.remove('hidden');
    stageEl.classList.add('hidden');
    resultsEl.classList.add('hidden');
    return;
  }

  emptyEl.classList.add('hidden');

  if (quizFinished) {
    stageEl.classList.add('hidden');
    resultsEl.classList.remove('hidden');
    const rightCount = quizResults.filter((r) => r.isCorrect).length;
    document.getElementById('quiz-results-summary').textContent =
      'Верных ответов: ' + rightCount + ' из ' + quizResults.length;

    const tbody = document.getElementById('quiz-results-body');
    tbody.innerHTML = '';
    quizResults.forEach((r) => {
      const tr = document.createElement('tr');
      tr.innerHTML =
        '<td class="cell-word">' +
        escapeHtml(r.word.word) +
        '</td>' +
        '<td class="muted-text">' +
        escapeHtml(r.word.translation) +
        '</td>' +
        '<td>' +
        escapeHtml(r.userAnswer) +
        '</td>' +
        '<td class="' +
        (r.isCorrect ? 'text-green' : 'text-red') +
        '"><strong>' +
        (r.isCorrect ? 'Верно' : 'Ошибка') +
        '</strong></td>';
      tbody.appendChild(tr);
    });
    return;
  }

  resultsEl.classList.add('hidden');
  stageEl.classList.remove('hidden');

  const q = quizQuestions[quizStep];
  const langInfo = getLangInfo(activeLang);
  const rightCount = quizResults.filter((r) => r.isCorrect).length;

  document.getElementById('quiz-counter').textContent =
    'Вопрос ' + (quizStep + 1) + ' из ' + quizQuestions.length;
  document.getElementById('quiz-score').textContent =
    'Верно: ' + rightCount + ' из ' + quizResults.length;
  document.getElementById('quiz-meta').textContent =
    langInfo.name + ' / ' + q.word.topic + ' / ' + q.word.partOfSpeech;

  const isChoice = quizMode === 'choice';
  document
    .getElementById('quiz-typing-box')
    .classList.toggle('hidden', isChoice);
  document
    .getElementById('quiz-choice-box')
    .classList.toggle('hidden', !isChoice);
  document
    .getElementById('quiz-speak-btn')
    .classList.toggle('hidden', !isChoice);

  if (!isChoice) {
    document.getElementById('quiz-typing-prompt').textContent =
      'Напишите это слово (' + langInfo.name.toLowerCase() + '):';
    document.getElementById('quiz-typing-word').textContent =
      q.word.translation;
    document.getElementById('quiz-typing-hint').textContent =
      'Подсказка из примера: ' + q.word.exampleRu;
    document.getElementById('quiz-input').disabled = quizAnswered;
    document
      .getElementById('quiz-check-btn')
      .classList.toggle('hidden', quizAnswered);
  } else {
    document.getElementById('quiz-choice-word').textContent = q.word.word;
    const ctr = document.getElementById('quiz-choice-transcription');
    ctr.textContent = q.word.transcription || '';
    ctr.classList.toggle('hidden', !q.word.transcription);

    const optBox = document.getElementById('quiz-options');
    optBox.innerHTML = '';
    const lastRes = quizAnswered ? quizResults[quizResults.length - 1] : null;

    q.options.forEach((optText) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'option-btn';
      btn.disabled = quizAnswered;
      let label = optText;

      if (lastRes) {
        if (optText === q.word.translation) {
          btn.classList.add('right');
          label += ' (верный ответ)';
        } else if (optText === lastRes.userAnswer && !lastRes.isCorrect) {
          btn.classList.add('wrong');
          label += ' (ваш выбор)';
        } else {
          btn.classList.add('dimmed');
        }
      }

      btn.textContent = label;
      btn.addEventListener('click', () => handleChoiceAnswer(optText));
      optBox.appendChild(btn);
    });
  }

  const fbBox = document.getElementById('quiz-feedback');
  if (quizAnswered) {
    const res = quizResults[quizResults.length - 1];
    fbBox.classList.remove('hidden');
    const st = document.getElementById('quiz-feedback-status');
    st.textContent = res.isCorrect ? 'Верно' : 'Ошибка';
    st.className = 'status-big ' + (res.isCorrect ? 'text-green' : 'text-red');
    document.getElementById('quiz-feedback-right').textContent =
      'Правильное написание: ' +
      q.word.word +
      (q.word.transcription ? ' ' + q.word.transcription : '');
    const dNote = document.getElementById('quiz-feedback-diacritic');
    if (res.usedDiacriticFallback) {
      dNote.textContent =
        'Ответ засчитан, но обратите внимание на диакритические знаки в слове.';
      dNote.classList.remove('hidden');
    } else {
      dNote.classList.add('hidden');
    }
    document.getElementById('quiz-feedback-example').textContent =
      q.word.example;
    document.getElementById('quiz-next-btn').textContent =
      quizStep + 1 >= quizQuestions.length
        ? 'Посмотреть итоги'
        : 'Следующий вопрос';
  } else {
    fbBox.classList.add('hidden');
  }
}

function handleChoiceAnswer(option) {
  if (quizAnswered) return;
  const q = quizQuestions[quizStep];
  const isCorrect = option === q.word.translation;
  quizResults.push({
    word: q.word,
    userAnswer: option,
    isCorrect: isCorrect,
    usedDiacriticFallback: false,
  });
  recordAnswer(q.word.id, isCorrect);
  quizAnswered = true;
  renderQuiz();
}

// Словарь
function showDictNotice(text) {
  document.getElementById('dict-notice-text').textContent = text;
  document.getElementById('dict-notice').classList.remove('hidden');
}

function renderDictionary() {
  const list = filterWords({
    query: document.getElementById('dict-search').value,
    lang: document.getElementById('dict-lang').value,
    topic: document.getElementById('dict-topic').value,
    status: document.getElementById('dict-status').value,
  });

  document.getElementById('dict-count').textContent =
    'Найдено записей: ' + list.length;
  document.getElementById('dict-empty').classList.toggle('hidden', list.length > 0);
  document
    .getElementById('dict-table-wrap')
    .classList.toggle('hidden', list.length === 0);

  const tbody = document.getElementById('dict-table-body');
  tbody.innerHTML = '';

  list.forEach((item) => {
    const status = getWordStatus(item.id);
    const shortLang = getLangInfo(item.lang).shortName;
    const tr = document.createElement('tr');
    const customLine = item.isCustom
      ? '<div class="small" style="color:var(--navy);font-weight:600;">добавлено вами</div>'
      : '';
    const trLine = item.transcription
      ? '<div class="mono small muted-text">' +
        escapeHtml(item.transcription) +
        '</div>'
      : '';
    const delBtn = item.isCustom
      ? '<button type="button" class="btn btn-small btn-danger-outline" data-del="' +
        escapeHtml(item.id) +
        '">Удалить</button>'
      : '';

    tr.innerHTML =
      '<td><div class="cell-word">' +
      escapeHtml(item.word) +
      '</div>' +
      trLine +
      '</td>' +
      '<td><div>' +
      escapeHtml(item.translation) +
      '</div><div class="cell-sub">' +
      escapeHtml(item.example) +
      '</div></td>' +
      '<td class="small muted-text">' +
      escapeHtml(shortLang + ' / ' + item.topic) +
      customLine +
      '</td>' +
      '<td class="status-' +
      status +
      '">' +
      getStatusLabel(status) +
      '</td>' +
      '<td class="align-right"><div class="actions-cell">' +
      '<button type="button" class="btn btn-small" data-speak="' +
      escapeHtml(item.id) +
      '">Звук</button>' +
      '<button type="button" class="btn btn-small" data-toggle-status="' +
      escapeHtml(item.id) +
      '">' +
      (status === 'learned' ? 'Сбросить' : 'Выучено') +
      '</button>' +
      delBtn +
      '</div></td>';

    tbody.appendChild(tr);
  });

  tbody.querySelectorAll('[data-speak]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const w = getAllWords().find((x) => x.id === btn.dataset.speak);
      if (w) speakWord(w.word, w.lang);
    });
  });

  tbody.querySelectorAll('[data-toggle-status]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.toggleStatus;
      if (getWordStatus(id) === 'learned') {
        delete studyState.progress[id];
      } else {
        studyState.progress[id] = {
          streak: LEARNED_THRESHOLD,
          correct: LEARNED_THRESHOLD,
          wrong: 0,
          lastReviewed: Date.now(),
        };
      }
      saveState();
      renderDictionary();
    });
  });

  tbody.querySelectorAll('[data-del]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.del;
      const word = studyState.customWords.find((w) => w.id === id);
      studyState.customWords = studyState.customWords.filter((w) => w.id !== id);
      delete studyState.progress[id];
      saveState();
      if (word) showDictNotice('Удалено слово «' + word.word + '».');
      renderDictionary();
    });
  });
}

// Инициализация событий
fillSelects();

document.querySelectorAll('[data-nav]').forEach((btn) => {
  btn.addEventListener('click', () => goToPage(btn.dataset.nav));
});

document.getElementById('menu-toggle').addEventListener('click', () => {
  const nav = document.getElementById('mobile-nav');
  const open = nav.classList.toggle('hidden') === false;
  const toggle = document.getElementById('menu-toggle');
  toggle.textContent = open ? 'Закрыть' : 'Меню';
  toggle.setAttribute('aria-expanded', String(open));
});


document.getElementById('demo-flip-btn').addEventListener('click', () => {
  demoFlipped = true;
  renderHome();
});

document.getElementById('demo-speak-btn').addEventListener('click', () => {
  const list = filterWords({ lang: activeLang });
  const w = list[demoIndex % Math.max(list.length, 1)];
  if (!w) return;
  const ok = speakWord(w.word, activeLang);
  const notice = document.getElementById('demo-speech-notice');
  notice.textContent = 'Озвучивание не поддерживается в этом браузере.';
  notice.classList.toggle('hidden', ok);
});

document.getElementById('demo-wrong-btn').addEventListener('click', () => {
  const list = filterWords({ lang: activeLang });
  const w = list[demoIndex % Math.max(list.length, 1)];
  if (w) recordAnswer(w.id, false);
  demoFlipped = false;
  demoIndex += 1;
  renderHome();
});

document.getElementById('demo-right-btn').addEventListener('click', () => {
  const list = filterWords({ lang: activeLang });
  const w = list[demoIndex % Math.max(list.length, 1)];
  if (w) recordAnswer(w.id, true);
  demoFlipped = false;
  demoIndex += 1;
  renderHome();
});

// Карточки
document.getElementById('cards-topic').addEventListener('change', () => {
  cardsIndex = 0;
  cardsFlipped = false;
  renderCards();
});

document.getElementById('cards-status').addEventListener('change', () => {
  cardsIndex = 0;
  cardsFlipped = false;
  renderCards();
});

document.getElementById('cards-flip-btn').addEventListener('click', () => {
  cardsFlipped = true;
  renderCards();
});

document
  .getElementById('cards-wrong-btn')
  .addEventListener('click', () => answerCurrentCard(false));
document
  .getElementById('cards-right-btn')
  .addEventListener('click', () => answerCurrentCard(true));

document.getElementById('cards-speak-btn').addEventListener('click', () => {
  const deck = getCardsDeck();
  const w = deck[cardsIndex % Math.max(deck.length, 1)];
  if (!w) return;
  const ok = speakWord(w.word, activeLang);
  const err = document.getElementById('cards-speech-error');
  err.textContent = 'Браузер не поддерживает синтез речи.';
  err.classList.toggle('hidden', ok);
});

document.getElementById('cards-reset-filter').addEventListener('click', () => {
  document.getElementById('cards-topic').value = 'all';
  document.getElementById('cards-status').value = 'all';
  cardsIndex = 0;
  renderCards();
});

// Клавиши для карточек (Пробел, 1, 2)
window.addEventListener('keydown', (e) => {
  if (currentPage !== 'cards' || cardsLoading) return;
  const tag = (e.target && e.target.tagName) || '';
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
  if (e.code === 'Space') {
    e.preventDefault();
    cardsFlipped = !cardsFlipped;
    renderCards();
  } else if (cardsFlipped && e.key === '1') {
    answerCurrentCard(false);
  } else if (cardsFlipped && e.key === '2') {
    answerCurrentCard(true);
  }
});

// Тренажёр
document.querySelectorAll('[data-quiz-mode]').forEach((btn) => {
  btn.addEventListener('click', () => {
    quizMode = btn.dataset.quizMode;
    initQuiz();
  });
});

document.getElementById('quiz-topic').addEventListener('change', initQuiz);
document.getElementById('quiz-reset-topic').addEventListener('click', () => {
  document.getElementById('quiz-topic').value = 'all';
  initQuiz();
});

document.getElementById('quiz-speak-btn').addEventListener('click', () => {
  const q = quizQuestions[quizStep];
  if (q) speakWord(q.word.word, activeLang);
});

document.getElementById('quiz-form').addEventListener('submit', (e) => {
  e.preventDefault();
  if (quizAnswered) return;
  const input = document.getElementById('quiz-input');
  const err = document.getElementById('quiz-form-error');
  if (!input.value.trim()) {
    err.textContent = 'Введите перевод иностранным словом перед проверкой.';
    err.classList.remove('hidden');
    return;
  }
  err.classList.add('hidden');
  const q = quizQuestions[quizStep];
  const check = checkTypedAnswer(input.value, q.word.word);
  quizResults.push({
    word: q.word,
    userAnswer: input.value.trim(),
    isCorrect: check.isCorrect,
    usedDiacriticFallback: check.usedDiacriticFallback,
  });
  recordAnswer(q.word.id, check.isCorrect);
  quizAnswered = true;
  renderQuiz();
});

document.getElementById('quiz-next-btn').addEventListener('click', () => {
  if (quizStep + 1 >= quizQuestions.length) {
    quizFinished = true;
  } else {
    quizStep += 1;
  }
  quizAnswered = false;
  document.getElementById('quiz-input').value = '';
  document.getElementById('quiz-form-error').classList.add('hidden');
  renderQuiz();
});

document.getElementById('quiz-restart-btn').addEventListener('click', initQuiz);

// Словарь
document.getElementById('dict-search').addEventListener('input', renderDictionary);
document.getElementById('dict-topic').addEventListener('change', renderDictionary);
document.getElementById('dict-status').addEventListener('change', renderDictionary);
document.getElementById('dict-lang').addEventListener('change', () => {
  document.getElementById('dict-skeleton').classList.remove('hidden');
  document.getElementById('dict-table-wrap').classList.add('hidden');
  setTimeout(() => {
    document.getElementById('dict-skeleton').classList.add('hidden');
    renderDictionary();
  }, 160);
});

document.getElementById('toggle-add-btn').addEventListener('click', () => {
  const form = document.getElementById('add-word-form');
  const open = form.classList.toggle('hidden') === false;
  document.getElementById('toggle-add-btn').textContent = open
    ? 'Скрыть форму'
    : 'Добавить слово';
  document.getElementById('add-form-error').classList.add('hidden');
});

document.getElementById('cancel-add-btn').addEventListener('click', () => {
  document.getElementById('add-word-form').classList.add('hidden');
  document.getElementById('toggle-add-btn').textContent = 'Добавить слово';
  document.getElementById('add-form-error').classList.add('hidden');
});

document.getElementById('add-word-form').addEventListener('submit', (e) => {
  e.preventDefault();
  const word = document.getElementById('add-word').value.trim();
  const translation = document.getElementById('add-translation').value.trim();
  const err = document.getElementById('add-form-error');

  if (!word || !translation) {
    err.textContent = 'Заполните обязательные поля: слово и перевод.';
    err.classList.remove('hidden');
    return;
  }

  err.classList.add('hidden');
  studyState.customWords.unshift({
    id: 'custom-' + Date.now(),
    lang: document.getElementById('add-lang').value,
    topic: document.getElementById('add-topic').value,
    partOfSpeech: document.getElementById('add-pos').value.trim() || 'слово',
    word: word,
    translation: translation,
    transcription: document.getElementById('add-transcription').value.trim(),
    example: document.getElementById('add-example').value.trim() || word,
    exampleRu:
      document.getElementById('add-example-ru').value.trim() || translation,
    isCustom: true,
  });
  saveState();

  document.getElementById('add-word').value = '';
  document.getElementById('add-translation').value = '';
  document.getElementById('add-transcription').value = '';
  document.getElementById('add-example').value = '';
  document.getElementById('add-example-ru').value = '';
  document.getElementById('add-word-form').classList.add('hidden');
  document.getElementById('toggle-add-btn').textContent = 'Добавить слово';
  showDictNotice('Добавлено слово «' + word + '».');
  renderDictionary();
});

document.getElementById('dict-notice-close').addEventListener('click', () => {
  document.getElementById('dict-notice').classList.add('hidden');
});

document.getElementById('reset-ask-btn').addEventListener('click', () => {
  document.getElementById('reset-ask-btn').classList.add('hidden');
  document.getElementById('reset-confirm-row').classList.remove('hidden');
});

document.getElementById('reset-no-btn').addEventListener('click', () => {
  document.getElementById('reset-confirm-row').classList.add('hidden');
  document.getElementById('reset-ask-btn').classList.remove('hidden');
});

document.getElementById('reset-yes-btn').addEventListener('click', () => {
  const savedCustom = studyState.customWords;
  studyState = createEmptyState();
  studyState.customWords = savedCustom;
  saveState();
  document.getElementById('reset-confirm-row').classList.add('hidden');
  document.getElementById('reset-ask-btn').classList.remove('hidden');
  showDictNotice('Статистика повторений сброшена.');
  renderDictionary();
});

// Экспорт JSON
document.getElementById('dict-export-btn').addEventListener('click', exportJson);
document
  .getElementById('footer-export-btn')
  .addEventListener('click', exportJson);

// Первый запуск
renderHome();