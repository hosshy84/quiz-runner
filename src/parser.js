/**
 * 問題集ページのDOMから問題データを抽出する。
 *
 * sakitoo.com の問題集記事には2つのマークアップ形式が存在する:
 *
 *  形式A (ol形式): PCD / PCA / PDE / Java SE Bronze など
 *    <div class="wp-block-group has-background">
 *      <p><strong>問1．</strong>設問文</p>
 *      <ol style="list-style-type:upper-alpha"><li>選択肢A</li>...</ol>
 *    </div>
 *    <details><summary>解答・解説</summary><p><strong>正解：B</strong><br>解説</p></details>
 *
 *  形式B (インライン形式): PCDE / PCSE / PMLE / SecOps / CLCOR など
 *    <div style="background:#EFF8FF;...">
 *      <p>問題1</p>
 *      <p>設問文</p>
 *      <p>A. 選択肢<br>B. 選択肢<br>C. 選択肢<br>D. 選択肢</p>
 *    </div>
 *    <details><summary>✅ 解答・解説を見る</summary><p><strong>正解: A</strong></p><p>解説</p></details>
 *
 * どちらも「問題ブロック div の直後に details が続く」という構造は共通なので、
 * details を起点に直前の div を問題ブロックとみなす方式で両対応する。
 */

const QuizParser = (() => {
  const LETTERS = ['A', 'B', 'C', 'D', 'E', 'F'];

  /** 全角英字を半角に正規化する */
  function toHalfWidthLetter(ch) {
    const code = ch.charCodeAt(0);
    // Ａ(0xFF21)〜Ｚ(0xFF3A) / ａ(0xFF41)〜ｚ(0xFF5A)
    if (code >= 0xff21 && code <= 0xff3a) return String.fromCharCode(code - 0xfee0);
    if (code >= 0xff41 && code <= 0xff5a) return String.fromCharCode(code - 0xfee0).toUpperCase();
    return ch.toUpperCase();
  }

  function normalizeText(s) {
    return (s || '').replace(/ /g, ' ').replace(/\s+/g, ' ').trim();
  }

  /**
   * details 要素から正解letterと解説を取り出す。
   * 「正解：D・B」のように誤って2文字書かれている記事があるが、
   * 解説本文を読む限り先頭の1文字が正解なので先頭のみ採用する。
   */
  function parseAnswer(details) {
    const text = details.textContent || '';
    const m = text.match(/正解\s*[：:]\s*([A-Za-zＡ-Ｚａ-ｚ])/);
    if (!m) return null;
    const letter = toHalfWidthLetter(m[1]);
    if (!LETTERS.includes(letter)) return null;

    // 解説文: summary を除いた残りのテキストから「正解：X」の行を取り除く
    const clone = details.cloneNode(true);
    const summary = clone.querySelector('summary');
    if (summary) summary.remove();
    let explanation = normalizeText(clone.textContent);
    explanation = explanation.replace(/^正解\s*[：:]\s*[A-Za-zＡ-Ｚａ-ｚ]([・,、]\s*[A-Za-zＡ-Ｚａ-ｚ])?\s*/, '');

    return { letter, explanation };
  }

  /** 形式A: <ol> から選択肢を取り出す */
  function parseChoicesFromOl(block) {
    const ol = block.querySelector('ol');
    if (!ol) return null;
    const items = [...ol.querySelectorAll(':scope > li')];
    if (items.length < 2) return null;
    return items.map((li, i) => ({
      letter: LETTERS[i],
      text: normalizeText(li.textContent),
    }));
  }

  /**
   * 形式B: 「A. 〜<br>B. 〜」形式のテキストから選択肢を取り出す。
   * <br> を改行に変換してから行頭のラベルで分割する。
   */
  function parseChoicesFromInline(block) {
    const clone = block.cloneNode(true);
    clone.querySelectorAll('br').forEach((br) => br.replaceWith('\n'));
    const lines = (clone.textContent || '')
      .split('\n')
      .map((l) => l.replace(/ /g, ' ').trim())
      .filter(Boolean);

    const choices = [];
    for (const line of lines) {
      const m = line.match(/^([A-Za-zＡ-Ｚａ-ｚ])\s*[.．、:：)）]\s*(.+)$/);
      if (!m) continue;
      const letter = toHalfWidthLetter(m[1]);
      // 期待する順番 (A,B,C,...) で並んでいるものだけを選択肢として採用する
      if (letter !== LETTERS[choices.length]) continue;
      choices.push({ letter, text: normalizeText(m[2]) });
    }
    return choices.length >= 2 ? choices : null;
  }

  /**
   * 設問文の先頭にある問題番号を取り除く。
   * 番号はモーダル側でバッジとして別途表示するため、本文には残さない。
   *
   * 「1.」のような数字のみの接頭辞は、その問題の番号と一致する場合だけ取り除く。
   * （本文が偶然数字で始まるケースを誤って削らないようにするため）
   */
  function stripNumberPrefix(text, number) {
    const stripped = text.replace(/^問\s*題?\s*\d+\s*[．.、:：)）]?\s*/, '');
    if (stripped !== text) return stripped;

    const m = text.match(/^(\d+)\s*[.．、:：)）]\s*/);
    if (m && number != null && parseInt(m[1], 10) === number) {
      return text.slice(m[0].length);
    }
    return text;
  }

  /** 問題ブロックから設問文を取り出す */
  function parseQuestionText(block, choices, isOlFormat, number) {
    if (isOlFormat) {
      // ol より前にあるテキストが設問文
      const parts = [];
      const inner = block.querySelector('.wp-block-group__inner-container') || block;
      for (const child of inner.children) {
        if (child.tagName === 'OL' || child.tagName === 'UL') break;
        parts.push(child.textContent);
      }
      return stripNumberPrefix(normalizeText(parts.join(' ')), number);
    }

    // 形式B: 選択肢行を除いたテキストが設問文
    const clone = block.cloneNode(true);
    clone.querySelectorAll('br').forEach((br) => br.replaceWith('\n'));
    const choiceTexts = new Set(choices.map((c) => c.text));
    const lines = (clone.textContent || '')
      .split('\n')
      .map((l) => normalizeText(l))
      .filter(Boolean)
      .filter((line) => {
        const m = line.match(/^([A-Za-zＡ-Ｚａ-ｚ])\s*[.．、:：)）]\s*(.+)$/);
        if (m && choiceTexts.has(normalizeText(m[2]))) return false;
        return true;
      });
    return stripNumberPrefix(normalizeText(lines.join(' ')), number);
  }

  /** 見出し(h2/h3)を遡ってセクション名を求める */
  function findSection(block) {
    let el = block;
    while (el) {
      el = el.previousElementSibling;
      if (!el) break;
      if (/^H[23]$/.test(el.tagName)) {
        return normalizeText(el.textContent);
      }
    }
    return '';
  }

  /**
   * 問題番号を設問文の先頭から取り出す。
   * 「問1．」「問題1」形式のほか、Java SE Bronze のように「1.」だけの形式もある。
   */
  function parseNumber(block, fallbackIndex) {
    const text = normalizeText(block.textContent);
    const m = text.match(/^問\s*題?\s*(\d+)/) || text.match(/^(\d+)\s*[.．、]/);
    return m ? parseInt(m[1], 10) : fallbackIndex + 1;
  }

  /**
   * ページ全体を解析して問題配列を返す。
   * @returns {{questions: Array, title: string}}
   */
  function parsePage(doc = document) {
    const root = doc.querySelector('.post_content') || doc.querySelector('article') || doc.body;
    const questions = [];

    const detailsList = [...root.querySelectorAll('details')];
    detailsList.forEach((details, idx) => {
      const answer = parseAnswer(details);
      if (!answer) return;

      // 直前の要素が問題ブロック
      const block = details.previousElementSibling;
      if (!block || block.tagName !== 'DIV') return;

      const olChoices = parseChoicesFromOl(block);
      const isOlFormat = !!olChoices;
      const choices = olChoices || parseChoicesFromInline(block);
      if (!choices) return;

      // 正解letterが選択肢の範囲内にあることを確認する
      if (!choices.some((c) => c.letter === answer.letter)) return;

      const number = parseNumber(block, idx);
      const text = parseQuestionText(block, choices, isOlFormat, number);
      if (!text) return;

      questions.push({
        id: `q${number}_${idx}`,
        number,
        section: findSection(block),
        text,
        choices,
        answer: answer.letter,
        explanation: answer.explanation,
      });
    });

    const titleEl = doc.querySelector('h1');
    const title = normalizeText(titleEl ? titleEl.textContent : doc.title);

    return { questions, title };
  }

  return { parsePage, parseAnswer, parseChoicesFromInline, parseChoicesFromOl };
})();

if (typeof module !== 'undefined' && module.exports) {
  module.exports = QuizParser;
}
