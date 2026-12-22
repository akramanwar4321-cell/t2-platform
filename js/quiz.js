/* =========================================================
   js/quiz.js — محرك الاختبارات التفاعلية، دفتر الأخطاء، وجلسة 15 دقيقة (v1.0.2)
   معزول تحت window.T2_QUIZ ويعتمد على window.T2_UTILS
   ========================================================= */
window.T2_QUIZ = (function () {
  "use strict";

  const U = window.T2_UTILS;
  const $ = (id) => document.getElementById(id);

  let host = null; // { getState, persist, toast, onStudyActivity, openReport, getActiveCourse, getActiveLectureMeta, getActiveLectureData, loadLectureFile, getCatalog, setTab, renderSaved, renderPortalStats }
  let quizList = [];
  let quizIndex = 0;
  let quizAnswers = {};
  let quizMode = "lecture"; // "lecture" | "course" | "mistakes"
  let quizTitleLabel = "";
  let timerEnabled = false;
  let timerSeconds = 0;
  let timerInterval = null;

  // حالة جلسة 15 دقيقة
  let quickState = null;

  function init(hostApi) {
    host = hostApi;
    bindEvents();
  }

  function features() {
    return (window.T2_CONFIG && window.T2_CONFIG.features) || {};
  }

  function stopTimer() {
    if (timerInterval) {
      clearInterval(timerInterval);
      timerInterval = null;
    }
  }

  function startTimer() {
    stopTimer();
    if (!timerEnabled) return;
    timerInterval = setInterval(() => {
      timerSeconds++;
      renderTimerPill();
    }, 1000);
  }

  function renderTimerPill() {
    const pill = $("t2-q-timer-pill");
    const btn = $("t2-q-timer-toggle");
    if (!pill || !btn) return;
    btn.textContent = timerEnabled ? "مؤقت: نشط" : "مؤقت: إيقاف";
    btn.classList.toggle("is-active", timerEnabled);
    pill.style.display = timerEnabled ? "inline-flex" : "none";
    const mm = String(Math.floor(timerSeconds / 60)).padStart(2, "0");
    const ss = String(timerSeconds % 60).padStart(2, "0");
    pill.textContent = mm + ":" + ss;
  }

  function reset() {
    stopTimer();
    quizList = [];
    quizIndex = 0;
    quizAnswers = {};
    quizMode = "lecture";
    quizTitleLabel = "";
    timerSeconds = 0;
    if ($("t2-quiz-resume-bar")) $("t2-quiz-resume-bar").style.display = "none";
    if ($("t2-q-mode-pill")) $("t2-q-mode-pill").style.display = "none";
    if ($("t2-q-text")) $("t2-q-text").textContent = "اختر محاضرة تحتوي على أسئلة للبدء.";
    if ($("t2-q-opts")) $("t2-q-opts").innerHTML = "";
    if ($("t2-q-exp")) $("t2-q-exp").style.display = "none";
    if ($("t2-q-summary")) $("t2-q-summary").style.display = "none";
    if ($("t2-q-body")) $("t2-q-body").style.display = "block";
    if ($("t2-q-num")) $("t2-q-num").textContent = "سؤال 0 من 0";
    if ($("t2-q-score")) $("t2-q-score").textContent = "النتيجة: 0";
    if ($("t2-q-bar")) $("t2-q-bar").style.width = "0%";
  }

  function buildPreparedQuestions(rawList) {
    const state = host.getState();
    const doShuffle = Boolean(features().shuffleQuiz && state.shuffleQuiz);
    const limit = Number($("t2-q-limit") ? $("t2-q-limit").value : 0) || 0;
    let items = (rawList || []).filter((q) => q && q.q && Array.isArray(q.options) && q.options.length >= 2);
    if (doShuffle) items = U.shuffleArray(items);
    if (limit > 0 && items.length > limit) items = items.slice(0, limit);

    return items.map((q) => {
      const indexed = q.options.map((opt, idx) => ({ text: opt, isRight: idx === q.answer }));
      const finalOpts = doShuffle ? U.shuffleArray(indexed) : indexed;
      return {
        id: q.id || ("q-" + Math.random().toString(36).slice(2, 8)),
        q: q.q,
        options: finalOpts.map((o) => o.text),
        answer: Math.max(0, finalOpts.findIndex((o) => o.isRight)),
        explain: q.explain || "",
        courseId: q.courseId || (host.getActiveCourse() ? host.getActiveCourse().id : ""),
        courseTitle: q.courseTitle || (host.getActiveCourse() ? host.getActiveCourse().title : ""),
        lectureId: q.lectureId || (host.getActiveLectureMeta() ? host.getActiveLectureMeta().id : ""),
        lectureTitle: q.lectureTitle || (host.getActiveLectureMeta() ? host.getActiveLectureMeta().title : "")
      };
    });
  }

  function setupLectureQuiz(checkSavedSession) {
    const lecData = host.getActiveLectureData();
    const lecMeta = host.getActiveLectureMeta();
    if (!lecData || !lecMeta) {
      reset();
      return;
    }
    quizMode = "lecture";
    quizTitleLabel = lecData.title || lecMeta.title;
    quizList = buildPreparedQuestions(lecData.questions || []);
    quizIndex = 0;
    quizAnswers = {};
    timerSeconds = 0;
    stopTimer();
    if (timerEnabled) startTimer();

    const modePill = $("t2-q-mode-pill");
    if (modePill) modePill.style.display = "none";

    const state = host.getState();
    const saved = state.quizSessions && state.quizSessions[lecMeta.id];
    const bar = $("t2-quiz-resume-bar");

    if (checkSavedSession && saved && Object.keys(saved.answers || {}).length > 0 && quizList.length > 0) {
      const answeredCount = Object.keys(saved.answers).length;
      if ($("t2-quiz-resume-text")) {
        $("t2-quiz-resume-text").textContent = "لديك محاولة محفوظة (" + answeredCount + " من " + quizList.length + " سؤال). هل تريد المتابعة أم البدء من البداية؟";
      }
      if (bar) bar.style.display = "flex";
    } else if (bar) {
      bar.style.display = "none";
    }
    renderQuiz();
  }

  async function startComprehensiveCourseQuiz() {
    if (!features().comprehensiveQuiz) return;
    const course = host.getActiveCourse();
    if (!course || !(course.lectures || []).length) {
      host.toast("افتح مقرراً يحتوي على محاضرات أولاً.");
      return;
    }
    host.toast("جارٍ تجميع أسئلة المقرر...");
    const allQs = [];
    for (const lec of course.lectures) {
      try {
        const data = await host.loadLectureFile(lec.file);
        (data.questions || []).forEach((q) => {
          allQs.push(Object.assign({}, q, {
            courseId: course.id,
            courseTitle: course.title,
            lectureId: lec.id,
            lectureTitle: lec.title
          }));
        });
      } catch (e) {}
    }
    if (!allQs.length) {
      host.toast("لا توجد أسئلة متاحة في هذا المقرر بعد.");
      return;
    }
    quizMode = "course";
    quizTitleLabel = "اختبار شامل: " + course.title;
    quizList = buildPreparedQuestions(allQs);
    quizIndex = 0;
    quizAnswers = {};
    timerSeconds = 0;
    stopTimer();
    if (timerEnabled) startTimer();
    if ($("t2-quiz-resume-bar")) $("t2-quiz-resume-bar").style.display = "none";
    if ($("t2-q-mode-pill")) {
      $("t2-q-mode-pill").textContent = "اختبار شامل للمقرر";
      $("t2-q-mode-pill").style.display = "inline-flex";
    }
    renderQuiz();
    host.setTab("quiz");
  }

  function startMistakesQuiz(courseFilterId) {
    if (!features().mistakesBook) return;
    const state = host.getState();
    const list = (state.mistakes || []).filter((m) => !courseFilterId || courseFilterId === "all" || m.courseId === courseFilterId);
    if (!list.length) {
      host.toast("دفتر الأخطاء فارغ حالياً — أحسنت!");
      return;
    }
    quizMode = "mistakes";
    quizTitleLabel = "مراجعة دفتر الأخطاء";
    quizList = buildPreparedQuestions(list);
    quizIndex = 0;
    quizAnswers = {};
    timerSeconds = 0;
    stopTimer();
    if (timerEnabled) startTimer();
    if ($("t2-quiz-resume-bar")) $("t2-quiz-resume-bar").style.display = "none";
    if ($("t2-q-mode-pill")) {
      $("t2-q-mode-pill").textContent = "مراجعة الأخطاء (" + quizList.length + ")";
      $("t2-q-mode-pill").style.display = "inline-flex";
    }
    renderQuiz();
    host.setTab("quiz");
  }

  function saveCurrentSession() {
    if (quizMode !== "lecture") return;
    const lecMeta = host.getActiveLectureMeta();
    if (!lecMeta) return;
    const state = host.getState();
    if (!state.quizSessions) state.quizSessions = {};
    state.quizSessions[lecMeta.id] = { index: quizIndex, answers: quizAnswers };
    host.persist();
  }

  function recordMistake(q, pickedIdx) {
    if (!features().mistakesBook) return;
    const state = host.getState();
    if (!Array.isArray(state.mistakes)) state.mistakes = [];
    const existingIdx = state.mistakes.findIndex((m) => m.id === q.id);
    const entry = {
      id: q.id,
      q: q.q,
      options: q.options,
      answer: q.answer,
      wrongPick: pickedIdx,
      explain: q.explain || "",
      courseId: q.courseId || "",
      courseTitle: q.courseTitle || "",
      lectureId: q.lectureId || "",
      lectureTitle: q.lectureTitle || "",
      savedAt: U.getLocalDateKey()
    };
    if (existingIdx >= 0) state.mistakes[existingIdx] = entry;
    else state.mistakes.unshift(entry);
    if (state.mistakes.length > 150) state.mistakes = state.mistakes.slice(0, 150);
  }

  function removeMistakeById(qId) {
    const state = host.getState();
    if (!Array.isArray(state.mistakes)) return;
    state.mistakes = state.mistakes.filter((m) => m.id !== qId);
  }

  function renderQuiz() {
    const body = $("t2-q-body");
    const summary = $("t2-q-summary");
    if (!body || !summary) return;

    if (!quizList.length) {
      body.style.display = "block";
      summary.style.display = "none";
      $("t2-q-text").textContent = "لا توجد أسئلة متاحة حالياً في هذا القسم.";
      $("t2-q-opts").innerHTML = "";
      $("t2-q-exp").style.display = "none";
      $("t2-q-num").textContent = "سؤال 0 من 0";
      $("t2-q-score").textContent = "النتيجة: 0";
      $("t2-q-bar").style.width = "0%";
      return;
    }

    const state = host.getState();
    const score = quizList.reduce((acc, q) => acc + (quizAnswers[q.id] === q.answer ? 1 : 0), 0);
    $("t2-q-score").textContent = "النتيجة: " + score + " / " + quizList.length;

    if (quizIndex >= quizList.length) {
      stopTimer();
      body.style.display = "none";
      summary.style.display = "flex";
      $("t2-q-bar").style.width = "100%";
      $("t2-q-num").textContent = "اكتمل الاختبار";

      const pct = Math.round((score / quizList.length) * 100);
      const wrongCount = quizList.length - score;
      const lecMeta = host.getActiveLectureMeta();

      if (quizMode === "lecture" && lecMeta) {
        state.completedQuizzes[lecMeta.id] = pct;
        if (state.quizSessions) delete state.quizSessions[lecMeta.id];
      }
      if (!Array.isArray(state.quizHistory)) state.quizHistory = [];
      state.quizHistory.unshift({
        title: quizTitleLabel || "اختبار",
        score: score,
        total: quizList.length,
        pct: pct,
        date: U.getLocalDateKey(),
        seconds: timerEnabled ? timerSeconds : 0
      });
      if (state.quizHistory.length > 25) state.quizHistory = state.quizHistory.slice(0, 25);
      host.persist();
      host.renderSaved();
      host.renderPortalStats();

      const timeTxt = timerEnabled ? (" • الوقت: " + Math.floor(timerSeconds / 60) + "د " + (timerSeconds % 60) + "ث") : "";
      summary.innerHTML =
        '<div class="t2-pill ' + (pct >= 60 ? "ok" : "amber") + '" style="font-size:13px;">تقرير الاختبار: ' + pct + "%</div>" +
        '<h3 style="font-size:19px;">أجبت إجابة صحيحة على ' + score + " من " + quizList.length + " سؤال</h3>" +
        '<p class="t2-muted">الأخطاء المحفوظة للمراجعة: ' + wrongCount + timeTxt + "</p>" +
        '<div style="display:flex; gap:8px; flex-wrap:wrap; justify-content:center; margin-top:6px;">' +
        '<button class="t2-btn primary" id="t2-q-retry-all">إعادة الاختبار من البداية</button>' +
        (wrongCount > 0 ? '<button class="t2-btn amber" id="t2-q-retry-wrong">إعادة الأخطاء فقط (' + wrongCount + ")</button>" : "") +
        "</div>";

      $("t2-q-retry-all").addEventListener("click", () => {
        quizIndex = 0;
        quizAnswers = {};
        timerSeconds = 0;
        if (timerEnabled) startTimer();
        renderQuiz();
      });
      const rw = $("t2-q-retry-wrong");
      if (rw) {
        rw.addEventListener("click", () => {
          const wrongs = quizList.filter((q) => quizAnswers[q.id] !== q.answer);
          quizList = wrongs;
          quizIndex = 0;
          quizAnswers = {};
          timerSeconds = 0;
          if (timerEnabled) startTimer();
          renderQuiz();
        });
      }
      return;
    }

    body.style.display = "block";
    summary.style.display = "none";

    const q = quizList[quizIndex];
    const picked = quizAnswers[q.id];
    const isAnswered = picked !== undefined;
    const isBookmarked = (state.bookmarkedQs || []).some((b) => b.id === q.id);

    $("t2-q-num").textContent = "سؤال " + (quizIndex + 1) + " من " + quizList.length;
    $("t2-q-bar").style.width = Math.round(((quizIndex + (isAnswered ? 1 : 0)) / quizList.length) * 100) + "%";
    $("t2-q-text").textContent = q.q;
    $("t2-q-bookmark").classList.toggle("is-active", isBookmarked);
    $("t2-q-bookmark").textContent = isBookmarked ? "محفوظ" : "حفظ الصعب";

    const letters = ["أ", "ب", "ج", "د", "هـ"];
    const optsEl = $("t2-q-opts");
    optsEl.innerHTML = "";
    q.options.forEach((opt, i) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "t2-opt";
      if (isAnswered) {
        btn.disabled = true;
        if (i === q.answer) btn.classList.add("is-ok");
        else if (i === picked) btn.classList.add("is-no");
      }
      const badge = document.createElement("span");
      badge.className = "t2-pill";
      badge.textContent = letters[i] || String(i + 1);
      const txt = document.createElement("span");
      txt.textContent = opt;
      btn.appendChild(badge);
      btn.appendChild(txt);
      btn.addEventListener("click", () => answerCurrent(i));
      optsEl.appendChild(btn);
    });

    const expEl = $("t2-q-exp");
    if (isAnswered) {
      expEl.style.display = "block";
      expEl.textContent = (picked === q.answer ? "إجابة صحيحة — " : "إجابة غير صحيحة — ") + (q.explain || "راجع الفقرة المرتبطة في المحاضرة.");
    } else {
      expEl.style.display = "none";
    }

    $("t2-q-prev").disabled = quizIndex === 0;
    $("t2-q-next").textContent = quizIndex === quizList.length - 1 ? "عرض النتيجة" : "السؤال التالي";
  }

  function answerCurrent(optIdx) {
    const q = quizList[quizIndex];
    if (!q || quizAnswers[q.id] !== undefined) return;
    quizAnswers[q.id] = optIdx;
    const state = host.getState();

    if (optIdx === q.answer) {
      if (!state.masteredIds.includes(q.id)) state.masteredIds.push(q.id);
      if (quizMode === "mistakes") removeMistakeById(q.id);
    } else {
      recordMistake(q, optIdx);
    }

    host.onStudyActivity();
    saveCurrentSession();
    host.persist();
    host.renderSaved();
    host.renderPortalStats();
    renderQuiz();
  }

  function handleKeyShortcut(key) {
    if (!quizList.length || quizIndex >= quizList.length) return;
    if (["1", "2", "3", "4"].includes(key)) {
      const idx = Number(key) - 1;
      const q = quizList[quizIndex];
      if (q && idx < q.options.length) answerCurrent(idx);
    } else if (key === "ArrowLeft") {
      if (quizIndex < quizList.length) { quizIndex++; saveCurrentSession(); renderQuiz(); }
    } else if (key === "ArrowRight") {
      if (quizIndex > 0) { quizIndex--; saveCurrentSession(); renderQuiz(); }
    }
  }

  /* ---------- جلسة مذاكرة سريعة (عندي 15 دقيقة) ---------- */
  async function openQuickSession() {
    if (!features().quickSession) return;
    const modal = $("t2-quick-modal");
    const body = $("t2-quick-body");
    if (!modal || !body) return;

    const catalog = host.getCatalog();
    if (!catalog) return;

    // جمع أول محاضرة منشورة (أو آخر محاضرة فتحها الطالب)
    const state = host.getState();
    let targetCourse = catalog.courses.find((c) => c.id === state.lastCourseId && c.status !== "draft")
      || catalog.courses.find((c) => c.status !== "draft" && (c.lectures || []).length > 0);
    if (!targetCourse) {
      host.toast("لا توجد محاضرات منشورة بعد لبدء جلسة سريعة.");
      return;
    }
    const targetLec = (targetCourse.lectures || []).find((l) => l.id === state.lastLectureId) || targetCourse.lectures[0];
    if (!targetLec) return;

    body.innerHTML = '<p class="t2-muted">جارٍ تجهيز جلستك السريعة...</p>';
    modal.classList.add("is-open");

    try {
      const data = await host.loadLectureFile(targetLec.file);
      const starBlocks = (data.blocks || []).filter((b) => b.type === "star");
      const pickBlock = starBlocks[0] || (data.blocks || [])[0] || null;
      const qs = (data.questions || []).slice(0, 4);
      quickState = {
        course: targetCourse,
        lecture: targetLec,
        block: pickBlock,
        questions: qs,
        step: "read", // "read" -> "quiz" -> "retry" -> "done"
        qIdx: 0,
        wrongs: [],
        correctCount: 0
      };
      host.onStudyActivity();
      renderQuickSession();
    } catch (e) {
      body.innerHTML = '<p class="t2-muted">تعذر تحميل بيانات المحاضرة للجلسة السريعة.</p>';
    }
  }

  function renderQuickSession() {
    const body = $("t2-quick-body");
    if (!body || !quickState) return;
    body.innerHTML = "";

    if (quickState.step === "read") {
      const pill = document.createElement("div");
      pill.className = "t2-pill amber";
      pill.textContent = "الخطوة 1 من 3: مراجعة فقرة مركّزة (" + quickState.course.title + ")";
      body.appendChild(pill);

      const box = document.createElement("div");
      box.className = "t2-note star";
      box.style.marginTop = "10px";
      const txt = document.createElement("p");
      txt.textContent = quickState.block ? quickState.block.text : "راجع ملخص المحاضرة ثم انتقل للأسئلة.";
      box.appendChild(txt);
      body.appendChild(box);

      const nextBtn = document.createElement("button");
      nextBtn.className = "t2-btn primary";
      nextBtn.style.width = "100%";
      nextBtn.textContent = quickState.questions.length ? "انتقل للأسئلة السريعة (" + quickState.questions.length + ")" : "إنهاء الجلسة";
      nextBtn.addEventListener("click", () => {
        quickState.step = quickState.questions.length ? "quiz" : "done";
        renderQuickSession();
      });
      body.appendChild(nextBtn);
      return;
    }

    if (quickState.step === "quiz" || quickState.step === "retry") {
      const list = quickState.step === "retry" ? quickState.wrongs : quickState.questions;
      const q = list[quickState.qIdx];
      if (!q) {
        if (quickState.step === "quiz" && quickState.wrongs.length > 0) {
          quickState.step = "retry";
          quickState.qIdx = 0;
          renderQuickSession();
        } else {
          quickState.step = "done";
          renderQuickSession();
        }
        return;
      }

      const pill = document.createElement("div");
      pill.className = "t2-pill " + (quickState.step === "retry" ? "amber" : "violet");
      pill.textContent = (quickState.step === "retry" ? "الخطوة 3 من 3: إعادة الأخطاء" : "الخطوة 2 من 3: اختبار سريع") +
        " (" + (quickState.qIdx + 1) + " / " + list.length + ")";
      body.appendChild(pill);

      const h = document.createElement("h3");
      h.style.margin = "12px 0";
      h.style.fontSize = "15.5px";
      h.textContent = q.q;
      body.appendChild(h);

      const exp = document.createElement("div");
      exp.className = "t2-explain";
      exp.style.display = "none";

      const nextBtn = document.createElement("button");
      nextBtn.className = "t2-btn primary";
      nextBtn.style.marginTop = "10px";
      nextBtn.style.display = "none";
      nextBtn.textContent = "التالي";
      nextBtn.addEventListener("click", () => {
        quickState.qIdx++;
        renderQuickSession();
      });

      const optsWrap = document.createElement("div");
      (q.options || []).forEach((opt, i) => {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "t2-opt";
        b.textContent = opt;
        b.addEventListener("click", () => {
          optsWrap.querySelectorAll("button").forEach((x, idx) => {
            x.disabled = true;
            if (idx === q.answer) x.classList.add("is-ok");
            else if (idx === i) x.classList.add("is-no");
          });
          if (i === q.answer) {
            quickState.correctCount++;
          } else {
            if (quickState.step === "quiz") quickState.wrongs.push(q);
            recordMistake(Object.assign({}, q, {
              courseId: quickState.course.id,
              courseTitle: quickState.course.title,
              lectureId: quickState.lecture.id,
              lectureTitle: quickState.lecture.title
            }), i);
            host.persist();
            host.renderSaved();
            host.renderPortalStats();
          }
          exp.style.display = "block";
          exp.textContent = q.explain || (i === q.answer ? "إجابة صحيحة!" : "راجع الإجابة الصحيحة المحددة بالأخضر.");
          nextBtn.style.display = "inline-flex";
        });
        optsWrap.appendChild(b);
      });

      body.appendChild(optsWrap);
      body.appendChild(exp);
      body.appendChild(nextBtn);
      return;
    }

    // done
    const ok = document.createElement("div");
    ok.className = "t2-summary";
    const badge = document.createElement("span");
    badge.className = "t2-pill ok";
    badge.textContent = "اكتملت الجلسة السريعة";
    const msg = document.createElement("p");
    msg.textContent = "أحسنت! راجعت فقرة أساسية وتدربت على أسئلة المحاضرة وحُفظت أي أخطاء تلقائياً في دفتر الأخطاء.";
    const closeBtn = document.createElement("button");
    closeBtn.className = "t2-btn primary";
    closeBtn.textContent = "إغلاق";
    closeBtn.addEventListener("click", () => $("t2-quick-modal").classList.remove("is-open"));
    ok.appendChild(badge);
    ok.appendChild(msg);
    ok.appendChild(closeBtn);
    body.appendChild(ok);
  }

  function bindEvents() {
    if ($("t2-q-resume-btn")) {
      $("t2-q-resume-btn").addEventListener("click", () => {
        const lecMeta = host.getActiveLectureMeta();
        const saved = lecMeta && host.getState().quizSessions && host.getState().quizSessions[lecMeta.id];
        if (saved) {
          quizIndex = Math.min(saved.index || 0, Math.max(0, quizList.length - 1));
          quizAnswers = Object.assign({}, saved.answers || {});
        }
        $("t2-quiz-resume-bar").style.display = "none";
        renderQuiz();
      });
    }

    if ($("t2-q-fresh-btn")) {
      $("t2-q-fresh-btn").addEventListener("click", () => {
        const lecMeta = host.getActiveLectureMeta();
        if (lecMeta && host.getState().quizSessions) {
          delete host.getState().quizSessions[lecMeta.id];
          host.persist();
        }
        quizIndex = 0;
        quizAnswers = {};
        $("t2-quiz-resume-bar").style.display = "none";
        renderQuiz();
      });
    }

    if ($("t2-q-reset-btn")) {
      $("t2-q-reset-btn").addEventListener("click", () => {
        quizIndex = 0;
        quizAnswers = {};
        timerSeconds = 0;
        if (timerEnabled) startTimer();
        saveCurrentSession();
        renderQuiz();
        host.toast("تمت إعادة الاختبار من البداية");
      });
    }

    if ($("t2-q-prev")) {
      $("t2-q-prev").addEventListener("click", () => {
        if (quizIndex > 0) { quizIndex--; saveCurrentSession(); renderQuiz(); }
      });
    }

    if ($("t2-q-next")) {
      $("t2-q-next").addEventListener("click", () => {
        if (quizIndex < quizList.length) { quizIndex++; saveCurrentSession(); renderQuiz(); }
      });
    }

    if ($("t2-q-shuffle")) {
      $("t2-q-shuffle").addEventListener("click", () => {
        const state = host.getState();
        state.shuffleQuiz = !state.shuffleQuiz;
        $("t2-q-shuffle").classList.toggle("is-active", state.shuffleQuiz);
        host.persist();
        setupLectureQuiz(false);
        host.toast(state.shuffleQuiz ? "تم تفعيل خلط الأسئلة والخيارات" : "تم إيقاف الخلط العشوائي");
      });
    }

    if ($("t2-q-limit")) {
      $("t2-q-limit").addEventListener("change", () => setupLectureQuiz(false));
    }

    if ($("t2-q-timer-toggle")) {
      $("t2-q-timer-toggle").addEventListener("click", () => {
        timerEnabled = !timerEnabled;
        if (timerEnabled) startTimer();
        else stopTimer();
        renderTimerPill();
      });
    }

    if ($("t2-q-course-exam")) {
      $("t2-q-course-exam").addEventListener("click", startComprehensiveCourseQuiz);
    }

    if ($("t2-q-mistakes-exam")) {
      $("t2-q-mistakes-exam").addEventListener("click", () => startMistakesQuiz("all"));
    }

    if ($("t2-q-bookmark")) {
      $("t2-q-bookmark").addEventListener("click", () => {
        const q = quizList[quizIndex];
        if (!q) return;
        const state = host.getState();
        const idx = state.bookmarkedQs.findIndex((b) => b.id === q.id);
        if (idx >= 0) {
          state.bookmarkedQs.splice(idx, 1);
          host.toast("تمت إزالة السؤال من المحفوظات");
        } else {
          state.bookmarkedQs.unshift({ id: q.id, q: q.q, explain: q.explain || "", courseTitle: q.courseTitle || "" });
          host.toast("تم حفظ السؤال الصعب في محفوظاتي");
        }
        host.persist();
        host.renderSaved();
        renderQuiz();
      });
    }

    if ($("t2-share-q")) {
      $("t2-share-q").addEventListener("click", () => {
        const q = quizList[quizIndex];
        const c = host.getActiveCourse();
        const l = host.getActiveLectureMeta();
        if (!q || !c || !l) return;
        const url = window.location.origin + window.location.pathname + "?c=" + encodeURIComponent(c.id) + "&l=" + encodeURIComponent(l.id) + "&t=quiz&q=" + encodeURIComponent(q.id);
        host.copyText(url, "تم نسخ رابط السؤال المباشر");
      });
    }

    if ($("t2-rep-q")) {
      $("t2-rep-q").addEventListener("click", () => {
        const q = quizList[quizIndex];
        if (!q) return;
        host.openReport({
          course: q.courseTitle || (host.getActiveCourse() ? host.getActiveCourse().title : "عام"),
          lecture: q.lectureTitle || (host.getActiveLectureMeta() ? host.getActiveLectureMeta().title : ""),
          targetId: "سؤال (" + q.id + "): " + q.q.slice(0, 60)
        });
      });
    }

    if ($("t2-quick-15-btn")) {
      $("t2-quick-15-btn").addEventListener("click", openQuickSession);
    }
    if ($("t2-quick-close")) {
      $("t2-quick-close").addEventListener("click", () => $("t2-quick-modal").classList.remove("is-open"));
    }
  }

  return {
    init: init,
    reset: reset,
    setupLectureQuiz: setupLectureQuiz,
    startMistakesQuiz: startMistakesQuiz,
    startComprehensiveCourseQuiz: startComprehensiveCourseQuiz,
    openQuickSession: openQuickSession,
    handleKeyShortcut: handleKeyShortcut,
    focusQuestionById: function (qId) {
      const idx = quizList.findIndex((q) => q.id === qId);
      if (idx >= 0) { quizIndex = idx; renderQuiz(); }
    }
  };
})();
