"use strict";

const { units, chapters, papers } = window.lunyuBank;
const entries = new Map(chapters.flatMap(chapter =>
  chapter.forms.map(form => [form.id, { ...form, chapter }])
));
const byId = id => document.getElementById(id);
const paper = byId("paper");
const pool = byId("pool");
const questionsPane = byId("questions-pane");
const questions = byId("questions");
const options = byId("options");
const quickJump = byId("quick-jump");
const dialog = byId("confirm");
const paperPicker = byId("paper-picker");
const unitPicker = byId("unit-picker");
const reviewPicker = byId("review-picker");
const review = byId("review");
const reviewList = byId("review-list");
const coverReview = byId("cover-review");
const storageKey = "lunyu-matching-v1";
const splitView = window.matchMedia("(orientation: landscape) and (min-width: 500px) and (max-height: 600px)");
const defaultState = { mode: "review", reviewUnit: 0, memorized: {}, paper: 1, unit: 1, attempts: {}, seen: {}, wrong: {} };

function loadProgress() {
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey));
    if (!saved) return { ...defaultState };
    if (saved.paper === undefined && saved.attempts?.mock) saved.paper = 0;
    return { ...defaultState, ...saved };
  } catch {
    return { ...defaultState };
  }
}

const progress = loadProgress();
let pendingAction;
let reviewCovered = false;

function saveProgress() {
  try { localStorage.setItem(storageKey, JSON.stringify(progress)); } catch {
    // The current worksheet still works if the browser disables local storage.
  }
}

function shuffle(items) {
  const copy = [...items];
  for (let index = copy.length - 1; index > 0; index--) {
    const other = Math.floor(Math.random() * (index + 1));
    [copy[index], copy[other]] = [copy[other], copy[index]];
  }
  return copy;
}

function practiceKey() {
  if (progress.mode === "unit") return "unit-" + progress.unit;
  if (progress.mode === "mock" && progress.paper) return "paper-" + progress.paper;
  return progress.mode;
}

function attempt() {
  return progress.attempts[practiceKey()];
}

function wrongEntries() {
  return Object.keys(progress.wrong).filter(id => entries.has(id))
    .sort((left, right) => progress.wrong[right] - progress.wrong[left]);
}

function leastSeen(records) {
  return shuffle(records).sort((a, b) => (progress.seen[a.chapter] || 0) - (progress.seen[b.chapter] || 0));
}

function makeRound({ changeBlank = false } = {}) {
  const previous = attempt()?.questionIds ?? [];
  let questionIds;
  const targets = {};

  const fixedPaper = progress.mode === "mock" && papers[progress.paper - 1];
  if (fixedPaper) {
    questionIds = fixedPaper;
  } else if (progress.mode === "wrong") {
    const chosen = new Set();
    questionIds = [];
    for (const id of wrongEntries()) {
      const { chapter } = entries.get(id);
      if (chosen.has(chapter.chapter)) continue;
      chosen.add(chapter.chapter);
      const alternatives = chapter.forms.filter(form => form.id !== id);
      const selected = changeBlank ? shuffle(alternatives)[0].id : id;
      questionIds.push(selected);
      targets[selected] = id;
      if (questionIds.length === 20) break;
    }
  } else {
    let records = chapters.filter(chapter => progress.mode === "mock" || chapter.unit === progress.unit);
    if (progress.mode === "mock") {
      const anchor = units.map((_, index) => leastSeen(records.filter(chapter => chapter.unit === index + 1))[0]);
      const remaining = leastSeen(records.filter(chapter => !anchor.includes(chapter)));
      records = [...anchor, ...remaining.slice(0, 20 - anchor.length)];
    }
    questionIds = records.map(chapter => {
      const alternatives = chapter.forms.filter(form => !previous.includes(form.id));
      return shuffle(alternatives.length ? alternatives : chapter.forms)[0].id;
    });
  }

  if (!fixedPaper) questionIds = shuffle(questionIds);
  progress.attempts[practiceKey()] = {
    questionIds, targets, optionIds: shuffle(questionIds), answers: {},
    active: questionIds[0] ?? null, finished: false,
  };
  saveProgress();
}

function letter(round, id) {
  return String.fromCharCode(65 + round.optionIds.indexOf(id));
}

function element(tag, classes, text) {
  const node = document.createElement(tag);
  if (classes) node.className = classes;
  if (text !== undefined) node.textContent = text;
  return node;
}

function button(classes, text, action, value) {
  const node = element("button", classes, text);
  node.type = "button";
  node.dataset.action = action;
  if (value !== undefined) node.dataset.value = value;
  return node;
}

["随机组卷", ...papers.map((_, index) => "第 " + (index + 1) + " 套")].forEach((name, index) => {
  const option = element("option", null, name);
  option.value = index;
  option.dataset.label = name;
  paperPicker.append(option);
});

units.forEach((name, index) => {
  const option = element("option", null, "第" + "一二三四五六七八九"[index] + "单元　" + name);
  option.value = index + 1;
  reviewPicker.append(option.cloneNode(true));
  unitPicker.append(option);
});

function reviewChapters() {
  return progress.reviewUnit ? chapters.filter(item => item.unit === progress.reviewUnit) : chapters;
}

function updateReviewCount(list = reviewChapters()) {
  const learned = list.filter(item => progress.memorized[item.chapter]).length;
  byId("review-count").textContent = "已背 " + learned + " / " + list.length + " 条";
}

function reviewChapter(item) {
  const row = element("li", "review-entry");
  const heading = element("div", "review-entry-head");
  const title = element("h3", "review-entry-title");
  title.append(element("span", "review-chapter", item.chapter), document.createTextNode(item.title));
  const label = element("label", "review-check", "已背");
  const check = element("input");
  check.type = "checkbox";
  check.checked = Boolean(progress.memorized[item.chapter]);
  check.setAttribute("aria-label", "标记已背 " + item.chapter + " " + item.title);
  check.addEventListener("change", () => {
    if (check.checked) progress.memorized[item.chapter] = true;
    else delete progress.memorized[item.chapter];
    saveProgress();
    updateReviewCount();
  });
  label.prepend(check);
  heading.append(title, label);

  const original = element("p", "review-original", item.original);
  original.hidden = reviewCovered;
  row.append(heading);
  if (reviewCovered) {
    const reveal = button("text-button", "显示原文", "reveal", item.chapter);
    reveal.setAttribute("aria-expanded", "false");
    reveal.setAttribute("aria-label", "显示 " + item.chapter + " 原文");
    reveal.addEventListener("click", () => {
      original.hidden = !original.hidden;
      reveal.textContent = original.hidden ? "显示原文" : "遮住原文";
      reveal.setAttribute("aria-expanded", String(!original.hidden));
      reveal.setAttribute("aria-label", reveal.textContent + " " + item.chapter);
    });
    row.append(reveal);
  }
  row.append(original);
  return row;
}

function renderReview() {
  const list = reviewChapters();
  reviewPicker.value = progress.reviewUnit;
  coverReview.textContent = reviewCovered ? "显示全部原文" : "遮住原文";
  coverReview.setAttribute("aria-pressed", String(reviewCovered));
  byId("review-practice").textContent = progress.reviewUnit ? "练本单元" : "开始模拟";
  updateReviewCount(list);
  const unitNumbers = [...new Set(list.map(item => item.unit))];
  reviewList.replaceChildren(...unitNumbers.map(unit => {
    const group = element("section", "review-group");
    const groupHeader = element("header", "review-group-head");
    const practice = button("text-button", "练本单元", "practice-unit", unit);
    practice.setAttribute("aria-label", "练习" + units[unit - 1]);
    groupHeader.append(element("h2", null, "第" + "一二三四五六七八九"[unit - 1] + "单元 · " + units[unit - 1]), practice);
    const rows = element("ol", "review-entries");
    rows.append(...list.filter(item => item.unit === unit).map(reviewChapter));
    group.append(groupHeader, rows);
    return group;
  }));
}

function correctCount(round) {
  return round.questionIds.filter(id => round.answers[id] === id).length;
}

function updateQuickJump(round) {
  quickJump.textContent = round.finished ? "看得分" : splitView.matches ? "回到当前题" : "到选项区";
  quickJump.disabled = splitView.matches && !round.finished && !round.active;
}

function render() {
  const reviewing = progress.mode === "review";
  document.querySelectorAll("[data-mode]").forEach(control => {
    control.setAttribute("aria-pressed", control.dataset.mode === progress.mode);
  });
  byId("mistake-count").textContent = wrongEntries().length || "";
  byId("paper-control").hidden = progress.mode !== "mock";
  byId("unit-control").hidden = progress.mode !== "unit";
  byId("review-control").hidden = !reviewing;
  paper.hidden = reviewing;
  review.hidden = !reviewing;
  if (reviewing) {
    byId("action-bar").hidden = true;
    renderReview();
    return;
  }
  const round = attempt();
  const total = round.questionIds.length;
  const completed = Object.keys(round.answers).length;
  const activeIndex = round.questionIds.indexOf(round.active);
  const unitLabel = units[progress.unit - 1];

  for (const option of paperPicker.options) {
    const index = Number(option.value);
    const saved = progress.attempts[index ? "paper-" + index : "mock"];
    let status = "";
    if (saved?.finished) status = " · " + correctCount(saved) + " / 20 分";
    else if (saved && Object.keys(saved.answers).length) status = " · 进行中";
    option.textContent = option.dataset.label + status;
  }
  paperPicker.value = progress.paper;
  unitPicker.value = progress.unit;
  byId("paper-body").hidden = !total;
  byId("action-bar").hidden = !total;
  const mockTitle = progress.paper ? "期末模拟卷 · 第 " + progress.paper + " 套" : "期末模拟卷 · 随机";
  byId("paper-title").textContent = { mock: mockTitle, unit: unitLabel + "单元练习", wrong: "错题重练" }[progress.mode];
  byId("paper-instructions").textContent = total
    ? "从后面的共用选项中选词填空。每个选项限用一次。"
    : "交卷后，答错和未作答的原句会收录到这里。";
  byId("paper-facts").hidden = !total;
  byId("paper-facts").textContent = total + " 空 · 每空 1 分";
  byId("pool-instructions").textContent = round.finished
    ? "每个选项旁边标有你填入的题号。"
    : "点击选项，将它填入当前选中的空格。";
  byId("pool-count").textContent = "已用 " + completed + " / " + total;
  const currentItem = !round.finished && activeIndex >= 0 ? entries.get(round.active) : null;
  byId("pool-current").hidden = !currentItem;
  if (currentItem) {
    byId("pool-active-label").textContent = "正在填写第 " + (activeIndex + 1) + " 空";
    byId("pool-active-stem").textContent = currentItem.before + "（　　）" + currentItem.after;
  }
  byId("progress").textContent = "已答 " + completed + " / " + total;
  byId("active-caption").textContent = activeIndex < 0 ? "可点空格改答" : "第 " + (activeIndex + 1) + " 空";
  byId("active-caption").hidden = round.finished;
  updateQuickJump(round);
  const repeatLabel = progress.mode === "mock" ? (progress.paper ? "重做本套" : "再组一套") : "再练一组";
  byId("submit").textContent = round.finished ? repeatLabel : "交卷";
  renderResult(round);
  questions.replaceChildren(...round.questionIds.map((id, index) => renderQuestion(round, id, index)));
  options.replaceChildren(...round.optionIds.map(id => renderOption(round, id)));
}

function renderResult(round) {
  const result = byId("result");
  result.hidden = !round.finished && round.questionIds.length > 0;
  result.replaceChildren();

  if (!round.questionIds.length) {
    result.append(element("h2", null, "暂无错题"), button("secondary", "去做模拟卷", "mock"));
    return;
  }
  if (!round.finished) return;

  const correct = correctCount(round);
  const mistakes = round.questionIds.length - correct;
  const score = element("h2", null, "得分 " + correct + " / " + round.questionIds.length);
  score.tabIndex = -1;
  result.append(
    score,
    element("p", null, mistakes ? "错题和未答题已收录。下方可核对每空和对应原文。" : "全部答对。下方可核对每空和对应原文。"),
  );
  const actions = element("div", "result-actions");
  if (progress.mode === "mock" && progress.paper > 0 && progress.paper < papers.length) {
    actions.append(button("primary", "做下一套", "next-paper"));
  }
  if (wrongEntries().length) {
    actions.append(button("secondary", "重做错题", "wrong"), button("secondary", "换个位置挖空", "change-blank"));
  }
  if (actions.childElementCount) result.append(actions);
}

function renderQuestion(round, id, index) {
  const item = entries.get(id);
  const answerId = round.answers[id];
  const correct = answerId === id;
  const showFeedback = round.finished || (progress.mode === "unit" && answerId);
  const row = element("li", "question-row");
  row.id = "question-" + (index + 1);
  row.append(element("span", "question-number", index + 1 + "."));
  const content = element("div");
  const text = element("div", "question-text");
  const blank = button("blank", answerId ? "" : "（　　）", "blank", id);
  blank.setAttribute("aria-pressed", !round.finished && round.active === id);
  blank.setAttribute("aria-label", "第 " + (index + 1) + " 空" + (answerId ? "，已填 " + entries.get(answerId).answer : "，未填"));
  blank.disabled = round.finished;
  if (answerId) {
    blank.classList.add("filled");
    blank.append(element("span", "blank-key", letter(round, answerId)), document.createTextNode(entries.get(answerId).answer));
  }
  if (showFeedback) blank.classList.add(correct ? "correct" : "incorrect");
  text.append(item.before, blank, item.after);
  if (answerId && !round.finished) {
    const clear = button("clear", "清除", "clear", id);
    clear.setAttribute("aria-label", "清除第 " + (index + 1) + " 空");
    text.append(clear);
  }
  content.append(text);
  if (showFeedback) {
    const feedback = element("p", "feedback" + (correct ? "" : " incorrect"));
    const label = correct ? "答对" : answerId ? "答错" : "未作答";
    feedback.append(element("strong", null, label + "　" + letter(round, id) + "　" + item.answer),
      element("span", "original", units[item.chapter.unit - 1] + " " + item.chapter.chapter + "　" + item.chapter.original));
    content.append(feedback);
  }
  row.append(content);
  return row;
}

function renderOption(round, id) {
  const assigned = round.questionIds.findIndex(questionId => round.answers[questionId] === id);
  const option = button("option", null, "option", id);
  option.disabled = round.finished || assigned >= 0;
  option.append(element("span", "option-key", letter(round, id)), element("span", "option-text", entries.get(id).answer));
  if (assigned >= 0) option.append(element("span", "option-use", "第 " + (assigned + 1) + " 空"));
  return option;
}

function announce(text) {
  byId("announcement").textContent = text;
}

function scrollToPool() {
  pool.scrollIntoView({ block: "start" });
  pool.focus({ preventScroll: true });
}

function currentBlank() {
  const round = attempt();
  const index = round.questionIds.indexOf(round.active);
  return index < 0 ? null : byId("question-" + (index + 1))?.querySelector(".blank");
}

function revealCurrentBlank({ focus = false } = {}) {
  const blank = currentBlank();
  blank?.scrollIntoView({ block: "nearest", inline: "nearest" });
  if (focus) blank?.focus({ preventScroll: true });
}

function resetPanelScroll() {
  questionsPane.scrollTop = 0;
  pool.scrollTop = 0;
  if (!splitView.matches) paper.scrollIntoView({ block: "start" });
}

function selectBlank(id, { jump = false } = {}) {
  const round = attempt();
  if (round.finished) return;
  round.active = id;
  saveProgress();
  render();
  announce("正在填写第 " + (round.questionIds.indexOf(id) + 1) + " 空");
  if (jump && !splitView.matches) scrollToPool();
  if (splitView.matches) currentBlank()?.focus({ preventScroll: true });
}

function placeAnswer(id) {
  const round = attempt();
  if (round.finished || Object.values(round.answers).includes(id)) return;
  if (!round.active) {
    round.active = round.questionIds.find(questionId => !round.answers[questionId]);
    if (!round.active) {
      announce("所有空已填完。点任意空格可改答。");
      return;
    }
  }
  const chosen = round.active;
  const index = round.questionIds.indexOf(chosen);
  round.answers[chosen] = id;
  round.active = [...round.questionIds.slice(index + 1), ...round.questionIds.slice(0, index)]
    .find(questionId => !round.answers[questionId]) ?? null;
  saveProgress();
  render();
  const spoken = "第 " + (index + 1) + " 空已填 " + entries.get(id).answer;
  announce(progress.mode === "unit" ? spoken + (chosen === id ? "，答对" : "，答错") : spoken);
  if (splitView.matches) revealCurrentBlank();
  const optionButtons = [...options.querySelectorAll(".option")];
  const picked = round.optionIds.indexOf(id);
  const next = optionButtons.slice(picked + 1).find(control => !control.disabled)
    ?? optionButtons.find(control => !control.disabled);
  next?.focus({ preventScroll: true });
}

function clearAnswer(id) {
  delete attempt().answers[id];
  selectBlank(id);
  const index = attempt().questionIds.indexOf(id) + 1;
  questions.querySelector("#question-" + index + " .blank").focus({ preventScroll: true });
}

function confirmAction(message, action) {
  pendingAction = action;
  byId("confirm-message").textContent = message;
  dialog.returnValue = "";
  dialog.showModal();
}

dialog.addEventListener("close", () => {
  const action = pendingAction;
  pendingAction = null;
  if (dialog.returnValue === "confirm") action?.();
});

function grade() {
  const round = attempt();
  round.finished = true;
  for (const id of round.questionIds) {
    if (progress.mode === "mock") {
      const chapter = entries.get(id).chapter.chapter;
      progress.seen[chapter] = (progress.seen[chapter] || 0) + 1;
    }
    if (round.answers[id] === id) {
      delete progress.wrong[id];
      if (round.targets[id]) delete progress.wrong[round.targets[id]];
    } else {
      progress.wrong[id] = Date.now();
    }
  }
  saveProgress();
  render();
  resetPanelScroll();
  announce(byId("result").textContent);
}

function nextRound() {
  makeRound();
  render();
  resetPanelScroll();
}

function switchMode(mode, { fresh = false, changeBlank = false } = {}) {
  progress.mode = mode;
  const current = attempt();
  if (mode !== "review" && (
    fresh || !current || (mode === "wrong" && !current.questionIds.length && wrongEntries().length)
  )) makeRound({ changeBlank });
  saveProgress();
  render();
  questionsPane.scrollTop = 0;
  pool.scrollTop = 0;
  review.scrollTop = 0;
  window.scrollTo(0, 0);
}

document.querySelector(".mode-picker").addEventListener("click", event => {
  const mode = event.target.closest("[data-mode]")?.dataset.mode;
  if (mode && mode !== progress.mode) switchMode(mode);
});
paperPicker.addEventListener("change", () => {
  progress.paper = Number(paperPicker.value);
  switchMode("mock");
});
unitPicker.addEventListener("change", () => {
  progress.unit = Number(unitPicker.value);
  switchMode("unit");
});
reviewPicker.addEventListener("change", () => {
  progress.reviewUnit = Number(reviewPicker.value);
  switchMode("review");
});
coverReview.addEventListener("click", () => {
  reviewCovered = !reviewCovered;
  renderReview();
});
function practiceReviewUnit(unit) {
  progress.unit = unit;
  switchMode("unit");
}
byId("review-practice").addEventListener("click", () => {
  if (progress.reviewUnit) practiceReviewUnit(progress.reviewUnit);
  else switchMode("mock");
});
reviewList.addEventListener("click", event => {
  const target = event.target.closest("[data-action='practice-unit']");
  if (target) practiceReviewUnit(Number(target.dataset.value));
});

paper.addEventListener("click", event => {
  const control = event.target.closest("[data-action]");
  if (!control) return;
  const { action, value } = control.dataset;
  if (action === "blank") selectBlank(value, { jump: true });
  if (action === "pool") scrollToPool();
  if (action === "active-question") revealCurrentBlank({ focus: true });
  if (action === "clear") clearAnswer(value);
  if (action === "option") placeAnswer(value);
  if (action === "mock") switchMode("mock");
  if (action === "next-paper") {
    progress.paper++;
    switchMode("mock");
  }
  if (action === "wrong") switchMode("wrong", { fresh: true });
  if (action === "change-blank") switchMode("wrong", { fresh: true, changeBlank: true });
});

quickJump.addEventListener("click", () => {
  if (attempt().finished) {
    if (splitView.matches) byId("result").querySelector("h2").focus();
    else paper.scrollIntoView({ block: "start" });
  } else if (splitView.matches) revealCurrentBlank({ focus: true });
  else scrollToPool();
});

splitView.addEventListener("change", () => {
  if (progress.mode === "review") return;
  updateQuickJump(attempt());
  if (splitView.matches && !attempt().finished) revealCurrentBlank();
});

byId("submit").addEventListener("click", () => {
  const round = attempt();
  if (round.finished) {
    nextRound();
    return;
  }
  const left = round.questionIds.length - Object.keys(round.answers).length;
  if (left) confirmAction("还有 " + left + " 空没填，交卷后按 0 分计。确定交卷吗？", grade);
  else grade();
});

if (progress.mode !== "review" && !attempt()) makeRound();
render();
