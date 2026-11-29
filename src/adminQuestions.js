export const blankQuestion = () => ({
  text: '', options: ['', '', '', ''], correctIndex: null,
});

export function readQuestions(json) {
  let items;
  try { items = JSON.parse(json.trim()); }
  catch { throw Error('Check the JSON syntax. The question list must be an array.'); }
  if (!Array.isArray(items) || items.length > 100) throw Error('Use a JSON array with up to 100 questions.');
  return items.map((q, i) => {
    const label = 'Question ' + (i + 1);
    if (typeof q?.text !== 'string') throw Error(label + ' needs a text field.');
    if (!Array.isArray(q.options) || q.options.length < 2 || q.options.length > 6 ||
        q.options.some(option => typeof option !== 'string')) throw Error(label + ' needs 2–6 text options.');
    if (q.correctIndex != null && (!Number.isInteger(q.correctIndex) || q.correctIndex < 0 || q.correctIndex >= q.options.length))
      throw Error(label + ' has an invalid correctIndex. Use 0 for the first answer.');
    return {text: q.text, options: q.options, correctIndex: q.correctIndex ?? null};
  });
}

export function readyQuestions(items) {
  if (!items.length || items.length > 100) throw Error('Add between 1 and 100 questions.');
  return items.map(({text, options, correctIndex}, i) => {
    const label = 'Question ' + (i + 1);
    if (!text.trim() || text.trim().length > 1200) throw Error(label + ' needs a prompt of 1–1,200 characters.');
    const answers = options.map(option => option.trim());
    const invalid = answers.findIndex(option => !option || option.length > 300);
    if (invalid !== -1) throw Error(label + ', option ' + String.fromCharCode(65 + invalid) + ' needs 1–300 characters.');
    if (!Number.isInteger(correctIndex) || correctIndex < 0 || correctIndex >= answers.length)
      throw Error('Select the correct answer for question ' + (i + 1) + '.');
    return {text: text.trim(), options: answers, correctIndex};
  });
}
