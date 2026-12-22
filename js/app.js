/* =========================================================
   js/app.js — المحرك الرئيسي لمنصة T2 الأكاديمية (v1.0.3)
   - تحقق فعلي من كاش الأوفلاين (CONTENT_CACHE) عند الإقلاع
   - تنزيل بتقدم حي ومهلة لكل ملف واستكمال الملفات الناقصة فقط
   - استيراد ذري مفحوص للنسخة الاحتياطية مع استبعاد offlineCourses
   - وسم تلقائي للمحتوى التجريبي (isDemo)
   ========================================================= */
(function () {
  "use strict";

  const CFG = window.T2_CONFIG || {};
  const FEAT = CFG.features || {};
  const CONTENT_CACHE = CFG.contentCacheName || "t2-content-cache-v1";
  const PER_FILE_TIMEOUT_MS = 15000;
  const BACKEND = window.T2_BACKEND;
  const U = window.T2_UTILS;
  const QUIZ = window.T2_QUIZ;

  const DEFAULT_STATE = {
    studentName: "",
    selectedTerm: "y1-s2",
    theme: CFG.defaultTheme || "dark",
    fontScale: 1,
    lineHeight: "1.75",
    dataSaver: false,
    shuffleQuiz: false,
    lastCourseId: "",
    lastLectureId: "",
    lastView: "lecture",
    dismissedAnnId: "",
    streakDays: 0,
    lastStudyDate: "",
    masteredIds: [],
    offlineCourses: [],
    reviewedLectures: [],
    completedQuizzes: {},
    quizSessions: {},
    mistakes: [],
    quizHistory: [],
    bookmarkedQs: [],
    savedBlocks: [],
    notes: []
  };

  let state = BACKEND.loadLocalState(DEFAULT_STATE);
  let draftMode = false;
  let catalog = null;
  let activeCourse = null;
  let activeLectureMeta = null;
  let activeLectureData = null;
  let lectureCache = {};
  let lectureRequestId = 0;
  // { [courseId]: { status: "idle"|"loading"|"ready"|"partial"|"error", done: 0, total: 0, missing: 0 } }
  let offlineStatusMap = {};
  let summaryMode = false;
  let fcIndex = 0;
  let fcFlipped = false;
  let deferredInstallPrompt = null;
  let pendingReportPayload = null;
  let waitingSW = null;

  const $ = (id) => document.getElementById(id);

  function toast(msg) {
    const el = $("t2-toast");
    if (!el) return;
    el.textContent = msg;
    el.classList.add("is-show");
    clearTimeout(window.__t2ToastTimer);
    window.__t2ToastTimer = setTimeout(() => el.classList.remove("is-show"), 2800);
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

  /* ---------- عدّاد الاستمرارية المحلي (بالتوقيت المحلي وعند نشاط دراسي فعلي فقط) ---------- */
  function recordStudyActivity() {
    if (!FEAT.localStreak) return;
    const today = U.getLocalDateKey();
    if (!state.lastStudyDate) {
      state.lastStudyDate = today;
      state.streakDays = 1;
      persist();
    } else if (state.lastStudyDate !== today) {
      const diff = U.diffLocalDays(state.lastStudyDate, today);
      state.streakDays = diff === 1 ? (state.streakDays || 1) + 1 : 1;
      state.lastStudyDate = today;
      persist();
    }
    renderPortalStats();
  }

  /* ---------- ربط كل مفاتيح T2_CONFIG.features بالواجهة ---------- */
  function applyFeatureFlags() {
    if (!FEAT.globalSearch && $("t2-search-wrap")) $("t2-search-wrap").style.display = "none";
    if (!FEAT.flashcards) {
      if ($("t2-nav-cards-side")) $("t2-nav-cards-side").style.display = "none";
      if ($("t2-nav-cards-mob")) $("t2-nav-cards-mob").style.display = "none";
    }
    if (!FEAT.localStreak && $("t2-streak-wrap")) $("t2-streak-wrap").style.display = "none";
    if (!FEAT.quickSession && $("t2-quick-15-btn")) $("t2-quick-15-btn").style.display = "none";
    if (!FEAT.mistakesBook) {
      if ($("t2-mistakes-panel")) $("t2-mistakes-panel").style.display = "none";
      if ($("t2-mistakes-stat-wrap")) $("t2-mistakes-stat-wrap").style.display = "none";
      if ($("t2-q-mistakes-exam")) $("t2-q-mistakes-exam").style.display = "none";
    }
    if (!FEAT.reportError) {
      if ($("t2-rep-lec")) $("t2-rep-lec").style.display = "none";
      if ($("t2-rep-q")) $("t2-rep-q").style.display = "none";
    }
    if (!FEAT.deepLinks) {
      if ($("t2-share-lec")) $("t2-share-lec").style.display = "none";
      if ($("t2-share-q")) $("t2-share-q").style.display = "none";
    }
    if (!FEAT.shuffleQuiz && $("t2-q-shuffle")) $("t2-q-shuffle").style.display = "none";
    if (!FEAT.comprehensiveQuiz && $("t2-q-course-exam")) $("t2-q-course-exam").style.display = "none";
    if (!FEAT.quizTimer && $("t2-q-timer-toggle")) $("t2-q-timer-toggle").style.display = "none";
    if (!FEAT.focusMode) {
      if ($("t2-focus-lec")) $("t2-focus-lec").style.display = "none";
      if ($("t2-focus-quiz")) $("t2-focus-quiz").style.display = "none";
      if ($("t2-focus-top")) $("t2-focus-top").style.display = "none";
    }
    if (!FEAT.dataSaver && $("t2-data-saver-row")) $("t2-data-saver-row").style.display = "none";
  }

  /* ---------- بطاقة الترحيب الإلزامية لأول زيارة (بدون زر تخطي) ---------- */
  function initWelcomeOnboarding() {
    const sel = $("t2-welcome-term");
    const terms = CFG.availableTerms || [{ id: "y1-s2", label: CFG.defaultTermLabel || "المستوى الأول — الترم الثاني" }];
    if (sel) {
      sel.innerHTML = "";
      terms.forEach((t) => {
        const opt = document.createElement("option");
        opt.value = t.id;
        opt.textContent = t.label;
        if (t.id === state.selectedTerm) opt.selected = true;
        sel.appendChild(opt);
      });
    }

    updateWelcomeGreeting();
    if ($("t2-edit-name")) $("t2-edit-name").value = state.studentName || "";

    if (!state.studentName || !state.studentName.trim()) {
      $("t2-welcome-modal").classList.add("is-open");
      setTimeout(() => { if ($("t2-welcome-name")) $("t2-welcome-name").focus(); }, 60);
    }

    if ($("t2-welcome-form")) {
      $("t2-welcome-form").addEventListener("submit", (e) => {
        e.preventDefault();
        const name = ($("t2-welcome-name").value || "").trim();
        if (name.length < 2) {
          toast("يرجى كتابة اسمك للدخول (حرفان على الأقل).");
          return;
        }
        state.studentName = name;
        state.selectedTerm = ($("t2-welcome-term") && $("t2-welcome-term").value) || "y1-s2";
        persist();
        $("t2-welcome-modal").classList.remove("is-open");
        if ($("t2-edit-name")) $("t2-edit-name").value = name;
        updateWelcomeGreeting();
        updateWhatsAppLinks();
        toast("مرحباً بك يا باشمهندس " + name);
      });
    }

    if ($("t2-save-name")) {
      $("t2-save-name").addEventListener("click", () => {
        const name = ($("t2-edit-name").value || "").trim();
        if (name.length < 2) {
          toast("اكتب اسماً صالحاً (حرفان على الأقل).");
          return;
        }
        state.studentName = name;
        persist();
        updateWelcomeGreeting();
        updateWhatsAppLinks();
        toast("تم تحديث اسمك إلى: " + name);
      });
    }
  }

  function updateWelcomeGreeting() {
    const el = $("t2-welcome-greeting");
    if (!el) return;
    const name = (state.studentName || "").trim();
    el.textContent = name ? ("مرحباً بك يا باشمهندس " + name) : "مرحباً بك يا باشمهندس";
  }

  /* ---------- Microsoft Clarity الاختياري ---------- */
  function initClarity() {
    const id = (CFG.clarityId || "").trim();
    if (!id || state.dataSaver) return;
    (function (c, l, a, r, i, t, y) {
      c[a] = c[a] || function () { (c[a].q = c[a].q || []).push(arguments); };
      t = l.createElement(r); t.async = 1; t.src = "https://www.clarity.ms/tag/" + i;
      y = l.getElementsByTagName(r)[0]; y.parentNode.insertBefore(t, y);
    })(window, document, "clarity", "script", id);
  }

  /* ---------- شريط الإعلان السريع ---------- */
  function initAnnouncement() {
    const ann = CFG.announcement;
    const bar = $("t2-ann-bar");
    if (!bar || !ann || !ann.enabled || !ann.text) return;
    if (state.dismissedAnnId === ann.id) return;
    $("t2-ann-text").textContent = ann.text;
    const link = $("t2-ann-link");
    const safeHref = U.sanitizeUrl(ann.linkUrl);
    if (ann.linkText && safeHref) {
      link.textContent = ann.linkText;
      link.href = safeHref;
      link.style.display = "inline";
    }
    bar.style.display = "flex";
    $("t2-ann-close").addEventListener("click", () => {
      bar.style.display = "none";
      state.dismissedAnnId = ann.id;
      persist();
    });
  }

  /* ---------- الهوية وأوضاع الرؤية ووضع البيانات المحدودة ---------- */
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
      lecture: activeLectureMeta ? activeLectureMeta.title : "",
      studentName: state.studentName || ""
    });
    if ($("t2-wa-side")) $("t2-wa-side").href = url;
    if ($("t2-wa-modal")) $("t2-wa-modal").href = url;
  }

  function setTheme(theme) {
    state.theme = theme;
    document.documentElement.setAttribute("data-theme", theme);
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute("content", theme === "light" ? "#f8f7f4" : theme === "warm" ? "#191512" : "#0d0e14");
    const labels = { dark: "داكن", light: "نهاري", warm: "دافئ" };
    if ($("t2-cycle-theme")) $("t2-cycle-theme").textContent = labels[theme] || "داكن";
    document.querySelectorAll("[data-t2-theme]").forEach((b) => b.classList.toggle("is-active", b.dataset.t2Theme === theme));
    persist();
  }

  function applyTypography() {
    document.documentElement.style.setProperty("--t2-font-scale", String(state.fontScale || 1));
    document.documentElement.style.setProperty("--t2-line-height", String(state.lineHeight || "1.75"));
    document.querySelectorAll("[data-t2-lh]").forEach((b) => b.classList.toggle("is-active", b.dataset.t2Lh === String(state.lineHeight)));
  }

  function applyDataSaver() {
    document.documentElement.setAttribute("data-data-saver", state.dataSaver ? "true" : "false");
    if ($("t2-data-saver-toggle")) $("t2-data-saver-toggle").checked = Boolean(state.dataSaver);
  }

  function toggleFocusMode(force) {
    if (!FEAT.focusMode) return;
    const on = typeof force === "boolean" ? force : !document.body.classList.contains("t2-focus-mode");
    document.body.classList.toggle("t2-focus-mode", on);
  }

  /* ---------- التنقل بين التبويبات ---------- */
  function setTab(tab) {
    if (tab === "cards" && !FEAT.flashcards) tab = "portal";
    document.querySelectorAll(".t2-view").forEach((v) => v.classList.remove("is-active"));
    const target = $("t2-view-" + tab);
    if (target) target.classList.add("is-active");
    document.querySelectorAll("[data-t2-tab]").forEach((b) => b.classList.toggle("is-active", b.dataset.t2Tab === tab));
    if ($("t2-focus-top")) {
      $("t2-focus-top").style.display = (FEAT.focusMode && (tab === "lecture" || tab === "quiz")) ? "inline-flex" : "none";
    }
    if (tab === "lecture" || tab === "quiz") {
      state.lastView = tab;
      persist();
    } else {
      toggleFocusMode(false);
    }
    if (tab === "saved") renderSaved();
    if (tab === "portal") {
      renderPortalStats();
      renderResumeCard();
      renderCourses($("t2-search") ? $("t2-search").value : "");
    }
    window.scrollTo({ top: 0, behavior: state.dataSaver ? "auto" : "smooth" });
  }

  /* ---------- وضع المسودة عبر الرابط السري فقط ---------- */
  function checkSecretDraftParam() {
    const params = new URLSearchParams(window.location.search);
    const key = CFG.draftSecretParam || "preview";
    const val = CFG.draftSecretValue || "t2-admin-2026";
    if (params.get(key) === val) {
      draftMode = true;
      sessionStorage.setItem("t2_draft_session", "1");
    } else if (sessionStorage.getItem("t2_draft_session") === "1") {
      draftMode = true;
    }
    if ($("t2-draft-indicator")) $("t2-draft-indicator").style.display = draftMode ? "inline-flex" : "none";
    if ($("t2-exit-draft")) $("t2-exit-draft").style.display = draftMode ? "inline-flex" : "none";
  }

  /* ---------- تحميل الفهرس والمحاضرات ---------- */
  async function loadCatalog() {
    const res = await fetch(CFG.catalogPath || "data/catalog.json");
    if (!res.ok) throw new Error("تعذر تحميل فهرس المقررات.");
    catalog = await res.json();
    if ($("t2-crumb-term") && catalog.termLabel) $("t2-crumb-term").textContent = catalog.termLabel;
    if ($("t2-hero-sub") && catalog.termLabel) $("t2-hero-sub").textContent = catalog.termLabel + " • " + (catalog.major || "تقنية المعلومات");
    populateMistakesCourseFilter();
  }

  async function loadLectureFile(filePath) {
    if (lectureCache[filePath]) return lectureCache[filePath];
    const res = await fetch(filePath);
    if (!res.ok) throw new Error("فشل تحميل المحاضرة: " + filePath);
    const json = await res.json();
    const errs = U.validateLectureSchema(json);
    if (errs.length) throw new Error(errs[0]);
    lectureCache[filePath] = json;
    return json;
  }

  function prefetchNextLecture() {
    if (state.dataSaver || !FEAT.smartPrefetch || !activeCourse || !activeLectureMeta) return;
    const list = activeCourse.lectures || [];
    const idx = list.findIndex((l) => l.id === activeLectureMeta.id);
    const next = list[idx + 1];
    if (!next || !next.file || lectureCache[next.file]) return;
    const runner = () => { loadLectureFile(next.file).catch(() => {}); };
    if ("requestIdleCallback" in window) window.requestIdleCallback(runner);
    else setTimeout(runner, 900);
  }

  /* ---------- التحقق الفعلي من كاش الأوفلاين عند الإقلاع (بدون مسح بيانات الطالب عند فشل الفحص) ---------- */
  async function verifyOfflineCoursesInCache() {
    if (!catalog || !("caches" in window)) return;
    try {
      const contentCache = await caches.open(CONTENT_CACHE);
      const verifiedReadyIds = [];
      for (const c of (catalog.courses || [])) {
        const urls = (c.lectures || []).map((l) => l.file).filter(Boolean);
        if (!urls.length) continue;
        let cachedCount = 0;
        for (const u of urls) {
          const hit = await contentCache.match(u);
          if (hit && hit.ok) cachedCount++;
        }
        if (cachedCount === urls.length) {
          offlineStatusMap[c.id] = { status: "ready", done: cachedCount, total: urls.length, missing: 0 };
          verifiedReadyIds.push(c.id);
        } else if (cachedCount > 0) {
          offlineStatusMap[c.id] = { status: "partial", done: cachedCount, total: urls.length, missing: urls.length - cachedCount };
        } else {
          offlineStatusMap[c.id] = { status: "idle", done: 0, total: urls.length, missing: urls.length };
        }
      }
      state.offlineCourses = verifiedReadyIds;
      persist();
    } catch (e) {
      // إذا تعذر فحص الكاش مؤقتاً، نحتفظ بحالة الطالب كما هي ولا نمسحها
    }
  }

  /* ---------- إحصائيات البوابة والتقدم ---------- */
  function isLectureCompleted(lecId) {
    return (state.completedQuizzes && state.completedQuizzes[lecId] !== undefined)
      || (Array.isArray(state.reviewedLectures) && state.reviewedLectures.includes(lecId));
  }

  function getCourseProgress(course) {
    const total = (course.lectures || []).length;
    if (!total) return 0;
    let done = 0;
    course.lectures.forEach((l) => { if (isLectureCompleted(l.id)) done++; });
    return Math.round((done / total) * 100);
  }

  function renderPortalStats() {
    if ($("t2-streak-pill")) $("t2-streak-pill").textContent = (state.streakDays || 0) + " يوم";
    if ($("t2-stat-mistakes")) $("t2-stat-mistakes").textContent = String((state.mistakes || []).length);
    if (!catalog) return;
    const published = catalog.courses.filter((c) => c.status !== "draft");
    let totalLecs = 0;
    let doneLecs = 0;
    published.forEach((c) => {
      (c.lectures || []).forEach((l) => {
        totalLecs++;
        if (isLectureCompleted(l.id)) doneLecs++;
      });
    });
    const pct = totalLecs ? Math.round((doneLecs / totalLecs) * 100) : 0;
    if ($("t2-stat-progress")) $("t2-stat-progress").textContent = pct + "%";
  }

  function renderResumeCard() {
    const card = $("t2-resume-card");
    if (!card || !catalog || !state.lastCourseId) return;
    const c = catalog.courses.find((x) => x.id === state.lastCourseId);
    if (!c || (c.status === "draft" && !draftMode)) return;
    const l = (c.lectures || []).find((x) => x.id === state.lastLectureId) || (c.lectures && c.lectures[0]);
    if (!l) return;
    const modeLabel = state.lastView === "quiz" ? "الاختبار التفاعلي" : l.title;
    $("t2-resume-title").textContent = "تابع مذاكرتك: " + c.title;
    $("t2-resume-sub").textContent = modeLabel;
    card.style.display = "flex";
  }

  /* ---------- البحث الذكي المرن ---------- */
  function searchInCachedLectures(normQ) {
    const hits = [];
    (catalog.courses || []).forEach((c) => {
      if (c.status === "draft" && !draftMode) return;
      (c.lectures || []).forEach((l) => {
        if (U.normalizeArabic(l.title).includes(normQ) || U.normalizeArabic(l.shortTitle || "").includes(normQ)) {
          hits.push({ courseId: c.id, lectureId: l.id, label: c.title + " › " + l.title, kind: "عنوان محاضرة" });
          return;
        }
        const cached = lectureCache[l.file];
        if (!cached) return;
        const inBlocks = (cached.blocks || []).some((b) => U.normalizeArabic(b.text).includes(normQ));
        const inGloss = Object.keys(cached.glossary || {}).some((k) => U.normalizeArabic(k).includes(normQ) || U.normalizeArabic(cached.glossary[k]).includes(normQ));
        const inQs = (cached.questions || []).some((q) => U.normalizeArabic(q.q).includes(normQ));
        if (inBlocks || inGloss || inQs) {
          hits.push({
            courseId: c.id,
            lectureId: l.id,
            label: c.title + " › " + l.title,
            kind: inGloss ? "مصطلح" : inQs ? "سؤال" : "محتوى المحاضرة"
          });
        }
      });
    });
    return hits;
  }

  async function expandSearchAcrossAllLectures(query) {
    if (!catalog) return;
    const files = [];
    catalog.courses.forEach((c) => {
      if (c.status === "draft" && !draftMode) return;
      (c.lectures || []).forEach((l) => { if (l.file && !lectureCache[l.file]) files.push(l.file); });
    });
    if (!files.length) {
      toast("تم فحص كل المحاضرات المتاحة بالفعل.");
      return;
    }
    toast("جارٍ فحص محتوى باقي المحاضرات...");
    await Promise.all(files.map((f) => loadLectureFile(f).catch(() => null)));
    renderCourses(query);
  }

  function renderCourses(query) {
    const box = $("t2-course-list");
    const resBox = $("t2-search-results");
    if (!catalog || !box) return;
    const normQ = U.normalizeArabic(query || "");

    const visibleCourses = catalog.courses.filter((c) => {
      if (c.status === "draft" && !draftMode) return false;
      if (!normQ) return true;
      return U.normalizeArabic(c.title).includes(normQ)
        || (c.lectures || []).some((l) => U.normalizeArabic(l.title).includes(normQ));
    });

    if (normQ && resBox && FEAT.globalSearch) {
      const hits = searchInCachedLectures(normQ);
      resBox.style.display = "flex";
      resBox.innerHTML = "";
      const head = document.createElement("div");
      head.style.cssText = "display:flex; justify-content:space-between; align-items:center; gap:8px; flex-wrap:wrap;";
      const title = document.createElement("strong");
      title.style.fontSize = "12.5px";
      title.textContent = hits.length ? ("نتائج البحث (" + hits.length + "):") : "لا توجد نتائج مباشرة في المحاضرات المحمّلة.";
      head.appendChild(title);

      const deepBtn = document.createElement("button");
      deepBtn.className = "t2-icon-btn";
      deepBtn.textContent = "توسيع البحث داخل كل المحاضرات";
      deepBtn.addEventListener("click", () => expandSearchAcrossAllLectures(query));
      head.appendChild(deepBtn);
      resBox.appendChild(head);

      hits.forEach((h) => {
        const row = document.createElement("div");
        row.className = "t2-saved-item";
        const span = document.createElement("span");
        span.textContent = h.label + " (" + h.kind + ")";
        const btn = document.createElement("button");
        btn.className = "t2-icon-btn";
        btn.textContent = "فتح";
        btn.addEventListener("click", () => openCourse(h.courseId, h.lectureId, true));
        row.appendChild(span);
        row.appendChild(btn);
        resBox.appendChild(row);
      });
    } else if (resBox) {
      resBox.style.display = "none";
    }

    if (!visibleCourses.length) {
      box.innerHTML = '<p class="t2-muted">لا توجد مقررات مطابقة للبحث. جرّب كلمة أقصر أو استخدم زر «توسيع البحث».</p>';
      return;
    }

    box.innerHTML = visibleCourses.map((c) => {
      const lecCount = (c.lectures || []).length;
      const isOfflineState = state.offlineCourses.includes(c.id);
      const info = offlineStatusMap[c.id] || { status: isOfflineState ? "ready" : "idle", done: 0, total: lecCount, missing: lecCount };
      const st = info.status;
      const pct = getCourseProgress(c);
      const sizeTxt = c.sizeKb ? ("الحجم: ~" + c.sizeKb + " KB") : "";
      const updTxt = c.updatedAt ? ("تحديث: " + c.updatedAt) : "";

      let statusPill = '<span class="t2-pill">أونلاين</span>';
      if (c.status === "draft") statusPill = '<span class="t2-pill amber">مسودة للمدير</span>';
      else if (st === "loading") statusPill = '<span class="t2-pill amber">التنزيل جارٍ (' + info.done + "/" + info.total + ")</span>";
      else if (st === "ready") statusPill = '<span class="t2-pill ok">جاهزة بدون إنترنت</span>';
      else if (st === "partial") statusPill = '<span class="t2-pill amber">محفوظ جزئياً (' + info.done + "/" + info.total + ")</span>";
      else if (st === "error") statusPill = '<span class="t2-pill err">تعذر التنزيل</span>';

      const demoPill = c.isDemo ? '<span class="t2-pill amber">بيانات تجريبية</span>' : "";

      let dlLabel = "تنزيل للأوفلاين";
      if (st === "loading") dlLabel = "جارٍ التنزيل (" + info.done + "/" + info.total + ")...";
      else if (st === "ready") dlLabel = "محفوظ أوفلاين";
      else if (st === "partial" || (st === "error" && info.missing > 0)) dlLabel = "استكمال التنزيل (باقي " + info.missing + ")";

      return (
        '<article class="t2-course-row ' + (c.status === "draft" ? "is-draft" : "") + '">' +
        '<div class="t2-course-lead">' +
        '<div class="t2-course-icon">' + U.icon(c.icon || "book", 20) + "</div>" +
        '<div class="t2-course-info">' +
        '<div class="t2-course-title"><span>' + U.escapeHtml(c.title) + "</span>" + demoPill + statusPill + "</div>" +
        '<div class="t2-course-meta">' +
        "<span>" + lecCount + " محاضرة</span>" +
        "<span>الإنجاز: " + pct + "%</span>" +
        (sizeTxt ? "<span>" + U.escapeHtml(sizeTxt) + "</span>" : "") +
        (updTxt ? "<span>" + U.escapeHtml(updTxt) + "</span>" : "") +
        "</div>" +
        '<div class="t2-progress"><span style="width:' + pct + '%"></span></div>' +
        "</div></div>" +
        '<div style="display:flex; gap:8px; flex-wrap:wrap;">' +
        '<button class="t2-btn primary" data-open-course="' + U.escapeHtml(c.id) + '">فتح المقرر</button>' +
        (FEAT.offlineDownload && lecCount > 0
          ? '<button class="t2-btn" data-offline-course="' + U.escapeHtml(c.id) + '"' + (st === "loading" ? " disabled" : "") + ">" +
            U.icon(st === "ready" ? "check" : "download", 15) +
            "<span>" + dlLabel + "</span></button>"
          : "") +
        "</div></article>"
      );
    }).join("");

    box.querySelectorAll("[data-open-course]").forEach((btn) => {
      btn.addEventListener("click", () => openCourse(btn.dataset.openCourse, "", true));
    });
    box.querySelectorAll("[data-offline-course]").forEach((btn) => {
      btn.addEventListener("click", () => downloadCourseOffline(btn.dataset.offlineCourse));
    });
  }

  /* ---------- تنزيل المقرر للأوفلاين بتقدم حي ومهلة متجددة لكل ملف واستكمال الناقص ---------- */
  async function fetchWithTimeout(url, timeoutMs) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      return await fetch(url, { cache: "no-cache", signal: controller.signal });
    } finally {
      clearTimeout(timer);
    }
  }

  function cacheUrlsWithProgress(urls, onProgress) {
    // 1) إذا كان Service Worker مسيطراً، نستخدم MessageChannel مع تقدم حي ومهلة متجددة
    if (navigator.serviceWorker && navigator.serviceWorker.controller) {
      return new Promise((resolve) => {
        const mc = new MessageChannel();
        let inactivityTimer = null;
        const resetTimer = () => {
          clearTimeout(inactivityTimer);
          inactivityTimer = setTimeout(() => {
            resolve({ ok: false, cached: 0, failed: urls.length, total: urls.length, timedOut: true });
          }, PER_FILE_TIMEOUT_MS + 6000);
        };
        resetTimer();
        mc.port1.onmessage = (ev) => {
          const msg = ev.data || {};
          if (msg.type === "progress") {
            resetTimer();
            if (onProgress) onProgress(msg.done, msg.total, msg.cached, msg.failed);
          } else if (msg.type === "done") {
            clearTimeout(inactivityTimer);
            resolve(msg);
          }
        };
        navigator.serviceWorker.controller.postMessage({ type: "CACHE_URLS", urls: urls, onlyMissing: true }, [mc.port2]);
      });
    }

    // 2) Fallback مباشر إلى CONTENT_CACHE عند أول زيارة قبل سيطرة SW (بنفس المهلة لكل ملف والتقدم الحي)
    return (async () => {
      if (!("caches" in window)) return { ok: false, cached: 0, failed: urls.length, total: urls.length };
      const cache = await caches.open(CONTENT_CACHE);
      const total = urls.length;
      let done = 0;
      let cached = 0;
      let failed = 0;
      for (const u of urls) {
        try {
          const hit = await cache.match(u);
          if (hit && hit.ok) {
            cached++;
          } else {
            const res = await fetchWithTimeout(u, PER_FILE_TIMEOUT_MS);
            if (!res || !res.ok) throw new Error("HTTP");
            await cache.put(u, res.clone());
            cached++;
          }
        } catch (e) {
          failed++;
        }
        done++;
        if (onProgress) onProgress(done, total, cached, failed);
      }
      return { ok: failed === 0 && cached === total && total > 0, cached, failed, total };
    })();
  }

  async function downloadCourseOffline(courseId) {
    if (!FEAT.offlineDownload) return;
    const course = catalog.courses.find((c) => c.id === courseId);
    if (!course) return;
    const urls = (course.lectures || []).map((l) => l.file).filter(Boolean);
    if (!urls.length) {
      toast("لا توجد محاضرات للتنزيل في هذا المقرر بعد.");
      return;
    }

    offlineStatusMap[courseId] = { status: "loading", done: 0, total: urls.length, missing: urls.length };
    renderCourses($("t2-search") ? $("t2-search").value : "");

    try {
      const result = await cacheUrlsWithProgress(urls, (done, total, cached) => {
        offlineStatusMap[courseId] = { status: "loading", done: done, total: total, missing: Math.max(0, total - cached) };
        renderCourses($("t2-search") ? $("t2-search").value : "");
      });

      if (result.ok) {
        offlineStatusMap[courseId] = { status: "ready", done: result.total, total: result.total, missing: 0 };
        if (!state.offlineCourses.includes(courseId)) {
          state.offlineCourses.push(courseId);
          persist();
        }
        renderCourses($("t2-search") ? $("t2-search").value : "");
        toast('اكتمل تنزيل "' + course.title + '" (' + result.cached + "/" + result.total + ") — جاهز بدون إنترنت.");
      } else {
        const missing = Math.max(1, result.total - result.cached);
        offlineStatusMap[courseId] = {
          status: result.cached > 0 ? "partial" : "error",
          done: result.cached,
          total: result.total,
          missing: missing
        };
        state.offlineCourses = state.offlineCourses.filter((id) => id !== courseId);
        persist();
        renderCourses($("t2-search") ? $("t2-search").value : "");
        toast("تعذر إكمال تنزيل كل الملفات (تم حفظ " + result.cached + " من " + result.total + ") — اضغط لاستكمال الناقص.");
      }
    } catch (e) {
      offlineStatusMap[courseId] = { status: "error", done: 0, total: urls.length, missing: urls.length };
      renderCourses($("t2-search") ? $("t2-search").value : "");
      toast("تعذر حفظ المقرر للأوفلاين — تحقق من اتصالك وحاول مجدداً.");
    }
  }

  async function clearOfflineContentCache() {
    try {
      if (navigator.serviceWorker && navigator.serviceWorker.controller) {
        await new Promise((resolve) => {
          const mc = new MessageChannel();
          const t = setTimeout(resolve, 4000);
          mc.port1.onmessage = () => { clearTimeout(t); resolve(); };
          navigator.serviceWorker.controller.postMessage({ type: "CLEAR_CONTENT_CACHE" }, [mc.port2]);
        });
      }
      if ("caches" in window) await caches.delete(CONTENT_CACHE);
      lectureCache = {};
      state.offlineCourses = [];
      offlineStatusMap = {};
      persist();
      renderCourses($("t2-search") ? $("t2-search").value : "");
      toast("تم مسح كاش المحاضرات مع الحفاظ الكامل على تقدمك وملاحظاتك.");
    } catch (e) {
      toast("تعذر مسح كاش المحاضرات حالياً.");
    }
  }

  /* ---------- فتح مقرر ومحاضرة ---------- */
  async function openCourse(courseId, lectureId, switchTab) {
    const course = catalog.courses.find((c) => c.id === courseId);
    if (!course) return;
    if (course.status === "draft" && !draftMode) {
      toast("هذا المقرر ما زال في وضع المسودة وغير متاح حالياً.");
      return;
    }
    activeCourse = course;
    state.lastCourseId = course.id;
    $("t2-active-course").textContent = course.title;

    if ($("t2-lec-demo-badge")) {
      $("t2-lec-demo-badge").style.display = course.isDemo ? "inline-flex" : "none";
    }

    const lectures = course.lectures || [];
    const targetLec = lectures.find((l) => l.id === lectureId) || lectures[0];
    renderCourseStrip(course, targetLec ? targetLec.id : "");

    if (!targetLec) {
      activeLectureMeta = null;
      activeLectureData = null;
      state.lastLectureId = "";
      persist();
      updateWhatsAppLinks();
      $("t2-lec-title").textContent = course.title;
      $("t2-lec-meta").textContent = "لا توجد محاضرات مضافة بعد لهذا المقرر.";
      $("t2-lec-toc").style.display = "none";
      $("t2-lec-blocks").innerHTML = "";
      QUIZ.reset();
      setupFlashcards();
      if (switchTab) setTab("lecture");
      return;
    }

    await openLecture(targetLec, switchTab);
  }

  function renderCourseStrip(course, activeLecId) {
    const pills = $("t2-lecture-pills");
    const drives = $("t2-drive-links");
    pills.innerHTML = (course.lectures || []).map((l) =>
      '<button class="t2-icon-btn ' + (l.id === activeLecId ? "is-active" : "") + '" data-pick-lec="' + U.escapeHtml(l.id) + '">' +
      U.escapeHtml(l.shortTitle || l.title) + "</button>"
    ).join("");
    pills.querySelectorAll("[data-pick-lec]").forEach((b) => {
      b.addEventListener("click", () => {
        const found = course.lectures.find((x) => x.id === b.dataset.pickLec);
        if (found) openLecture(found, false);
      });
    });

    drives.innerHTML = (course.driveResources || []).map((r) => {
      const safe = U.sanitizeUrl(r.url);
      if (!safe) return "";
      return '<a class="t2-icon-btn" href="' + U.escapeHtml(safe) + '" target="_blank" rel="noopener">' + U.icon("folder", 14) + "<span>" + U.escapeHtml(r.label) + "</span></a>";
    }).join("");
  }

  async function openLecture(lecMeta, switchTab) {
    const reqId = ++lectureRequestId;
    activeLectureMeta = lecMeta;
    state.lastLectureId = lecMeta.id;
    summaryMode = false;
    if ($("t2-lec-summary-btn")) $("t2-lec-summary-btn").classList.remove("is-active");
    persist();
    updateWhatsAppLinks();
    renderCourseStrip(activeCourse, lecMeta.id);

    $("t2-lec-blocks").innerHTML = '<div class="t2-skel" style="margin-bottom:10px;"></div><div class="t2-skel"></div>';
    try {
      const loaded = await loadLectureFile(lecMeta.file);
      if (reqId !== lectureRequestId) return;
      activeLectureData = loaded;
      renderLectureView();
      QUIZ.setupLectureQuiz(true);
      setupFlashcards();
      prefetchNextLecture();
      if (switchTab) setTab("lecture");
    } catch (err) {
      if (reqId !== lectureRequestId) return;
      toast(err.message || "تعذر فتح المحاضرة.");
    }
  }

  /* ---------- ورقة المحاضرة ---------- */
  function highlightTerms(text, glossary) {
    let html = U.escapeHtml(text);
    if (!FEAT.glossary) return html;
    Object.keys(glossary || {}).forEach((term) => {
      const safeTerm = U.escapeHtml(term);
      if (!safeTerm) return;
      const regex = new RegExp(safeTerm.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "g");
      html = html.replace(regex, '<span class="t2-term" data-term="' + safeTerm + '">' + safeTerm + "</span>");
    });
    return html;
  }

  function renderLectureView() {
    if (!activeLectureData || !activeLectureMeta) return;
    $("t2-lec-title").textContent = activeLectureData.title;
    const metaParts = [
      activeLectureData.doctor || "د. المادة",
      activeLectureData.cohort || "تقنية المعلومات — المستوى الأول"
    ];
    if (activeLectureData.unit) metaParts.push(activeLectureData.unit);
    if (activeLectureData.updatedAt) metaParts.push("آخر تحديث: " + activeLectureData.updatedAt);
    if (activeLectureData.source) metaParts.push("المصدر: " + activeLectureData.source);
    $("t2-lec-meta").textContent = metaParts.join(" • ");

    const reviewed = Array.isArray(state.reviewedLectures) && state.reviewedLectures.includes(activeLectureMeta.id);
    if ($("t2-mark-reviewed")) {
      $("t2-mark-reviewed").classList.toggle("is-active", reviewed);
      $("t2-mark-reviewed").textContent = reviewed ? "✓ تمت المراجعة" : "تمت المراجعة";
    }

    const kindMap = {
      star: "★ مهم للاختبار",
      example: "⚡ مثال تطبيقي",
      excluded: "✕ محذوف من الاختبار"
    };

    const blocks = activeLectureData.blocks || [];
    const toc = $("t2-lec-toc");
    if (toc) {
      if (blocks.length >= 3) {
        toc.style.display = "flex";
        toc.innerHTML = '<span class="t2-muted">فهرس سريع:</span>' + blocks.map((b, i) =>
          '<a class="t2-toc-link" href="#t2-blk-' + i + '">' + (i + 1) + ". " + U.escapeHtml((b.text || "").slice(0, 28)) + "…</a>"
        ).join("");
      } else {
        toc.style.display = "none";
      }
    }

    const savedIds = (state.savedBlocks || []).map((x) => x.id);
    const blocksHtml = blocks.map((b, i) => {
      const bId = b.id || (activeLectureMeta.id + "-b" + (i + 1));
      const isSaved = savedIds.includes(bId);
      const isHiddenSummary = summaryMode && b.type !== "star";
      return (
        '<div class="t2-note ' + U.escapeHtml(b.type || "star") + (isHiddenSummary ? " is-hidden" : "") + '" id="t2-blk-' + i + '" data-btype="' + U.escapeHtml(b.type || "star") + '" data-bdoc="' + (b.fromDoctor ? "1" : "0") + '">' +
        '<div class="t2-note-top">' +
        '<div class="t2-note-head"><span>' + (kindMap[b.type] || "★ نقطة مهمة") + "</span>" +
        (b.fromDoctor ? '<span class="t2-doc-tag">من كلام الدكتور</span>' : "") +
        "</div>" +
        '<div class="t2-note-actions">' +
        '<button class="t2-mini-btn ' + (isSaved ? "is-active" : "") + '" data-save-blk="' + U.escapeHtml(bId) + '">' + (isSaved ? "محفوظة" : "حفظ الفقرة") + "</button>" +
        '<button class="t2-mini-btn" data-note-blk="' + U.escapeHtml(bId) + '">ملاحظة</button>' +
        (FEAT.reportError ? '<button class="t2-mini-btn" data-rep-blk="' + U.escapeHtml(bId) + '">بلّغ</button>' : "") +
        "</div></div>" +
        "<p>" + highlightTerms(b.text, activeLectureData.glossary) + "</p>" +
        (b.code ? '<pre class="t2-code"><code>' + U.escapeHtml(b.code) + "</code></pre>" : "") +
        "</div>"
      );
    }).join("");

    let glossSummary = "";
    if (summaryMode && FEAT.glossary && activeLectureData.glossary && Object.keys(activeLectureData.glossary).length) {
      glossSummary = '<div class="t2-note" style="border-right-color:var(--t2-primary);">' +
        '<div class="t2-note-head" style="color:var(--t2-primary-bright); margin-bottom:6px;">مصطلحات المحاضرة الأساسية</div>' +
        Object.keys(activeLectureData.glossary).map((k) =>
          '<p style="margin-bottom:4px;"><strong>' + U.escapeHtml(k) + ":</strong> " + U.escapeHtml(activeLectureData.glossary[k]) + "</p>"
        ).join("") + "</div>";
    }

    $("t2-lec-blocks").innerHTML = (blocksHtml || '<p class="t2-muted">لا توجد فقرات مسجلة بعد.</p>') + glossSummary;

    $("t2-lec-blocks").querySelectorAll(".t2-term").forEach((el) => {
      el.addEventListener("click", () => {
        const term = el.dataset.term;
        $("t2-term-title").textContent = term;
        $("t2-term-desc").textContent = (activeLectureData.glossary && activeLectureData.glossary[term]) || "لا يوجد تعريف إضافي.";
        $("t2-term-modal").classList.add("is-open");
      });
    });

    $("t2-lec-blocks").querySelectorAll("[data-save-blk]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const bId = btn.dataset.saveBlk;
        const blk = blocks.find((x, i) => (x.id || (activeLectureMeta.id + "-b" + (i + 1))) === bId);
        if (!blk) return;
        const idx = state.savedBlocks.findIndex((x) => x.id === bId);
        if (idx >= 0) {
          state.savedBlocks.splice(idx, 1);
          toast("تمت إزالة الفقرة من المحفوظات");
        } else {
          state.savedBlocks.unshift({
            id: bId,
            text: blk.text,
            courseTitle: activeCourse ? activeCourse.title : "",
            lectureTitle: activeLectureMeta.title
          });
          toast("تم حفظ الفقرة في محفوظاتي");
        }
        persist();
        renderLectureView();
        renderSaved();
      });
    });

    $("t2-lec-blocks").querySelectorAll("[data-note-blk]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const bId = btn.dataset.noteBlk;
        const blk = blocks.find((x, i) => (x.id || (activeLectureMeta.id + "-b" + (i + 1))) === bId);
        if (!blk) return;
        $("t2-note-input").value = "[" + (activeLectureMeta.shortTitle || activeLectureMeta.title) + "] ";
        setTab("saved");
        $("t2-note-input").focus();
      });
    });

    $("t2-lec-blocks").querySelectorAll("[data-rep-blk]").forEach((btn) => {
      btn.addEventListener("click", () => {
        openReportModal({
          course: activeCourse ? activeCourse.title : "عام",
          lecture: activeLectureMeta ? activeLectureMeta.title : "",
          targetId: "فقرة (" + btn.dataset.repBlk + ")"
        });
      });
    });
  }

  /* ---------- بطاقات المذاكرة ---------- */
  function setupFlashcards() {
    fcIndex = 0;
    fcFlipped = false;
    renderFlashcard();
  }

  function renderFlashcard() {
    const cards = (activeLectureData && activeLectureData.flashcards) || [];
    const box = $("t2-flash-box");
    if (!box) return;
    if (!cards.length) {
      $("t2-fc-side").textContent = "لا توجد بطاقات لهذه المحاضرة";
      $("t2-fc-text").textContent = "اختر محاضرة أخرى من فهرس المقررات.";
      $("t2-fc-idx").textContent = "0 / 0";
      box.classList.remove("is-flipped");
      return;
    }
    const c = cards[fcIndex];
    box.classList.toggle("is-flipped", fcFlipped);
    $("t2-fc-side").textContent = fcFlipped ? "الإجابة / الشرح" : "المصطلح — اضغط للقلب";
    $("t2-fc-text").textContent = fcFlipped ? c.back : c.front;
    $("t2-fc-idx").textContent = (fcIndex + 1) + " / " + cards.length;
  }

  /* ---------- محفوظاتي + دفتر الأخطاء + سجل المحاولات ---------- */
  function populateMistakesCourseFilter() {
    const sel = $("t2-mistakes-filter");
    if (!sel || !catalog) return;
    const prev = sel.value || "all";
    sel.innerHTML = '<option value="all">كل المقررات</option>';
    catalog.courses.forEach((c) => {
      if (c.status === "draft" && !draftMode) return;
      const opt = document.createElement("option");
      opt.value = c.id;
      opt.textContent = c.title;
      sel.appendChild(opt);
    });
    sel.value = prev;
  }

  function renderSaved() {
    const badge = $("t2-saved-count");
    const totalCount = (state.bookmarkedQs || []).length + (state.savedBlocks || []).length + (state.mistakes || []).length + (state.notes || []).length;
    if (badge) badge.textContent = String(totalCount);

    const mBox = $("t2-mistakes-list");
    const mFilter = ($("t2-mistakes-filter") && $("t2-mistakes-filter").value) || "all";
    if (mBox) {
      const list = (state.mistakes || []).filter((m) => mFilter === "all" || m.courseId === mFilter);
      mBox.innerHTML = "";
      if (!list.length) {
        mBox.innerHTML = '<p class="t2-muted">لا توجد أخطاء مسجلة في هذا النطاق.</p>';
      } else {
        list.forEach((m) => {
          const item = document.createElement("div");
          item.className = "t2-saved-item";
          const info = document.createElement("div");
          const qStrong = document.createElement("strong");
          qStrong.textContent = m.q;
          const meta = document.createElement("div");
          meta.className = "t2-muted";
          const rightAns = (m.options && m.options[m.answer]) ? m.options[m.answer] : "";
          meta.textContent = (m.courseTitle ? m.courseTitle + " • " : "") + "الصحيح: " + rightAns + (m.explain ? " — " + m.explain : "");
          info.appendChild(qStrong);
          info.appendChild(meta);

          const del = document.createElement("button");
          del.className = "t2-icon-btn";
          del.textContent = "تم إتقانه";
          del.addEventListener("click", () => {
            state.mistakes = state.mistakes.filter((x) => x.id !== m.id);
            persist();
            renderSaved();
            renderPortalStats();
          });
          item.appendChild(info);
          item.appendChild(del);
          mBox.appendChild(item);
        });
      }
    }

    const qBox = $("t2-saved-questions");
    if (qBox) {
      qBox.innerHTML = "";
      if (!(state.bookmarkedQs || []).length) {
        qBox.innerHTML = '<p class="t2-muted">لم تحفظ أي سؤال صعب بعد.</p>';
      } else {
        state.bookmarkedQs.forEach((b, i) => {
          const item = document.createElement("div");
          item.className = "t2-saved-item";
          const info = document.createElement("div");
          const strong = document.createElement("strong");
          strong.textContent = b.q;
          const exp = document.createElement("div");
          exp.className = "t2-muted";
          exp.textContent = b.explain || "";
          info.appendChild(strong);
          info.appendChild(exp);
          const del = document.createElement("button");
          del.className = "t2-icon-btn";
          del.textContent = "حذف";
          del.addEventListener("click", () => { state.bookmarkedQs.splice(i, 1); persist(); renderSaved(); });
          item.appendChild(info);
          item.appendChild(del);
          qBox.appendChild(item);
        });
      }
    }

    const bBox = $("t2-saved-blocks");
    if (bBox) {
      bBox.innerHTML = "";
      if (!(state.savedBlocks || []).length) {
        bBox.innerHTML = '<p class="t2-muted">لم تحفظ أي فقرة من المحاضرات بعد.</p>';
      } else {
        state.savedBlocks.forEach((b, i) => {
          const item = document.createElement("div");
          item.className = "t2-saved-item";
          const info = document.createElement("div");
          const txt = document.createElement("div");
          txt.textContent = b.text;
          const meta = document.createElement("div");
          meta.className = "t2-muted";
          meta.textContent = (b.courseTitle ? b.courseTitle + " — " : "") + (b.lectureTitle || "");
          info.appendChild(txt);
          info.appendChild(meta);
          const del = document.createElement("button");
          del.className = "t2-icon-btn";
          del.textContent = "حذف";
          del.addEventListener("click", () => { state.savedBlocks.splice(i, 1); persist(); renderSaved(); });
          item.appendChild(info);
          item.appendChild(del);
          bBox.appendChild(item);
        });
      }
    }

    const nBox = $("t2-saved-notes");
    if (nBox) {
      nBox.innerHTML = "";
      if (!(state.notes || []).length) {
        nBox.innerHTML = '<p class="t2-muted">لا توجد ملاحظات شخصية بعد.</p>';
      } else {
        state.notes.forEach((n, i) => {
          const item = document.createElement("div");
          item.className = "t2-saved-item";
          const span = document.createElement("span");
          span.textContent = n;
          const del = document.createElement("button");
          del.className = "t2-icon-btn";
          del.textContent = "حذف";
          del.addEventListener("click", () => { state.notes.splice(i, 1); persist(); renderSaved(); });
          item.appendChild(span);
          item.appendChild(del);
          nBox.appendChild(item);
        });
      }
    }

    const hBox = $("t2-quiz-history");
    if (hBox) {
      hBox.innerHTML = "";
      if (!(state.quizHistory || []).length) {
        hBox.innerHTML = '<p class="t2-muted">لم تُنهِ أي اختبار بعد.</p>';
      } else {
        state.quizHistory.slice(0, 8).forEach((h) => {
          const item = document.createElement("div");
          item.className = "t2-saved-item";
          const left = document.createElement("span");
          left.textContent = h.title + " (" + h.date + ")";
          const right = document.createElement("span");
          right.className = "t2-pill " + (h.pct >= 60 ? "ok" : "amber");
          right.textContent = h.score + "/" + h.total + " (" + h.pct + "%)";
          item.appendChild(left);
          item.appendChild(right);
          hBox.appendChild(item);
        });
      }
    }
  }

  /* ---------- نافذة البلاغ عن خطأ المدمجة ---------- */
  function openReportModal(payload) {
    if (!FEAT.reportError) return;
    pendingReportPayload = payload;
    $("t2-report-context").textContent = (payload.course || "عام") + " — " + (payload.targetId || "");
    $("t2-report-note").value = "";
    $("t2-report-modal").classList.add("is-open");
    setTimeout(() => $("t2-report-note").focus(), 50);
  }

  /* ---------- النسخ الاحتياطي المحلي (ذري All-or-Nothing مع استبعاد offlineCourses) ---------- */
  function exportBackup() {
    const portable = Object.assign({}, state);
    delete portable.offlineCourses; // تنزيلات الأوفلاين مرتبطة بالجهاز فقط
    const code = btoa(unescape(encodeURIComponent(JSON.stringify(portable))));
    copyText(code, "تم نسخ كود تقدمك! احتفظ به في ملاحظاتك أو واتساب.");
  }

  function importBackup() {
    const raw = ($("t2-import-input").value || "").trim();
    const res = U.sanitizeImportedState(raw, DEFAULT_STATE, state.offlineCourses);
    if (!res.ok) {
      toast(res.error || "كود الاستعادة غير صالح.");
      return;
    }
    const prevState = state;
    try {
      state = res.state;
      setTheme(state.theme);
      applyTypography();
      applyDataSaver();
      updateWelcomeGreeting();
      if ($("t2-edit-name")) $("t2-edit-name").value = state.studentName || "";
      renderSaved();
      renderPortalStats();
      renderCourses("");
      persist(); // الحفظ يتم فقط بعد نجاح التحقق والعرض بالكامل
      $("t2-import-input").value = "";
      toast("تمت استعادة تقدمك ودفتر أخطائك وملاحظاتك بنجاح!");
    } catch (e) {
      state = prevState;
      toast("تعذر تطبيق النسخة الاحتياطية — لم يتم تغيير بياناتك الحالية.");
    }
  }

  /* ---------- الروابط العميقة (?c=&l=&t=&q=) ---------- */
  async function handleDeepLink() {
    if (!FEAT.deepLinks) return false;
    const params = new URLSearchParams(window.location.search);
    const cId = params.get("c");
    const lId = params.get("l");
    const t = params.get("t");
    const qId = params.get("q");
    if (!cId) return false;
    const course = catalog.courses.find((x) => x.id === cId);
    if (!course) return false;
    if (course.status === "draft" && !draftMode) {
      toast("هذا المقرر مسودة وغير متاح حالياً.");
      return false;
    }
    await openCourse(cId, lId || "", false);
    if (t === "quiz") {
      setTab("quiz");
      if (qId) QUIZ.focusQuestionById(qId);
    } else if (t === "cards") {
      setTab("cards");
    } else {
      setTab("lecture");
    }
    return true;
  }

  /* ---------- تسجيل Service Worker وزر التثبيت PWA والتحديث الذكي ---------- */
  function initPWA() {
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("./sw.js").then((reg) => {
        if (reg.waiting) {
          waitingSW = reg.waiting;
          if ($("t2-update-bar")) $("t2-update-bar").style.display = "flex";
        }
        reg.addEventListener("updatefound", () => {
          const nw = reg.installing;
          if (!nw) return;
          nw.addEventListener("statechange", () => {
            if (nw.state === "installed" && navigator.serviceWorker.controller) {
              waitingSW = nw;
              if ($("t2-update-bar")) $("t2-update-bar").style.display = "flex";
            }
          });
        });
      }).catch(() => {});

      navigator.serviceWorker.addEventListener("controllerchange", () => {
        if (window.__t2Reloading) return;
        window.__t2Reloading = true;
        window.location.reload();
      });
    }

    if ($("t2-reload-btn")) {
      $("t2-reload-btn").addEventListener("click", () => {
        if (waitingSW) waitingSW.postMessage({ type: "SKIP_WAITING" });
        else window.location.reload();
      });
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

    const updateNet = () => {
      const el = $("t2-net-status");
      if (el) el.textContent = navigator.onLine ? "متصل • جاهز أوفلاين" : "وضع أوفلاين نشط";
    };
    window.addEventListener("online", updateNet);
    window.addEventListener("offline", updateNet);
    updateNet();
  }

  /* ---------- ربط الأحداث ---------- */
  function bindEvents() {
    document.querySelectorAll("[data-t2-tab]").forEach((b) => {
      b.addEventListener("click", () => setTab(b.dataset.t2Tab));
    });

    if ($("t2-cycle-theme")) {
      $("t2-cycle-theme").addEventListener("click", () => {
        const order = ["dark", "light", "warm"];
        setTheme(order[(order.indexOf(state.theme) + 1) % order.length]);
      });
    }
    document.querySelectorAll("[data-t2-theme]").forEach((b) => {
      b.addEventListener("click", () => setTheme(b.dataset.t2Theme));
    });

    const openSettings = () => $("t2-settings-modal").classList.add("is-open");
    if ($("t2-open-settings-side")) $("t2-open-settings-side").addEventListener("click", openSettings);
    if ($("t2-open-settings-top")) $("t2-open-settings-top").addEventListener("click", openSettings);
    if ($("t2-open-backup-hint")) $("t2-open-backup-hint").addEventListener("click", openSettings);
    if ($("t2-settings-close")) $("t2-settings-close").addEventListener("click", () => $("t2-settings-modal").classList.remove("is-open"));
    if ($("t2-term-close")) $("t2-term-close").addEventListener("click", () => $("t2-term-modal").classList.remove("is-open"));
    if ($("t2-report-close")) $("t2-report-close").addEventListener("click", () => $("t2-report-modal").classList.remove("is-open"));

    ["t2-settings-modal", "t2-term-modal", "t2-report-modal", "t2-quick-modal"].forEach((id) => {
      if ($(id)) $(id).addEventListener("click", (e) => { if (e.target === $(id)) $(id).classList.remove("is-open"); });
    });

    if ($("t2-report-send")) {
      $("t2-report-send").addEventListener("click", () => {
        if (!pendingReportPayload) return;
        const note = ($("t2-report-note").value || "").trim();
        const rep = BACKEND.reportError(Object.assign({}, pendingReportPayload, {
          studentName: state.studentName || "",
          note: note || "لم يُضف وصف إضافي"
        }));
        $("t2-report-modal").classList.remove("is-open");
        window.open(rep.url, "_blank", "noopener");
        toast("تم تجهيز البلاغ لإرساله عبر واتساب — شكراً لمساهمتك!");
      });
    }

    if ($("t2-f-dec")) $("t2-f-dec").addEventListener("click", () => { state.fontScale = Math.max(0.85, Number((state.fontScale - 0.08).toFixed(2))); applyTypography(); persist(); });
    if ($("t2-f-inc")) $("t2-f-inc").addEventListener("click", () => { state.fontScale = Math.min(1.3, Number((state.fontScale + 0.08).toFixed(2))); applyTypography(); persist(); });
    document.querySelectorAll("[data-t2-lh]").forEach((b) => {
      b.addEventListener("click", () => { state.lineHeight = b.dataset.t2Lh; applyTypography(); persist(); });
    });

    if ($("t2-data-saver-toggle")) {
      $("t2-data-saver-toggle").addEventListener("change", (e) => {
        state.dataSaver = Boolean(e.target.checked);
        applyDataSaver();
        persist();
        toast(state.dataSaver ? "تم تفعيل وضع البيانات المحدودة" : "تم إيقاف وضع البيانات المحدودة");
      });
    }

    if ($("t2-clear-offline-btn")) {
      $("t2-clear-offline-btn").addEventListener("click", clearOfflineContentCache);
    }

    if ($("t2-focus-lec")) $("t2-focus-lec").addEventListener("click", () => toggleFocusMode(true));
    if ($("t2-focus-quiz")) $("t2-focus-quiz").addEventListener("click", () => toggleFocusMode(true));
    if ($("t2-focus-top")) $("t2-focus-top").addEventListener("click", () => toggleFocusMode());
    if ($("t2-exit-focus")) $("t2-exit-focus").addEventListener("click", () => toggleFocusMode(false));

    if ($("t2-exit-draft")) {
      $("t2-exit-draft").addEventListener("click", () => {
        draftMode = false;
        sessionStorage.removeItem("t2_draft_session");
        window.location.href = window.location.pathname;
      });
    }

    if ($("t2-search")) $("t2-search").addEventListener("input", (e) => renderCourses(e.target.value));

    if ($("t2-resume-btn")) {
      $("t2-resume-btn").addEventListener("click", async () => {
        await openCourse(state.lastCourseId, state.lastLectureId, false);
        setTab(state.lastView === "quiz" ? "quiz" : "lecture");
      });
    }

    document.querySelectorAll("[data-t2-filter]").forEach((b) => {
      b.addEventListener("click", () => {
        summaryMode = false;
        if ($("t2-lec-summary-btn")) $("t2-lec-summary-btn").classList.remove("is-active");
        document.querySelectorAll("[data-t2-filter]").forEach((x) => x.classList.remove("is-active"));
        b.classList.add("is-active");
        const f = b.dataset.t2Filter;
        document.querySelectorAll("#t2-lec-blocks .t2-note").forEach((el) => {
          const show = f === "all" || (f === "doctor" ? el.dataset.bdoc === "1" : el.dataset.btype === f);
          el.classList.toggle("is-hidden", !show);
        });
      });
    });

    if ($("t2-lec-summary-btn")) {
      $("t2-lec-summary-btn").addEventListener("click", () => {
        summaryMode = !summaryMode;
        $("t2-lec-summary-btn").classList.toggle("is-active", summaryMode);
        renderLectureView();
      });
    }

    if ($("t2-mark-reviewed")) {
      $("t2-mark-reviewed").addEventListener("click", () => {
        if (!activeLectureMeta) return;
        if (!Array.isArray(state.reviewedLectures)) state.reviewedLectures = [];
        const idx = state.reviewedLectures.indexOf(activeLectureMeta.id);
        if (idx >= 0) {
          state.reviewedLectures.splice(idx, 1);
          toast("تم إلغاء علامة المراجعة");
        } else {
          state.reviewedLectures.push(activeLectureMeta.id);
          recordStudyActivity();
          toast("تم تسجيل المحاضرة كـ «تمت المراجعة»");
        }
        persist();
        renderLectureView();
        renderPortalStats();
      });
    }

    if ($("t2-start-quiz-from-lec")) $("t2-start-quiz-from-lec").addEventListener("click", () => setTab("quiz"));

    if ($("t2-share-lec")) {
      $("t2-share-lec").addEventListener("click", () => {
        if (!activeCourse || !activeLectureMeta) return;
        const url = window.location.origin + window.location.pathname + "?c=" + encodeURIComponent(activeCourse.id) + "&l=" + encodeURIComponent(activeLectureMeta.id);
        copyText(url, "تم نسخ رابط المحاضرة المباشر");
      });
    }

    if ($("t2-rep-lec")) {
      $("t2-rep-lec").addEventListener("click", () => {
        openReportModal({
          course: activeCourse ? activeCourse.title : "عام",
          lecture: activeLectureMeta ? activeLectureMeta.title : "",
          targetId: "ورقة المحاضرة"
        });
      });
    }

    const flip = () => {
      fcFlipped = !fcFlipped;
      recordStudyActivity();
      renderFlashcard();
    };
    if ($("t2-flash-box")) $("t2-flash-box").addEventListener("click", flip);
    if ($("t2-fc-flip")) $("t2-fc-flip").addEventListener("click", flip);
    if ($("t2-fc-prev")) $("t2-fc-prev").addEventListener("click", () => {
      const len = (activeLectureData && activeLectureData.flashcards && activeLectureData.flashcards.length) || 0;
      if (!len) return;
      fcIndex = (fcIndex - 1 + len) % len;
      fcFlipped = false;
      renderFlashcard();
    });
    if ($("t2-fc-next")) $("t2-fc-next").addEventListener("click", () => {
      const len = (activeLectureData && activeLectureData.flashcards && activeLectureData.flashcards.length) || 0;
      if (!len) return;
      fcIndex = (fcIndex + 1) % len;
      fcFlipped = false;
      renderFlashcard();
    });

    if ($("t2-mistakes-filter")) $("t2-mistakes-filter").addEventListener("change", renderSaved);
    if ($("t2-retry-mistakes-btn")) {
      $("t2-retry-mistakes-btn").addEventListener("click", () => {
        const f = ($("t2-mistakes-filter") && $("t2-mistakes-filter").value) || "all";
        QUIZ.startMistakesQuiz(f);
      });
    }
    if ($("t2-add-note")) {
      $("t2-add-note").addEventListener("click", () => {
        const val = ($("t2-note-input").value || "").trim();
        if (!val) return;
        state.notes.unshift(val);
        $("t2-note-input").value = "";
        persist();
        renderSaved();
        toast("تمت إضافة الملاحظة");
      });
    }

    if ($("t2-export-backup")) $("t2-export-backup").addEventListener("click", exportBackup);
    if ($("t2-import-backup")) $("t2-import-backup").addEventListener("click", importBackup);

    document.addEventListener("keydown", (e) => {
      if (!FEAT.keyboardShortcuts) return;
      if (["INPUT", "TEXTAREA", "SELECT"].includes(document.activeElement.tagName)) return;
      if (e.key === "Escape" && document.body.classList.contains("t2-focus-mode")) {
        toggleFocusMode(false);
        return;
      }
      const quizActive = $("t2-view-quiz") && $("t2-view-quiz").classList.contains("is-active");
      const cardsActive = $("t2-view-cards") && $("t2-view-cards").classList.contains("is-active");
      if (quizActive) QUIZ.handleKeyShortcut(e.key);
      if (cardsActive && e.code === "Space") { e.preventDefault(); flip(); }
    });
  }

  /* ---------- تشغيل المنصة ---------- */
  async function boot() {
    applyBrand();
    applyFeatureFlags();
    setTheme(state.theme);
    applyTypography();
    applyDataSaver();
    checkSecretDraftParam();
    initAnnouncement();
    initClarity();
    initPWA();
    initWelcomeOnboarding();

    QUIZ.init({
      getState: () => state,
      persist: persist,
      toast: toast,
      copyText: copyText,
      onStudyActivity: recordStudyActivity,
      openReport: openReportModal,
      getActiveCourse: () => activeCourse,
      getActiveLectureMeta: () => activeLectureMeta,
      getActiveLectureData: () => activeLectureData,
      loadLectureFile: loadLectureFile,
      getCatalog: () => catalog,
      setTab: setTab,
      renderSaved: renderSaved,
      renderPortalStats: renderPortalStats
    });

    bindEvents();
    if ($("t2-q-shuffle")) $("t2-q-shuffle").classList.toggle("is-active", Boolean(state.shuffleQuiz));

    try {
      await loadCatalog();
      await verifyOfflineCoursesInCache();
      renderPortalStats();
      renderCourses("");
      renderResumeCard();
      renderSaved();

      const openedFromLink = await handleDeepLink();
      if (!openedFromLink) {
        const firstPub = catalog.courses.find((c) => c.status !== "draft" && (c.lectures || []).length > 0);
        if (firstPub) await openCourse(firstPub.id, "", false);
      }
    } catch (e) {
      toast(e.message || "تعذر تشغيل المنصة.");
    }
  }

  boot();
})();
