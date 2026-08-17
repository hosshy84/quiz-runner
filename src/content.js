/**
 * エントリポイント。問題集ページと判定できた場合のみUIを起動する。
 */

(() => {
  const MIN_QUESTIONS = 3;

  function init() {
    let parsed;
    try {
      parsed = QuizParser.parsePage(document);
    } catch (e) {
      console.warn('[quiz-runner] ページの解析に失敗しました', e);
      return;
    }

    const { questions, title } = parsed;
    if (questions.length < MIN_QUESTIONS) {
      // 問題集ページではないのでUIを出さない
      return;
    }

    console.info(`[quiz-runner] ${questions.length}問を検出しました`);
    const app = new QuizUI.QuizApp(questions, title);
    app.mount();
    window.__quizRunner = app; // デバッグ用
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init, { once: true });
  } else {
    init();
  }
})();
