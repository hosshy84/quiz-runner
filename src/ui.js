/**
 * 画面右下のボタンと、回答用モーダルのUIを構築する。
 *
 * モーダルは1問ずつ表示する形式。選択 → 「採点する」で正誤と解説を表示し、
 * 結果は都度 localStorage に保存される。
 */

const QuizUI = (() => {
  const NS = 'qzr';

  function el(tag, cls, text) {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text != null) node.textContent = text;
    return node;
  }

  class QuizApp {
    constructor(questions, title) {
      this.questions = questions;
      this.title = title;
      this.record = QuizStorage.load();
      this.index = 0;
      this.filter = 'all'; // all | unanswered | wrong
      this.revealed = false;
      this.selected = null;
      this.root = null;
      this.theme = QuizStorage.loadTheme(); // auto | light | dark
      this.themedEls = [];
      this.gradedAt = 0; // 採点した時刻。採点直後の Enter 誤爆を防ぐのに使う
    }

    /** テーマを切り替える (auto → dark → light → auto) */
    cycleTheme() {
      const order = ['auto', 'dark', 'light'];
      this.theme = order[(order.indexOf(this.theme) + 1) % order.length];
      QuizStorage.saveTheme(this.theme);
      this.applyTheme();
    }

    /**
     * 現在のテーマをUIの各ルート要素に反映する。
     * 'auto' の場合は属性を外し、CSS側の prefers-color-scheme に委ねる。
     */
    applyTheme() {
      for (const el of this.themedEls) {
        if (this.theme === 'auto') el.removeAttribute('data-qzr-theme');
        else el.setAttribute('data-qzr-theme', this.theme);
      }
      if (this.themeBtn) {
        const label = { auto: '🌗', dark: '🌙', light: '☀️' }[this.theme];
        const name = { auto: '自動', dark: 'ダーク', light: 'ライト' }[this.theme];
        this.themeBtn.textContent = label;
        this.themeBtn.title = `表示テーマ：${name}（クリックで切替）`;
        this.themeBtn.setAttribute('aria-label', `表示テーマ：${name}。クリックで切り替え`);
      }
    }

    /** 現在のフィルタに合致する問題の配列 */
    visibleQuestions() {
      if (this.filter === 'unanswered') {
        return this.questions.filter((q) => !this.record.answers[q.id]);
      }
      if (this.filter === 'wrong') {
        return this.questions.filter((q) => {
          const a = this.record.answers[q.id];
          return a && !a.correct;
        });
      }
      return this.questions;
    }

    current() {
      const list = this.visibleQuestions();
      if (!list.length) return null;
      if (this.index >= list.length) this.index = list.length - 1;
      if (this.index < 0) this.index = 0;
      return list[this.index];
    }

    mount() {
      this.buildLauncher();
      this.buildModal();
      this.applyTheme();
    }

    buildLauncher() {
      const btn = el('button', `${NS}-scope ${NS}-launcher`);
      btn.type = 'button';
      btn.setAttribute('aria-label', '問題を解く');
      btn.innerHTML = `<span class="${NS}-launcher-icon">✍️</span><span class="${NS}-launcher-label">問題を解く</span>`;

      const badge = el('span', `${NS}-launcher-badge`);
      btn.appendChild(badge);
      this.badge = badge;

      btn.addEventListener('click', () => this.open());
      document.body.appendChild(btn);
      this.themedEls.push(btn);
      this.updateBadge();
    }

    updateBadge() {
      const s = QuizStorage.summarize(this.record, this.questions);
      this.badge.textContent = `${s.answered}/${s.total}`;
    }

    buildModal() {
      const overlay = el('div', `${NS}-scope ${NS}-overlay`);
      overlay.hidden = true;
      overlay.addEventListener('click', (e) => {
        if (e.target === overlay) this.close();
      });

      const modal = el('div', `${NS}-modal`);
      modal.setAttribute('role', 'dialog');
      modal.setAttribute('aria-modal', 'true');

      // ---- ヘッダー ----
      const header = el('div', `${NS}-header`);
      const titleWrap = el('div', `${NS}-title-wrap`);
      titleWrap.appendChild(el('div', `${NS}-title`, this.title));
      this.statsEl = el('div', `${NS}-stats`);
      titleWrap.appendChild(this.statsEl);
      header.appendChild(titleWrap);

      const headerBtns = el('div', `${NS}-header-btns`);

      const themeBtn = el('button', `${NS}-icon-btn ${NS}-theme`);
      themeBtn.type = 'button';
      themeBtn.addEventListener('click', () => this.cycleTheme());
      this.themeBtn = themeBtn;
      headerBtns.appendChild(themeBtn);

      const closeBtn = el('button', `${NS}-icon-btn ${NS}-close`, '×');
      closeBtn.type = 'button';
      closeBtn.setAttribute('aria-label', '閉じる');
      closeBtn.addEventListener('click', () => this.close());
      headerBtns.appendChild(closeBtn);

      header.appendChild(headerBtns);
      modal.appendChild(header);

      // ---- ツールバー ----
      const toolbar = el('div', `${NS}-toolbar`);
      this.filterBtns = {};
      [
        ['all', 'すべて'],
        ['unanswered', '未回答'],
        ['wrong', '不正解のみ'],
      ].forEach(([key, label]) => {
        const b = el('button', `${NS}-chip`, label);
        b.type = 'button';
        b.addEventListener('click', () => {
          this.filter = key;
          this.index = 0;
          this.resetQuestionState();
          this.render();
        });
        this.filterBtns[key] = b;
        toolbar.appendChild(b);
      });

      const spacer = el('div', `${NS}-spacer`);
      toolbar.appendChild(spacer);

      const resetBtn = el('button', `${NS}-chip ${NS}-chip-danger`, '記録をリセット');
      resetBtn.type = 'button';
      resetBtn.addEventListener('click', () => this.resetRecord());
      toolbar.appendChild(resetBtn);
      modal.appendChild(toolbar);

      // ---- 本体 ----
      this.bodyEl = el('div', `${NS}-body`);
      modal.appendChild(this.bodyEl);

      // ---- フッター ----
      const footer = el('div', `${NS}-footer`);
      this.prevBtn = el('button', `${NS}-btn`, '← 前の問題');
      this.prevBtn.type = 'button';
      this.prevBtn.addEventListener('click', () => this.move(-1));

      this.gradeBtn = el('button', `${NS}-btn ${NS}-btn-primary`, '採点する');
      this.gradeBtn.type = 'button';
      this.gradeBtn.addEventListener('click', () => this.grade());

      this.nextBtn = el('button', `${NS}-btn`, '次の問題 →');
      this.nextBtn.type = 'button';
      this.nextBtn.addEventListener('click', () => this.move(1));

      footer.appendChild(this.prevBtn);
      footer.appendChild(this.gradeBtn);
      footer.appendChild(this.nextBtn);
      modal.appendChild(footer);

      overlay.appendChild(modal);
      document.body.appendChild(overlay);
      this.root = overlay;
      this.themedEls.push(overlay);

      // キーボード操作
      this.onKeyDown = (e) => {
        if (this.root.hidden) return;
        // 押しっぱなしによるキーリピートは無視する。
        // これを拾うと Enter の採点直後にそのまま次の問題へ進んでしまう。
        if (e.repeat) return;
        // フォーカス中のボタンに対する Enter/Space はブラウザが click を発火するため、
        // ここで処理すると二重に動作する。ボタン側の click に任せる。
        if (
          (e.key === 'Enter' || e.key === ' ') &&
          e.target instanceof HTMLElement &&
          e.target.closest('button')
        ) {
          return;
        }
        if (e.key === 'Escape') {
          this.close();
        } else if (e.key === 'ArrowLeft') {
          this.move(-1);
        } else if (e.key === 'ArrowRight') {
          this.move(1);
        } else if (e.key === 't' || e.key === 'T') {
          this.cycleTheme();
        } else if (/^[1-9]$/.test(e.key)) {
          const q = this.current();
          if (!q || this.revealed) return;
          const c = q.choices[parseInt(e.key, 10) - 1];
          if (c) {
            this.selected = c.letter;
            this.render();
          }
        } else if (e.key === 'Enter') {
          // 採点直後の誤爆を防ぐ。採点で revealed が立った直後に届く Enter
          // （キーリピートの取りこぼしや、フォーカス中のボタンが発火する
          //   ネイティブのクリック相当）で次の問題へ飛ばないようにする。
          if (this.revealed) {
            if (Date.now() - this.gradedAt < 400) return;
            this.move(1);
          } else {
            this.grade();
          }
        }
      };
      document.addEventListener('keydown', this.onKeyDown);
    }

    resetQuestionState() {
      this.revealed = false;
      this.selected = null;
    }

    open() {
      this.root.hidden = false;
      document.body.classList.add(`${NS}-lock`);
      // 未回答の最初の問題から始める
      const list = this.visibleQuestions();
      const firstUnanswered = list.findIndex((q) => !this.record.answers[q.id]);
      if (firstUnanswered >= 0) this.index = firstUnanswered;
      this.resetQuestionState();
      this.render();
    }

    close() {
      this.root.hidden = true;
      document.body.classList.remove(`${NS}-lock`);
      this.updateBadge();
    }

    move(delta) {
      const list = this.visibleQuestions();
      const next = this.index + delta;
      if (next < 0 || next >= list.length) return;
      this.index = next;
      this.resetQuestionState();
      this.render();
    }

    grade() {
      const q = this.current();
      if (!q || this.revealed) return;
      if (!this.selected) {
        this.flashHint('選択肢を選んでください');
        return;
      }
      const correct = this.selected === q.answer;
      QuizStorage.recordAnswer(this.record, q.id, this.selected, correct);
      this.revealed = true;
      this.gradedAt = Date.now();
      this.render();
      this.updateBadge();
    }

    resetRecord() {
      if (!confirm('この問題集の学習記録をすべて削除します。よろしいですか？')) return;
      this.record = QuizStorage.clear();
      this.index = 0;
      this.resetQuestionState();
      this.render();
      this.updateBadge();
    }

    flashHint(msg) {
      const hint = el('div', `${NS}-hint`, msg);
      this.bodyEl.appendChild(hint);
      setTimeout(() => hint.remove(), 1600);
    }

    render() {
      // フィルタchipの選択状態
      Object.entries(this.filterBtns).forEach(([key, b]) => {
        b.classList.toggle(`${NS}-chip-active`, key === this.filter);
      });

      const s = QuizStorage.summarize(this.record, this.questions);
      this.statsEl.textContent = `全${s.total}問 ／ 回答${s.answered} ・ 正解${s.correct} ・ 不正解${s.wrong} ・ 正答率${s.rate}%`;

      this.bodyEl.innerHTML = '';
      const list = this.visibleQuestions();
      const q = this.current();

      if (!q) {
        const empty = el('div', `${NS}-empty`);
        empty.appendChild(
          el(
            'p',
            null,
            this.filter === 'wrong'
              ? '不正解の問題はありません。'
              : this.filter === 'unanswered'
                ? 'すべての問題に回答済みです。'
                : '問題が見つかりませんでした。'
          )
        );
        this.bodyEl.appendChild(empty);
        this.prevBtn.disabled = true;
        this.nextBtn.disabled = true;
        this.gradeBtn.disabled = true;
        return;
      }

      // 保存済みの解答があれば復元して表示する
      const saved = this.record.answers[q.id];
      if (saved && !this.revealed && this.selected === null) {
        this.selected = saved.selected;
        this.revealed = true;
      }

      // ---- 進捗 ----
      const meta = el('div', `${NS}-meta`);
      meta.appendChild(el('span', `${NS}-qnum`, `問 ${q.number}`));
      meta.appendChild(el('span', `${NS}-progress`, `${this.index + 1} / ${list.length}`));
      if (q.section) meta.appendChild(el('span', `${NS}-section`, q.section));
      this.bodyEl.appendChild(meta);

      // ---- 設問 ----
      this.bodyEl.appendChild(el('div', `${NS}-question`, q.text));

      // ---- 選択肢 ----
      const choicesEl = el('div', `${NS}-choices`);
      q.choices.forEach((c) => {
        const btn = el('button', `${NS}-choice`);
        btn.type = 'button';
        btn.appendChild(el('span', `${NS}-choice-letter`, c.letter));
        btn.appendChild(el('span', `${NS}-choice-text`, c.text));

        if (this.selected === c.letter) btn.classList.add(`${NS}-choice-selected`);

        if (this.revealed) {
          btn.disabled = true;
          if (c.letter === q.answer) btn.classList.add(`${NS}-choice-correct`);
          else if (this.selected === c.letter) btn.classList.add(`${NS}-choice-wrong`);
        } else {
          btn.addEventListener('click', () => {
            this.selected = c.letter;
            this.render();
          });
        }
        choicesEl.appendChild(btn);
      });
      this.bodyEl.appendChild(choicesEl);

      // ---- 結果・解説 ----
      if (this.revealed) {
        const correct = this.selected === q.answer;
        const result = el('div', `${NS}-result ${correct ? NS + '-result-ok' : NS + '-result-ng'}`);
        result.appendChild(
          el('div', `${NS}-result-head`, correct ? '⭕️ 正解' : `❌ 不正解（正解：${q.answer}）`)
        );
        if (q.explanation) {
          result.appendChild(el('div', `${NS}-explanation`, q.explanation));
        }
        this.bodyEl.appendChild(result);

        const retry = el('button', `${NS}-retry`, 'この問題をやり直す');
        retry.type = 'button';
        retry.addEventListener('click', () => {
          delete this.record.answers[q.id];
          QuizStorage.save(this.record);
          this.resetQuestionState();
          this.render();
          this.updateBadge();
        });
        this.bodyEl.appendChild(retry);
      }

      this.prevBtn.disabled = this.index === 0;
      this.nextBtn.disabled = this.index >= list.length - 1;
      this.gradeBtn.disabled = this.revealed;
      this.gradeBtn.textContent = this.revealed ? '採点済み' : '採点する';
      this.bodyEl.scrollTop = 0;
    }
  }

  return { QuizApp };
})();
