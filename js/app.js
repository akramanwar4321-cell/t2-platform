/* =========================================================
   js/app.js — محرك منصة T2 الأكاديمية (v1.0.1)
   معزول ببادئة t2- ومتوافق مع config.js و services/backend.js
   ========================================================= */
(function () {
  "use strict";

  const CFG = window.T2_CONFIG || {};
  const BACKEND = window.T2_BACKEND;

  const DEFAULT_STATE = {
    theme: CFG.defaultTheme || "dark",
    fontScale: 1,
    lineHeight: "1.75",
    shuffleQuiz: false,
    lastCourseId: "",
    lastLectureId: "",
    lastView: "lecture",
    dismissedAnnId: "",
    streakDays: 1,
    lastStudyDate: "",
    masteredIds: [],
    offlineCourses: [],
    completedQuizzes: {},
    quizSessions: {}, // { [lectureId]: { index: 0, answers: {} } }
    bookmarkedQs: [],
    notes: []
  };

  let state = BACKEND.loadLocalState(DEFAULT_STATE);
  let draftMode = false;
  let catalog = null;
  let activeCourse = null;
  let activeLectureMeta = null;
  let activeLectureData = null;
  let lectureCache = {};

  let quizList = [];
  let quizIndex = 0;
  let quizAnswers = {};
  let fcIndex = 0;
  let fcFlipped = false;
  let deferredInstallPrompt = null;

  function $(id) { return document.getElementById(id); }

  function escapeHtml(str) {
    return String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function toast(msg) {
    const el = $("t2-toast");
    if (!el) return;
    el.textContent = msg;
    el.classList.add("is-show");
    clearTimeout(window.__t2ToastTimer);
    window.__t2ToastTimer = setTimeout(() => el.classList.remove("is-show"), 2600);
  }

  function persist() {
    BACKEND.saveLocalState(state);
  }

  function copyText(text, okMsg) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(() => toast(okMsg)).catch(() => fallbackCopy(text, okMsg));
    } else {
      fallbackCopy(text, okMsg);
    }
  }

  function fallbackCopy(text, okMsg) {
    const ta = document.createElement("textarea");
    ta.value = text;
    document.body.appendChild(ta);
    ta.select();
    document.execCommand("copy");
    document.body.removeChild(ta);
    toast(okMsg);
  }

  function shuffleArray(arr) {
    const copy = arr.slice();
    for (let i = copy.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      const tmp = copy[i];
      copy[i] = copy[j];
      copy[j] = tmp;
    }
    return copy;
  }

  /* ---------- عدّاد الاستمرارية المحلي (Streak) ---------- */
  function updateStreak() {
    const today = new Date().toISOString().slice(0, 10);
    if (!state.lastStudyDate) {
      state.lastStudyDate = today;
      state.streakDays = 1;
      persist();
    } else if (state.lastStudyDate !== today) {
      const prev = new Date(state.lastStudyDate);
      const curr = new Date(today);
      const diffDays = Math.round((curr - prev) / 86400000);
      state.streakDays = diffDays === 1 ? (state.streakDays || 1) + 1 : 1;
      state.lastStudyDate = today;
      persist();
    }
    renderStreakBar();
  }

  function renderStreakBar() {
    if ($("t2-streak-pill")) {
      $("t2-streak-pill").textContent = "🔥 سلسلة المذاكرة: " + (state.streakDays || 1) + " يوم";
    }
    if ($("t2-mastered-pill")) {
      $("t2-mastered-pill").textContent = "✅ أسئلة مُتقَنة: " + (state.masteredIds || []).length;
    }
  }

  /* ---------- Microsoft Clarity اختياري من config.js ---------- */
  function initClarity() {
    const id = (CFG.clarityId || "").trim();
    if (!id) return;
    (function (c, l, a, r, i, t, y) {
      c[a] = c[a] || function () { (c[a].q = c[a].q || []).push(arguments); };
      t = l.createElement(r); t.async = 1; t.src = "https://www.clarity.ms/tag/" + i;
      y = l.getElementsByTagName(r)[0]; y.parentNode.insertBefore(t, y);
    })(window, document, "clarity", "script", id);
  }

  /* ---------- شريط الإعلان السريع من config.js ---------- */
  function initAnnouncement() {
    const ann = CFG.announcement;
    const bar = $("t2-ann-bar");
    if (!bar || !ann || !ann.enabled || !ann.text) return;
    if (state.dismissedAnnId === ann.id) return;
    $("t2-ann-text").textContent = ann.text;
    const link = $("t2-ann-link");
    if (ann.linkText && ann.linkUrl) {
      link.textContent = ann.linkText;
      link.href = ann.linkUrl;
      link.style.display = "inline";
    }
    bar.style.display = "flex";
    $("t2-ann-close").addEventListener("click", () => {
      bar.style.display = "none";
      state.dismissedAnnId = ann.id;
      persist();
    });
  }

  /* ---------- الهوية وأوضاع الرؤية ---------- */
  function applyBrand() {
    if ($("t2-brand-name")) $("t2-brand-name").textContent = CFG.brandName || "منصة T2 الأكاديمية";
    if ($("t2-brand-sub")) $("t2-brand-sub").textContent = CFG.brandSubtitle || "";
    if ($("t2-logo")) $("t2-logo").textContent = CFG.logoText || "T2";
    if (CFG.colors) {
      document.documentElement.style.setProperty("--t2-primary", CFG.colors.primary);
      document.documentElement.style.setProperty("--t2-primary-bright", CFG.colors.primaryBright);
      document.documentElement.style.setProperty("--t2-amber", CFG.colors.amber);
    }
    updateWhatsAppLinks();
  }

  function updateWhatsAppLinks() {
    const url = BACKEND.contactAdmin({
      course: activeCourse ? activeCourse.title : "عام",
      lecture: activeLectureMeta ? activeLectureMeta.title : ""
    });
    if ($("t2-wa-side")) $("t2-wa-side").href = url;
    if ($("t2-wa-modal")) $("t2-wa-modal").href = url;
  }

  function setTheme(theme) {
    state.theme = theme;
    document.documentElement.setAttribute("data-theme", theme);
    document.querySelectorAll("[data-t2-theme]").forEach((b) => {
      b.classList.toggle("is-active", b.dataset.t2Theme === theme);
    });
    const labels = { dark: "🌙 داكن", light: "☀️ نهاري", warm: "🕯️ دافئ" };
    if ($("t2-cycle-theme")) $("t2-cycle-theme").textContent = labels[theme] || "🌙 داكن";
    persist();
  }

  function applyTypography() {
    document.documentElement.style.setProperty("--t2-font-scale", state.fontScale);
    document.documentElement.style.setProperty("--t2-line-height", state.lineHeight);
    document.querySelectorAll("[data-t2-lh]").forEach((b) => {
      b.classList.toggle("is-active", b.dataset.t2Lh === String(state.lineHeight));
    });
  }

  function setTab(tabName) {
    document.querySelectorAll(".t2-view").forEach((v) => v.classList.remove("is-active"));
    const target = $("t2-view-" + tabName);
    if (target) target.classList.add("is-active");
    document.querySelectorAll("[data-t2-tab]").forEach((b) => {
      b.classList.toggle("is-active", b.dataset.t2Tab === tabName);
    });
    if (tabName === "lecture" || tabName === "quiz") {
      state.lastView = tabName;
      persist();
      renderResumeCard();
    }
  }

  /* ---------- الروابط العميقة (Deep Links) ---------- */
  function buildDeepLink(tab, questionId) {
    const base = window.location.origin + window.location.pathname;
    const params = new URLSearchParams();
    if (activeCourse) params.set("c", activeCourse.id);
    if (activeLectureMeta) params.set("l", activeLectureMeta.id);
    if (tab) params.set("tab", tab);
    if (questionId) params.set("q", questionId);
    return base + "?" + params.toString();
  }

  /* ---------- تحميل الفهرس والمحاضرات + Prefetch ---------- */
  function validateLectureSchema(data) {
    if (!data || typeof data !== "object") return "ملف المحاضرة غير صالح.";
    if (!data.id || !data.title) return "ينقص حقل id أو title في ملف المحاضرة.";
    if (!Array.isArray(data.blocks)) return "حقل blocks يجب أن يكون مصفوفة.";
    if (!Array.isArray(data.questions)) return "حقل questions يجب أن يكون مصفوفة.";
    return null;
  }

  async function loadCatalog() {
    try {
      const res = await fetch(CFG.catalogPath || "data/catalog.json");
      if (!res.ok) throw new Error("HTTP " + res.status);
      catalog = await res.json();
      if ($("t2-crumb-term") && catalog.termLabel) {
        $("t2-crumb-term").textContent = catalog.termLabel;
      }
      renderCourses();
      renderResumeCard();
      await initFromUrlOrSaved();
    } catch (err) {
      $("t2-course-list").innerHTML =
        '<p class="t2-muted">تعذر تحميل فهرس المقررات (data/catalog.json). شغّل المنصة عبر Live Server أو رابط Vercel.</p>';
    }
  }

  async function initFromUrlOrSaved() {
    if (!catalog || !Array.isArray(catalog.courses) || !catalog.courses.length) return;
    const params = new URLSearchParams(window.location.search);
    const urlC = params.get("c");
    const urlL = params.get("l");
    const urlTab = params.get("tab");
    const urlQ = params.get("q");

    if (urlC) {
      await openCourse(urlC, urlL || "", false);
      if (urlQ && quizList.length) {
        const idx = quizList.findIndex((x) => x.id === urlQ);
        if (idx >= 0) {
          quizIndex = idx;
          renderQuiz();
        }
      }
      if (urlTab && ["portal", "lecture", "quiz", "cards", "saved"].includes(urlTab)) {
        setTab(urlTab);
      }
      return;
    }

    const savedCourse = catalog.courses.find((c) => c.id === state.lastCourseId);
    const firstPublished = catalog.courses.find((c) => c.status !== "draft") || catalog.courses[0];
    const targetCourse = savedCourse || firstPublished;
    if (targetCourse) {
      await openCourse(targetCourse.id, state.lastLectureId, false);
    }
  }

  async function loadLectureFile(filePath) {
    if (lectureCache[filePath]) return lectureCache[filePath];
    const res = await fetch(filePath);
    if (!res.ok) throw new Error("فشل تحميل المحاضرة: " + filePath);
    const json = await res.json();
    const err = validateLectureSchema(json);
    if (err) throw new Error(err);
    lectureCache[filePath] = json;
    return json;
  }

  function prefetchNextLecture() {
    if (!activeCourse || !activeLectureMeta || !(CFG.features && CFG.features.smartPrefetch)) return;
    const list = activeCourse.lectures || [];
    const idx = list.findIndex((l) => l.id === activeLectureMeta.id);
    const next = list[idx + 1];
    if (!next || !next.file || lectureCache[next.file]) return;
    const runner = () => { loadLectureFile(next.file).catch(() => {}); };
    if ("requestIdleCallback" in window) window.requestIdleCallback(runner);
    else setTimeout(runner, 900);
  }

  /* ---------- بوابة المقررات ---------- */
  function getCourseProgress(course) {
    const total = (course.lectures || []).length;
    if (!total) return 0;
    let done = 0;
    course.lectures.forEach((l) => {
      if (state.completedQuizzes[l.id] !== undefined) done++;
    });
    return Math.round((done / total) * 100);
  }

  function renderResumeCard() {
    const card = $("t2-resume-card");
    if (!card || !catalog || !state.lastCourseId) return;
    const c = catalog.courses.find((x) => x.id === state.lastCourseId);
    if (!c) return;
    const l = (c.lectures || []).find((x) => x.id === state.lastLectureId) || (c.lectures && c.lectures[0]);
    if (!l) return;
    const modeLabel = state.lastView === "quiz" ? "الاختبار التفاعلي" : l.title;
    $("t2-resume-title").textContent = "استكمل من حيث توقفت: " + c.title + " — " + modeLabel;
    card.style.display = "flex";
  }

  function renderCourses(query) {
    const box = $("t2-course-list");
    const resBox = $("t2-search-results");
    if (!catalog || !box) return;
    const q = (query || "").trim().toLowerCase();

    const visibleCourses = catalog.courses.filter((c) => {
      if (c.status === "draft" && !draftMode) return false;
      if (!q) return true;
      return (
        c.title.toLowerCase().includes(q) ||
        (c.lectures || []).some((l) => l.title.toLowerCase().includes(q))
      );
    });

    if (q && resBox) {
      const hits = [];
      catalog.courses.forEach((c) => {
        if (c.status === "draft" && !draftMode) return;
        (c.lectures || []).forEach((l) => {
          if (l.title.toLowerCase().includes(q)) {
            hits.push({ courseId: c.id, lectureId: l.id, label: c.title + " › " + l.title });
          }
        });
      });
      if (hits.length) {
        resBox.style.display = "flex";
        resBox.innerHTML =
          '<strong style="font-size:12.5px;">نتائج مباشرة في المحاضرات:</strong>' +
          hits
            .map(
              (h) =>
                '<div class="t2-saved-item"><span>' + escapeHtml(h.label) + "</span>" +
                '<button class="t2-icon-btn" data-hit-c="' + h.courseId + '" data-hit-l="' + h.lectureId + '">فتح</button></div>'
            )
            .join("");
        resBox.querySelectorAll("[data-hit-c]").forEach((btn) => {
          btn.addEventListener("click", () => openCourse(btn.dataset.hitC, btn.dataset.hitL, true));
        });
      } else {
        resBox.style.display = "none";
      }
    } else if (resBox) {
      resBox.style.display = "none";
    }

    if (!visibleCourses.length) {
      box.innerHTML = '<p class="t2-muted">لا توجد مقررات مطابقة للبحث.</p>';
      return;
    }

    box.innerHTML = visibleCourses
      .map((c) => {
        const isOffline = state.offlineCourses.includes(c.id);
        const pct = getCourseProgress(c);
        const lecCount = (c.lectures || []).length;
        return (
          '<article class="t2-course-row ' + (c.status === "draft" ? "is-draft" : "") + '">' +
          '<div class="t2-course-info">' +
          '<div class="t2-course-title"><span>' + escapeHtml(c.title) + "</span>" +
          (c.status === "draft"
            ? '<span class="t2-pill amber">مسودة للمدير</span>'
            : '<span class="t2-pill ' + (isOffline ? "violet" : "") + '">' + (isOffline ? "محفوظ أوفلاين" : "أونلاين") + "</span>") +
          "</div>" +
          '<div class="t2-muted">' + lecCount + " محاضرة • الإنجاز " + pct + "%</div>" +
          '<div class="t2-progress"><span style="width:' + pct + '%"></span></div>' +
          "</div>" +
          '<div style="display:flex; gap:8px; flex-wrap:wrap;">' +
          '<button class="t2-btn primary" data-open-course="' + c.id + '">فتح المقرر</button>' +
          '<button class="t2-btn" data-offline-course="' + c.id + '">' + (isOffline ? "✓ محمّل أوفلاين" : "⬇ حمّل للأوفلاين") + "</button>" +
          "</div>" +
          "</article>"
        );
      })
      .join("");

    box.querySelectorAll("[data-open-course]").forEach((btn) => {
      btn.addEventListener("click", () => openCourse(btn.dataset.openCourse, "", true));
    });
    box.querySelectorAll("[data-offline-course]").forEach((btn) => {
      btn.addEventListener("click", () => downloadCourseOffline(btn.dataset.offlineCourse));
    });
  }

  async function downloadCourseOffline(courseId) {
    const course = catalog.courses.find((c) => c.id === courseId);
    if (!course) return;
    const urls = (course.lectures || []).map((l) => l.file).filter(Boolean);
    try {
      await Promise.all(urls.map((u) => loadLectureFile(u)));
      if (navigator.serviceWorker && navigator.serviceWorker.controller) {
        navigator.serviceWorker.controller.postMessage({ type: "CACHE_URLS", urls: urls });
      }
      if (!state.offlineCourses.includes(courseId)) {
        state.offlineCourses.push(courseId);
        persist();
      }
      renderCourses($("t2-search").value);
      toast('تم حفظ مقرر "' + course.title + '" للمذاكرة بدون إنترنت');
    } catch (e) {
      toast("تعذر تحميل بعض ملفات المقرر للأوفلاين.");
    }
  }

  /* ---------- فتح مقرر ومحاضرة ---------- */
  async function openCourse(courseId, lectureId, switchTab) {
    const course = catalog.courses.find((c) => c.id === courseId);
    if (!course) return;
    activeCourse = course;
    state.lastCourseId = course.id;
    $("t2-active-course").textContent = course.title;

    const lectures = course.lectures || [];
    const targetLec = lectures.find((l) => l.id === lectureId) || lectures[0];
    renderCourseStrip(course, targetLec ? targetLec.id : "");

    if (!targetLec) {
      $("t2-lec-title").textContent = course.title;
      $("t2-lec-meta").textContent = "لا توجد محاضرات مضافة بعد لهذا المقرر.";
      $("t2-lec-blocks").innerHTML = "";
      if (switchTab) setTab("lecture");
      return;
    }

    await openLecture(targetLec, switchTab);
  }

  function renderCourseStrip(course, activeLecId) {
    const pills = $("t2-lecture-pills");
    const drives = $("t2-drive-links");
    pills.innerHTML = (course.lectures || [])
      .map(
        (l) =>
          '<button class="t2-icon-btn ' + (l.id === activeLecId ? "is-active" : "") + '" data-pick-lec="' + l.id + '">' +
          escapeHtml(l.shortTitle || l.title) +
          "</button>"
      )
      .join("");
    pills.querySelectorAll("[data-pick-lec]").forEach((b) => {
      b.addEventListener("click", () => {
        const found = course.lectures.find((x) => x.id === b.dataset.pickLec);
        if (found) openLecture(found, false);
      });
    });

    drives.innerHTML = (course.driveResources || [])
      .map(
        (r) =>
          '<a class="t2-icon-btn" href="' + escapeHtml(r.url) + '" target="_blank" rel="noopener">📂 ' + escapeHtml(r.label) + "</a>"
      )
      .join("");
  }

  async function openLecture(lecMeta, switchTab) {
    activeLectureMeta = lecMeta;
    state.lastLectureId = lecMeta.id;
    persist();
    updateWhatsAppLinks();
    renderCourseStrip(activeCourse, lecMeta.id);

    $("t2-lec-blocks").innerHTML = '<div class="t2-skel" style="margin-bottom:10px;"></div><div class="t2-skel"></div>';
    try {
      activeLectureData = await loadLectureFile(lecMeta.file);
      renderLectureView();
      setupQuiz(true);
      setupFlashcards();
      prefetchNextLecture();
      if (switchTab) setTab("lecture");
    } catch (err) {
      toast(err.message || "تعذر فتح المحاضرة.");
    }
  }

  /* ---------- ورقة المحاضرة ---------- */
  function highlightTerms(text, glossary) {
    let html = escapeHtml(text);
    Object.keys(glossary || {}).forEach((term) => {
      const safeTerm = escapeHtml(term);
      const regex = new RegExp(safeTerm.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "g");
      html = html.replace(regex, '<span class="t2-term" data-term="' + safeTerm + '">' + safeTerm + "</span>");
    });
    return html;
  }

  function renderLectureView() {
    if (!activeLectureData) return;
    $("t2-lec-title").textContent = activeLectureData.title;
    $("t2-lec-meta").textContent =
      (activeLectureData.doctor || "د. المادة") + " • " + (activeLectureData.cohort || "تقنية المعلومات — المستوى الأول");

    const kindMap = {
      star: "★ مهم للاختبار",
      example: "⚡ مثال تطبيقي",
      excluded: "✕ محذوف من الاختبار"
    };

    const blocksHtml = (activeLectureData.blocks || [])
      .map((b) => {
        const kind = b.type || "star";
        const bodyHtml = highlightTerms(b.text || "", activeLectureData.glossary);
        const codeHtml = b.code ? '<pre class="t2-code">' + escapeHtml(b.code) + "</pre>" : "";
        return (
          '<article class="t2-note ' + kind + '" data-kind="' + kind + '" data-doctor="' + (b.fromDoctor ? "true" : "false") + '">' +
          '<div class="t2-note-top">' +
          '<div class="t2-note-head"><span>' + (kindMap[kind] || "ملاحظة") + "</span>" +
          (b.fromDoctor ? '<span class="t2-doc-tag">من كلام الدكتور</span>' : "") +
          "</div>" +
          '<button class="t2-icon-btn" data-save-block="' + escapeHtml(b.text || "") + '">🔖 حفظ</button>' +
          "</div>" +
          "<p>" + bodyHtml + "</p>" +
          codeHtml +
          "</article>"
        );
      })
      .join("");

    const wrap = $("t2-lec-blocks");
    wrap.innerHTML = blocksHtml || '<p class="t2-muted">لا توجد فقرات في هذه المحاضرة.</p>';

    wrap.querySelectorAll(".t2-term").forEach((el) => {
      el.addEventListener("click", () => {
        const key = el.dataset.term;
        $("t2-term-title").textContent = key;
        $("t2-term-desc").textContent = (activeLectureData.glossary && activeLectureData.glossary[key]) || "";
        $("t2-term-modal").classList.add("is-open");
      });
    });

    wrap.querySelectorAll("[data-save-block]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const txt = btn.dataset.saveBlock;
        if (!state.notes.some((n) => n.text === txt)) {
          state.notes.unshift({ text: txt, course: activeCourse ? activeCourse.title : "", ts: Date.now() });
          persist();
          renderSaved();
          toast("تم حفظ الفقرة في «محفوظاتي»");
        } else {
          toast("هذه الفقرة محفوظة مسبقاً");
        }
      });
    });

    applyLectureFilter("all");
  }

  function applyLectureFilter(mode) {
    document.querySelectorAll("[data-t2-filter]").forEach((b) => {
      b.classList.toggle("is-active", b.dataset.t2Filter === mode);
    });
    document.querySelectorAll("#t2-lec-blocks .t2-note").forEach((note) => {
      const show =
        mode === "all" ||
        (mode === "doctor" ? note.dataset.doctor === "true" : note.dataset.kind === mode);
      note.classList.toggle("is-hidden", !show);
    });
  }

  /* ---------- محرك الاختبار + الحفظ التلقائي + خيار المتابعة أو البداية ---------- */
  function saveQuizSession() {
    if (!activeLectureMeta) return;
    state.quizSessions = state.quizSessions || {};
    state.quizSessions[activeLectureMeta.id] = {
      index: quizIndex,
      answers: quizAnswers
    };
    persist();
  }

  function clearQuizSession() {
    if (!activeLectureMeta || !state.quizSessions) return;
    delete state.quizSessions[activeLectureMeta.id];
    persist();
  }

  function setupQuiz(checkSavedSession) {
    const rawQs = (activeLectureData && activeLectureData.questions) || [];
    quizList = rawQs.map((q) => {
      const opts = q.options.map((text, idx) => ({ text: text, isCorrect: idx === q.answer }));
      return {
        id: q.id,
        q: q.q,
        explain: q.explain || "",
        options: state.shuffleQuiz ? shuffleArray(opts) : opts
      };
    });
    if (state.shuffleQuiz) quizList = shuffleArray(quizList);

    const saved = checkSavedSession && activeLectureMeta && state.quizSessions && state.quizSessions[activeLectureMeta.id];
    const resumeBar = $("t2-quiz-resume-bar");

    if (saved && Object.keys(saved.answers || {}).length > 0 && saved.index < quizList.length) {
      quizIndex = saved.index || 0;
      quizAnswers = Object.assign({}, saved.answers);
      $("t2-quiz-resume-text").textContent =
        "لديك محاولة محفوظة عند السؤال " + (quizIndex + 1) + " من " + quizList.length + ".";
      resumeBar.style.display = "flex";
    } else {
      quizIndex = 0;
      quizAnswers = {};
      resumeBar.style.display = "none";
    }

    $("t2-q-shuffle").classList.toggle("is-active", state.shuffleQuiz);
    renderQuiz();
  }

  function restartQuizFromBeginning() {
    clearQuizSession();
    $("t2-quiz-resume-bar").style.display = "none";
    setupQuiz(false);
    toast("بدأ الاختبار من السؤال الأول");
  }

  function getQuizScore() {
    let score = 0;
    quizList.forEach((item) => {
      const picked = quizAnswers[item.id];
      if (picked !== undefined && item.options[picked] && item.options[picked].isCorrect) {
        score++;
      }
    });
    return score;
  }

  function renderQuiz() {
    const body = $("t2-q-body");
    const summary = $("t2-q-summary");
    if (!quizList.length) {
      $("t2-q-num").textContent = "لا توجد أسئلة";
      body.style.display = "none";
      summary.style.display = "block";
      summary.innerHTML = '<p class="t2-muted">لم تُضف أسئلة لهذه المحاضرة بعد.</p>';
      return;
    }

    if (quizIndex >= quizList.length) {
      const score = getQuizScore();
      const pct = Math.round((score / quizList.length) * 100);
      if (activeLectureMeta) {
        state.completedQuizzes[activeLectureMeta.id] = pct;
        clearQuizSession();
        persist();
        renderCourses($("t2-search").value);
      }
      $("t2-quiz-resume-bar").style.display = "none";
      body.style.display = "none";
      summary.style.display = "flex";
      summary.innerHTML =
        '<span class="t2-pill amber">انتهى الاختبار</span>' +
        '<h2 style="font-size:24px;">نتيجتك: ' + score + " / " + quizList.length + " (" + pct + "%)</h2>" +
        '<p class="t2-muted">تم حفظ إنجازك في هذه المحاضرة محلياً.</p>' +
        '<button class="t2-btn primary" id="t2-restart-quiz">إعادة الاختبار من البداية</button>';
      $("t2-restart-quiz").addEventListener("click", restartQuizFromBeginning);
      $("t2-q-bar").style.width = "100%";
      $("t2-q-prev").disabled = false;
      $("t2-q-next").disabled = true;
      return;
    }

    body.style.display = "block";
    summary.style.display = "none";
    $("t2-q-next").disabled = false;

    const item = quizList[quizIndex];
    const total = quizList.length;
    $("t2-q-num").textContent = "سؤال " + (quizIndex + 1) + " من " + total;
    $("t2-q-score").textContent = "النتيجة: " + getQuizScore();
    $("t2-q-bar").style.width = ((quizIndex + 1) / total) * 100 + "%";
    $("t2-q-text").textContent = item.q;

    const isMarked = state.bookmarkedQs.some((b) => b.id === item.id);
    $("t2-q-bookmark").classList.toggle("is-active", isMarked);
    $("t2-q-bookmark").textContent = isMarked ? "🔖 محفوظ للمراجعة" : "🔖 حفظ الصعب";

    const chosen = quizAnswers[item.id];
    const optsWrap = $("t2-q-opts");
    optsWrap.innerHTML = item.options
      .map((opt, idx) => {
        let cls = "t2-opt";
        if (chosen !== undefined) {
          if (opt.isCorrect) cls += " is-ok";
          else if (idx === chosen) cls += " is-no";
        }
        return (
          '<button class="' + cls + '" data-opt="' + idx + '" ' + (chosen !== undefined ? "disabled" : "") + ">" +
          "<span>" + (idx + 1) + ".</span><span>" + escapeHtml(opt.text) + "</span></button>"
        );
      })
      .join("");

    optsWrap.querySelectorAll("[data-opt]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const pickedIdx = Number(btn.dataset.opt);
        quizAnswers[item.id] = pickedIdx;
        if (item.options[pickedIdx] && item.options[pickedIdx].isCorrect) {
          state.masteredIds = state.masteredIds || [];
          if (!state.masteredIds.includes(item.id)) {
            state.masteredIds.push(item.id);
            renderStreakBar();
          }
        }
        saveQuizSession();
        renderQuiz();
      });
    });

    const exp = $("t2-q-exp");
    if (chosen !== undefined) {
      const ok = item.options[chosen] && item.options[chosen].isCorrect;
      exp.style.display = "block";
      exp.textContent = (ok ? "إجابة صحيحة — " : "توضيح — ") + item.explain;
    } else {
      exp.style.display = "none";
    }

    $("t2-q-prev").disabled = quizIndex === 0;
    $("t2-q-next").textContent = quizIndex === total - 1 ? "عرض النتيجة" : "السؤال التالي";
  }

  /* ---------- البطاقات ---------- */
  function setupFlashcards() {
    fcIndex = 0;
    fcFlipped = false;
    renderFlashcard();
  }

  function getActiveCards() {
    if (!activeLectureData) return [];
    if (Array.isArray(activeLectureData.flashcards) && activeLectureData.flashcards.length) {
      return activeLectureData.flashcards;
    }
    const g = activeLectureData.glossary || {};
    return Object.keys(g).map((k) => ({ front: k, back: g[k] }));
  }

  function renderFlashcard() {
    const cards = getActiveCards();
    if (!cards.length) {
      $("t2-fc-text").textContent = "لا توجد بطاقات لهذه المحاضرة.";
      $("t2-fc-idx").textContent = "0 / 0";
      return;
    }
    const c = cards[fcIndex % cards.length];
    const box = $("t2-flash-box");
    box.classList.toggle("is-flipped", fcFlipped);
    $("t2-fc-side").textContent = fcFlipped ? "الإجابة / الشرح" : "المصطلح — اضغط للقلب";
    $("t2-fc-side").className = "t2-pill " + (fcFlipped ? "amber" : "violet");
    $("t2-fc-text").textContent = fcFlipped ? c.back : c.front;
    $("t2-fc-idx").textContent = (fcIndex + 1) + " / " + cards.length;
  }

  /* ---------- محفوظاتي ---------- */
  function renderSaved() {
    $("t2-saved-count").textContent = state.bookmarkedQs.length + state.notes.length;

    const qBox = $("t2-saved-questions");
    if (!state.bookmarkedQs.length) {
      qBox.innerHTML = '<p class="t2-muted">لم تحفظ أي سؤال صعب بعد.</p>';
    } else {
      qBox.innerHTML = state.bookmarkedQs
        .map(
          (b, idx) =>
            '<div class="t2-saved-item"><span>' + escapeHtml(b.text) + "</span>" +
            '<div style="display:flex; gap:4px;">' +
            '<button class="t2-icon-btn" data-jump-bm="' + idx + '">فتح</button>' +
            '<button class="t2-icon-btn" data-del-bm="' + idx + '">حذف</button>' +
            "</div></div>"
        )
        .join("");
      qBox.querySelectorAll("[data-jump-bm]").forEach((btn) => {
        btn.addEventListener("click", async () => {
          const item = state.bookmarkedQs[Number(btn.dataset.jumpBm)];
          if (!item) return;
          await openCourse(item.courseId, item.lectureId, false);
          const foundIdx = quizList.findIndex((x) => x.id === item.id);
          if (foundIdx >= 0) quizIndex = foundIdx;
          renderQuiz();
          setTab("quiz");
        });
      });
      qBox.querySelectorAll("[data-del-bm]").forEach((btn) => {
        btn.addEventListener("click", () => {
          state.bookmarkedQs.splice(Number(btn.dataset.delBm), 1);
          persist();
          renderSaved();
          renderQuiz();
        });
      });
    }

    const nBox = $("t2-saved-notes");
    if (!state.notes.length) {
      nBox.innerHTML = '<p class="t2-muted">لا توجد ملاحظات شخصية بعد.</p>';
    } else {
      nBox.innerHTML = state.notes
        .map(
          (n, idx) =>
            '<div class="t2-saved-item"><span>' + escapeHtml(n.text) + "</span>" +
            '<button class="t2-icon-btn" data-del-note="' + idx + '">حذف</button></div>'
        )
        .join("");
      nBox.querySelectorAll("[data-del-note]").forEach((btn) => {
        btn.addEventListener("click", () => {
          state.notes.splice(Number(btn.dataset.delNote), 1);
          persist();
          renderSaved();
        });
      });
    }
  }

  /* ---------- PWA ---------- */
  function initPWA() {
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker
        .register("sw.js")
        .then((reg) => {
          reg.addEventListener("updatefound", () => {
            const nw = reg.installing;
            if (!nw) return;
            nw.addEventListener("statechange", () => {
              if (nw.state === "installed" && navigator.serviceWorker.controller) {
                $("t2-update-bar").style.display = "flex";
              }
            });
          });
        })
        .catch(() => {});
    }

    window.addEventListener("beforeinstallprompt", (e) => {
      e.preventDefault();
      deferredInstallPrompt = e;
      if ($("t2-install-side")) $("t2-install-side").style.display = "inline-flex";
    });

    if ($("t2-install-side")) {
      $("t2-install-side").addEventListener("click", async () => {
        if (!deferredInstallPrompt) return;
        deferredInstallPrompt.prompt();
        await deferredInstallPrompt.userChoice;
        deferredInstallPrompt = null;
        $("t2-install-side").style.display = "none";
      });
    }

    if ($("t2-reload-btn")) {
      $("t2-reload-btn").addEventListener("click", () => window.location.reload());
    }

    function updateOnlineStatus() {
      const el = $("t2-net-status");
      if (!el) return;
      el.textContent = navigator.onLine ? "متصل • جاهز أوفلاين" : "وضع الأوفلاين نشط";
    }
    window.addEventListener("online", updateOnlineStatus);
    window.addEventListener("offline", updateOnlineStatus);
    updateOnlineStatus();
  }

  /* ---------- الأحداث ---------- */
  function bindEvents() {
    document.querySelectorAll("[data-t2-tab]").forEach((b) => {
      b.addEventListener("click", () => setTab(b.dataset.t2Tab));
    });

    $("t2-resume-btn").addEventListener("click", () => setTab(state.lastView || "lecture"));
    $("t2-start-quiz-from-lec").addEventListener("click", () => setTab("quiz"));

    $("t2-exit-draft").addEventListener("click", () => {
      draftMode = false;
      $("t2-draft-indicator").style.display = "none";
      $("t2-exit-draft").style.display = "none";
      renderCourses($("t2-search").value);
      toast("تم الخروج من وضع المسودة السري");
    });

    $("t2-cycle-theme").addEventListener("click", () => {
      const order = ["dark", "light", "warm"];
      setTheme(order[(order.indexOf(state.theme) + 1) % order.length]);
    });
    document.querySelectorAll("[data-t2-theme]").forEach((b) => {
      b.addEventListener("click", () => setTheme(b.dataset.t2Theme));
    });

    function openSettings() { $("t2-settings-modal").classList.add("is-open"); }
    $("t2-open-settings-side").addEventListener("click", openSettings);
    $("t2-open-settings-top").addEventListener("click", openSettings);
    $("t2-settings-close").addEventListener("click", () => $("t2-settings-modal").classList.remove("is-open"));
    $("t2-term-close").addEventListener("click", () => $("t2-term-modal").classList.remove("is-open"));

    $("t2-f-inc").addEventListener("click", () => {
      state.fontScale = Math.min(1.25, +(state.fontScale + 0.08).toFixed(2));
      applyTypography();
      persist();
    });
    $("t2-f-dec").addEventListener("click", () => {
      state.fontScale = Math.max(0.88, +(state.fontScale - 0.08).toFixed(2));
      applyTypography();
      persist();
    });
    document.querySelectorAll("[data-t2-lh]").forEach((b) => {
      b.addEventListener("click", () => {
        state.lineHeight = b.dataset.t2Lh;
        applyTypography();
        persist();
      });
    });

    $("t2-search").addEventListener("input", (e) => renderCourses(e.target.value));

    document.querySelectorAll("[data-t2-filter]").forEach((b) => {
      b.addEventListener("click", () => applyLectureFilter(b.dataset.t2Filter));
    });

    $("t2-share-lec").addEventListener("click", () => {
      copyText(buildDeepLink("lecture"), "تم نسخ الرابط المباشر للمحاضرة");
    });
    $("t2-share-q").addEventListener("click", () => {
      const q = quizList[quizIndex];
      copyText(buildDeepLink("quiz", q ? q.id : ""), "تم نسخ الرابط المباشر للسؤال");
    });

    $("t2-q-resume-btn").addEventListener("click", () => {
      $("t2-quiz-resume-bar").style.display = "none";
      toast("تمت المتابعة من السؤال " + (quizIndex + 1));
    });
    $("t2-q-fresh-btn").addEventListener("click", restartQuizFromBeginning);
    $("t2-q-reset-btn").addEventListener("click", restartQuizFromBeginning);

    $("t2-q-shuffle").addEventListener("click", () => {
      state.shuffleQuiz = !state.shuffleQuiz;
      persist();
      clearQuizSession();
      setupQuiz(false);
      toast(state.shuffleQuiz ? "تم تفعيل خلط الأسئلة والخيارات" : "تم إعادة الترتيب الأصلي للأسئلة");
    });

    $("t2-q-bookmark").addEventListener("click", () => {
      const q = quizList[quizIndex];
      if (!q || !activeCourse || !activeLectureMeta) return;
      const idx = state.bookmarkedQs.findIndex((x) => x.id === q.id);
      if (idx === -1) {
        state.bookmarkedQs.push({ id: q.id, courseId: activeCourse.id, lectureId: activeLectureMeta.id, text: q.q });
        toast("تم حفظ السؤال في «محفوظاتي»");
      } else {
        state.bookmarkedQs.splice(idx, 1);
        toast("تمت إزالة السؤال من «محفوظاتي»");
      }
      persist();
      renderQuiz();
      renderSaved();
    });

    $("t2-q-prev").addEventListener("click", () => {
      if (quizIndex > 0) {
        quizIndex--;
        saveQuizSession();
        renderQuiz();
      }
    });
    $("t2-q-next").addEventListener("click", () => {
      if (quizIndex < quizList.length) {
        quizIndex++;
        if (quizIndex < quizList.length) saveQuizSession();
        renderQuiz();
      }
    });

    function flip() { fcFlipped = !fcFlipped; renderFlashcard(); }
    $("t2-flash-box").addEventListener("click", flip);
    $("t2-fc-flip").addEventListener("click", flip);
    $("t2-fc-prev").addEventListener("click", () => {
      const len = getActiveCards().length || 1;
      fcIndex = (fcIndex - 1 + len) % len;
      fcFlipped = false;
      renderFlashcard();
    });
    $("t2-fc-next").addEventListener("click", () => {
      const len = getActiveCards().length || 1;
      fcIndex = (fcIndex + 1) % len;
      fcFlipped = false;
      renderFlashcard();
    });

    $("t2-add-note").addEventListener("click", () => {
      const inp = $("t2-note-input");
      const val = inp.value.trim();
      if (!val) return;
      state.notes.unshift({ text: val, course: activeCourse ? activeCourse.title : "", ts: Date.now() });
      inp.value = "";
      persist();
      renderSaved();
      toast("تم حفظ الملاحظة");
    });

    $("t2-rep-lec").addEventListener("click", () => {
      const rep = BACKEND.reportError({
        course: activeCourse ? activeCourse.title : "",
        lecture: activeLectureMeta ? activeLectureMeta.title : "",
        targetId: activeLectureData ? activeLectureData.id : "lecture"
      });
      window.open(rep.url, "_blank", "noopener");
    });

    $("t2-rep-q").addEventListener("click", () => {
      const q = quizList[quizIndex];
      const rep = BACKEND.reportError({
        course: activeCourse ? activeCourse.title : "",
        lecture: activeLectureMeta ? activeLectureMeta.title : "",
        targetId: q ? q.id : "question"
      });
      window.open(rep.url, "_blank", "noopener");
    });

    $("t2-export-backup").addEventListener("click", () => {
      const code = btoa(unescape(encodeURIComponent(JSON.stringify(state))));
      copyText(code, "تم نسخ كود النسخ الاحتياطي بنجاح");
    });

    $("t2-import-backup").addEventListener("click", () => {
      const raw = $("t2-import-input").value.trim();
      if (!raw) return;
      try {
        const decoded = JSON.parse(decodeURIComponent(escape(atob(raw))));
        state = Object.assign({}, DEFAULT_STATE, decoded);
        persist();
        setTheme(state.theme);
        applyTypography();
        renderStreakBar();
        renderCourses();
        renderSaved();
        $("t2-import-input").value = "";
        toast("تمت استعادة تقدمك بنجاح");
      } catch (e) {
        toast("كود الاستعادة غير صالح.");
      }
    });

    document.addEventListener("keydown", (e) => {
      if (e.target.tagName === "INPUT" || e.target.tagName === "TEXTAREA") return;
      const quizActive = $("t2-view-quiz").classList.contains("is-active");
      const cardsActive = $("t2-view-cards").classList.contains("is-active");
      if (quizActive && quizIndex < quizList.length) {
        const q = quizList[quizIndex];
        const num = Number(e.key);
        if (num >= 1 && num <= q.options.length && quizAnswers[q.id] === undefined) {
          quizAnswers[q.id] = num - 1;
          saveQuizSession();
          renderQuiz();
        } else if (e.key === "ArrowLeft" && quizIndex < quizList.length) {
          quizIndex++;
          if (quizIndex < quizList.length) saveQuizSession();
          renderQuiz();
        } else if (e.key === "ArrowRight" && quizIndex > 0) {
          quizIndex--;
          saveQuizSession();
          renderQuiz();
        }
      } else if (cardsActive && e.code === "Space") {
        e.preventDefault();
        flip();
      }
    });
  }

  /* ---------- تشغيل المنصة ---------- */
  const urlParams = new URLSearchParams(window.location.search);
  const secretKey = CFG.draftSecretParam || "preview";
  const secretVal = CFG.draftSecretValue || "t2-admin-2026";
  if (urlParams.get(secretKey) === secretVal) {
    draftMode = true;
    $("t2-draft-indicator").style.display = "inline-flex";
    $("t2-exit-draft").style.display = "inline-flex";
  }

  applyBrand();
  setTheme(state.theme);
  applyTypography();
  updateStreak();
  initAnnouncement();
  initClarity();
  bindEvents();
  renderSaved();
  initPWA();
  loadCatalog();
})();
