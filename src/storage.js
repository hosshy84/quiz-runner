/**
 * 学習記録を localStorage に保存する。
 *
 * キーはページのパス単位で分ける (問題集ごとに独立した記録になる)。
 * 保存する内容:
 *   answers   : { [questionId]: { selected, correct, at } }  最新の解答
 *   history   : [{ at, total, answered, correct }]           採点実行の履歴
 *   updatedAt : 最終更新時刻
 *
 * テーマ設定だけは問題集をまたいで共通なので、別のキーに保存する。
 */

const QuizStorage = (() => {
  const PREFIX = 'quiz-runner:v1:';
  const THEME_KEY = 'quiz-runner:v1:theme';
  const THEMES = ['auto', 'light', 'dark'];

  function keyFor(pathname = location.pathname) {
    return PREFIX + pathname.replace(/\/+$/, '');
  }

  /** テーマ設定を読み込む ('auto' | 'light' | 'dark') */
  function loadTheme() {
    try {
      const v = localStorage.getItem(THEME_KEY);
      return THEMES.includes(v) ? v : 'auto';
    } catch (e) {
      return 'auto';
    }
  }

  function saveTheme(theme) {
    if (!THEMES.includes(theme)) return;
    try {
      localStorage.setItem(THEME_KEY, theme);
    } catch (e) {
      console.warn('[quiz-runner] テーマ設定の保存に失敗しました', e);
    }
  }

  function emptyRecord() {
    return { answers: {}, history: [], updatedAt: null };
  }

  function load(pathname) {
    try {
      const raw = localStorage.getItem(keyFor(pathname));
      if (!raw) return emptyRecord();
      const parsed = JSON.parse(raw);
      return {
        answers: parsed.answers || {},
        history: Array.isArray(parsed.history) ? parsed.history : [],
        updatedAt: parsed.updatedAt || null,
      };
    } catch (e) {
      console.warn('[quiz-runner] 記録の読み込みに失敗しました', e);
      return emptyRecord();
    }
  }

  function save(record, pathname) {
    try {
      record.updatedAt = new Date().toISOString();
      localStorage.setItem(keyFor(pathname), JSON.stringify(record));
      return true;
    } catch (e) {
      console.warn('[quiz-runner] 記録の保存に失敗しました', e);
      return false;
    }
  }

  function recordAnswer(record, questionId, selected, correct, pathname) {
    record.answers[questionId] = {
      selected,
      correct,
      at: new Date().toISOString(),
    };
    save(record, pathname);
    return record;
  }

  function pushHistory(record, summary, pathname) {
    record.history.push({ at: new Date().toISOString(), ...summary });
    // 履歴は直近50件まで保持する
    if (record.history.length > 50) {
      record.history = record.history.slice(-50);
    }
    save(record, pathname);
    return record;
  }

  function clear(pathname) {
    try {
      localStorage.removeItem(keyFor(pathname));
    } catch (e) {
      console.warn('[quiz-runner] 記録の削除に失敗しました', e);
    }
    return emptyRecord();
  }

  /** 記録から正解数などの集計値を求める */
  function summarize(record, questions) {
    const ids = new Set(questions.map((q) => q.id));
    let answered = 0;
    let correct = 0;
    for (const [id, a] of Object.entries(record.answers)) {
      if (!ids.has(id)) continue;
      answered += 1;
      if (a.correct) correct += 1;
    }
    return {
      total: questions.length,
      answered,
      correct,
      wrong: answered - correct,
      rate: answered ? Math.round((correct / answered) * 100) : 0,
    };
  }

  return {
    load,
    save,
    recordAnswer,
    pushHistory,
    clear,
    summarize,
    keyFor,
    emptyRecord,
    loadTheme,
    saveTheme,
    THEMES,
  };
})();

if (typeof module !== 'undefined' && module.exports) {
  module.exports = QuizStorage;
}
