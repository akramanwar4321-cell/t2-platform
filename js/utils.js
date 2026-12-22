/* =========================================================
   js/utils.js — أدوات الأمان، تطبيع البحث العربي، الأيقونات، فحص JSON، وفحص النسخ الاحتياطي
   معزول تحت window.T2_UTILS — يعمل 100% أوفلاين بدون مكتبات خارجية
   ========================================================= */
window.T2_UTILS = (function () {
  "use strict";

  const MAX_BACKUP_CHARS = 262144; // 256 KB max backup payload

  function escapeHtml(str) {
    return String(str == null ? "" : str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function sanitizeUrl(url) {
    const raw = String(url || "").trim();
    if (!raw) return "";
    try {
      const u = new URL(raw, window.location.origin);
      if (u.protocol === "http:" || u.protocol === "https:") return u.href;
      return "";
    } catch (e) {
      return "";
    }
  }

  function normalizeArabic(str) {
    return String(str || "")
      .toLowerCase()
      .replace(/[\u064B-\u065F\u0670\u0640]/g, "")
      .replace(/[أإآٱ]/g, "ا")
      .replace(/ة/g, "ه")
      .replace(/ى/g, "ي")
      .replace(/ؤ/g, "و")
      .replace(/ئ/g, "ي")
      .replace(/\s+/g, " ")
      .trim();
  }

  function getLocalDateKey(dateObj) {
    const d = dateObj || new Date();
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    return y + "-" + m + "-" + day;
  }

  function diffLocalDays(prevKey, currKey) {
    if (!prevKey || !currKey) return 0;
    const p = prevKey.split("-").map(Number);
    const c = currKey.split("-").map(Number);
    if (p.length !== 3 || c.length !== 3) return 0;
    const d1 = new Date(p[0], p[1] - 1, p[2]);
    const d2 = new Date(c[0], c[1] - 1, c[2]);
    return Math.round((d2 - d1) / 86400000);
  }

  function shuffleArray(arr) {
    const copy = (arr || []).slice();
    for (let i = copy.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      const tmp = copy[i];
      copy[i] = copy[j];
      copy[j] = tmp;
    }
    return copy;
  }

  function isPlainObject(v) {
    return Boolean(v) && typeof v === "object" && !Array.isArray(v);
  }

  function validateLectureSchema(obj) {
    const errors = [];
    if (!isPlainObject(obj)) {
      return ["ملف JSON يجب أن يكون كائناً (Object) صحيحاً."];
    }
    if (!obj.id || typeof obj.id !== "string" || !obj.id.trim()) {
      errors.push("معرّف المحاضرة (id) مفقود أو غير نصي.");
    }
    if (!obj.title || typeof obj.title !== "string" || !obj.title.trim()) {
      errors.push("عنوان المحاضرة (title) مفقود.");
    }
    if (obj.blocks !== undefined && !Array.isArray(obj.blocks)) {
      errors.push("الحقل (blocks) يجب أن يكون مصفوفة.");
    } else if (Array.isArray(obj.blocks)) {
      const validTypes = { star: 1, example: 1, excluded: 1 };
      obj.blocks.forEach(function (b, i) {
        if (!isPlainObject(b)) {
          errors.push("الفقرة رقم " + (i + 1) + " ليست كائناً صالحاً.");
          return;
        }
        if (!b.text || typeof b.text !== "string") {
          errors.push("الفقرة رقم " + (i + 1) + " تفتقد النص (text).");
        }
        if (b.type && !validTypes[b.type]) {
          errors.push("الفقرة رقم " + (i + 1) + " تحتوي على نوع غير مدعوم (" + b.type + ").");
        }
      });
    }
    if (obj.glossary !== undefined && !isPlainObject(obj.glossary)) {
      errors.push("القاموس (glossary) يجب أن يكون كائناً من أزواج (مصطلح: تعريف).");
    }
    if (obj.flashcards !== undefined && !Array.isArray(obj.flashcards)) {
      errors.push("بطاقات المذاكرة (flashcards) يجب أن تكون مصفوفة.");
    } else if (Array.isArray(obj.flashcards)) {
      obj.flashcards.forEach(function (fc, i) {
        if (!isPlainObject(fc) || typeof fc.front !== "string" || typeof fc.back !== "string") {
          errors.push("البطاقة رقم " + (i + 1) + " تفتقد الوجه الأمامي أو الخلفي.");
        }
      });
    }
    if (obj.questions !== undefined && !Array.isArray(obj.questions)) {
      errors.push("الأسئلة (questions) يجب أن تكون مصفوفة.");
    } else if (Array.isArray(obj.questions)) {
      obj.questions.forEach(function (q, i) {
        if (!isPlainObject(q)) {
          errors.push("السؤال رقم " + (i + 1) + " غير صالح.");
          return;
        }
        if (!q.q || typeof q.q !== "string") {
          errors.push("السؤال رقم " + (i + 1) + " يفتقد نص السؤال (q).");
        }
        if (!Array.isArray(q.options) || q.options.length < 2) {
          errors.push("السؤال رقم " + (i + 1) + " يجب أن يحتوي على خيارين على الأقل.");
        } else if (typeof q.answer !== "number" || !Number.isInteger(q.answer) || q.answer < 0 || q.answer >= q.options.length) {
          errors.push("السؤال رقم " + (i + 1) + " لديه رقم إجابة صحيحة (answer) خارج نطاق الخيارات.");
        }
      });
    }
    return errors;
  }

  /* ---------- فحص ذري صارم لاستيراد النسخة الاحتياطية (All-or-Nothing) ---------- */
  // يحافظ على التوافق مع النسخ الأقدم ويستبعد offlineCourses الخاصة بالجهاز الآخر
  function sanitizeImportedState(rawBase64, defaults, currentOfflineCourses) {
    if (typeof rawBase64 !== "string" || !rawBase64.trim()) {
      return { ok: false, error: "الصق كود الاستعادة أولاً." };
    }
    const trimmed = rawBase64.trim();
    if (trimmed.length > MAX_BACKUP_CHARS) {
      return { ok: false, error: "حجم كود الاستعادة يتجاوز الحد المسموح (256 KB)." };
    }

    let parsed;
    try {
      const jsonText = decodeURIComponent(escape(atob(trimmed)));
      parsed = JSON.parse(jsonText);
    } catch (e) {
      return { ok: false, error: "كود الاستعادة غير صالح أو تالف." };
    }

    if (!isPlainObject(parsed)) {
      return { ok: false, error: "بنية النسخة الاحتياطية غير صالحة." };
    }

    const out = Object.assign({}, defaults);
    // عدم نقل تنزيلات الأوفلاين من جهاز آخر — نُبقي حالة الجهاز الحالي
    out.offlineCourses = Array.isArray(currentOfflineCourses) ? currentOfflineCourses.slice() : [];

    // حقول نصية اختيارية (تقبل الغياب للنسخ الأقدم، وتُرفض إذا كانت من نوع خاطئ)
    const strFields = [
      ["studentName", 60],
      ["selectedTerm", 40],
      ["lastCourseId", 80],
      ["lastLectureId", 80],
      ["dismissedAnnId", 60],
      ["lastStudyDate", 20]
    ];
    for (let i = 0; i < strFields.length; i++) {
      const k = strFields[i][0];
      const maxLen = strFields[i][1];
      if (parsed[k] !== undefined) {
        if (typeof parsed[k] !== "string") return { ok: false, error: "نوع الحقل (" + k + ") غير صالح." };
        out[k] = parsed[k].trim().slice(0, maxLen);
      }
    }

    if (parsed.theme !== undefined) {
      if (typeof parsed.theme !== "string" || !["dark", "light", "warm"].includes(parsed.theme)) {
        return { ok: false, error: "قيمة وضع الرؤية (theme) غير صالحة." };
      }
      out.theme = parsed.theme;
    }

    if (parsed.lastView !== undefined) {
      if (typeof parsed.lastView !== "string" || !["lecture", "quiz", "portal", "cards", "saved"].includes(parsed.lastView)) {
        return { ok: false, error: "قيمة آخر شاشة (lastView) غير صالحة." };
      }
      out.lastView = parsed.lastView;
    }

    if (parsed.lineHeight !== undefined) {
      const lh = String(parsed.lineHeight);
      if (!["1.55", "1.75", "2.0", "2"].includes(lh)) {
        return { ok: false, error: "قيمة تباعد الأسطر غير صالحة." };
      }
      out.lineHeight = lh === "2" ? "2.0" : lh;
    }

    if (parsed.fontScale !== undefined) {
      if (typeof parsed.fontScale !== "number" || !Number.isFinite(parsed.fontScale)) {
        return { ok: false, error: "قيمة حجم الخط غير صالحة." };
      }
      out.fontScale = Math.min(1.3, Math.max(0.85, Number(parsed.fontScale.toFixed(2))));
    }

    if (parsed.streakDays !== undefined) {
      if (typeof parsed.streakDays !== "number" || !Number.isInteger(parsed.streakDays) || parsed.streakDays < 0 || parsed.streakDays > 5000) {
        return { ok: false, error: "قيمة سلسلة المذاكرة غير صالحة." };
      }
      out.streakDays = parsed.streakDays;
    }

    ["dataSaver", "shuffleQuiz"].forEach(function (k) {
      if (parsed[k] !== undefined) {
        if (typeof parsed[k] !== "boolean") return;
        out[k] = parsed[k];
      }
    });
    if ((parsed.dataSaver !== undefined && typeof parsed.dataSaver !== "boolean") ||
        (parsed.shuffleQuiz !== undefined && typeof parsed.shuffleQuiz !== "boolean")) {
      return { ok: false, error: "أحد خيارات الإعدادات المنطقية غير صالح." };
    }

    // مصفوفات نصية
    const strArrays = [["masteredIds", 2000], ["reviewedLectures", 500], ["notes", 300]];
    for (let i = 0; i < strArrays.length; i++) {
      const k = strArrays[i][0];
      const maxItems = strArrays[i][1];
      if (parsed[k] !== undefined) {
        if (!Array.isArray(parsed[k]) || parsed[k].length > maxItems || !parsed[k].every(function (x) { return typeof x === "string"; })) {
          return { ok: false, error: "حقل (" + k + ") يجب أن يكون مصفوفة نصوص صالحة." };
        }
        out[k] = parsed[k].map(function (x) { return x.slice(0, 1000); });
      }
    }

    // مصفوفات كائنات
    if (parsed.bookmarkedQs !== undefined) {
      if (!Array.isArray(parsed.bookmarkedQs) || parsed.bookmarkedQs.length > 500) {
        return { ok: false, error: "حقل الأسئلة المحفوظة غير صالح." };
      }
      const clean = [];
      for (const b of parsed.bookmarkedQs) {
        if (!isPlainObject(b) || typeof b.id !== "string" || typeof b.q !== "string") {
          return { ok: false, error: "عنصر غير صالح داخل الأسئلة المحفوظة." };
        }
        clean.push({ id: b.id.slice(0, 80), q: b.q.slice(0, 500), explain: typeof b.explain === "string" ? b.explain.slice(0, 600) : "", courseTitle: typeof b.courseTitle === "string" ? b.courseTitle.slice(0, 120) : "" });
      }
      out.bookmarkedQs = clean;
    }

    if (parsed.savedBlocks !== undefined) {
      if (!Array.isArray(parsed.savedBlocks) || parsed.savedBlocks.length > 500) {
        return { ok: false, error: "حقل الفقرات المحفوظة غير صالح." };
      }
      const clean = [];
      for (const b of parsed.savedBlocks) {
        if (!isPlainObject(b) || typeof b.id !== "string" || typeof b.text !== "string") {
          return { ok: false, error: "عنصر غير صالح داخل الفقرات المحفوظة." };
        }
        clean.push({ id: b.id.slice(0, 80), text: b.text.slice(0, 1200), courseTitle: typeof b.courseTitle === "string" ? b.courseTitle.slice(0, 120) : "", lectureTitle: typeof b.lectureTitle === "string" ? b.lectureTitle.slice(0, 160) : "" });
      }
      out.savedBlocks = clean;
    }

    if (parsed.mistakes !== undefined) {
      if (!Array.isArray(parsed.mistakes) || parsed.mistakes.length > 300) {
        return { ok: false, error: "حقل دفتر الأخطاء غير صالح." };
      }
      const clean = [];
      for (const m of parsed.mistakes) {
        if (!isPlainObject(m) || typeof m.id !== "string" || typeof m.q !== "string" || !Array.isArray(m.options) || typeof m.answer !== "number") {
          return { ok: false, error: "عنصر غير صالح داخل دفتر الأخطاء." };
        }
        clean.push({
          id: m.id.slice(0, 80),
          q: m.q.slice(0, 500),
          options: m.options.slice(0, 6).map(function (o) { return String(o).slice(0, 300); }),
          answer: m.answer,
          wrongPick: typeof m.wrongPick === "number" ? m.wrongPick : -1,
          explain: typeof m.explain === "string" ? m.explain.slice(0, 600) : "",
          courseId: typeof m.courseId === "string" ? m.courseId.slice(0, 80) : "",
          courseTitle: typeof m.courseTitle === "string" ? m.courseTitle.slice(0, 120) : "",
          lectureId: typeof m.lectureId === "string" ? m.lectureId.slice(0, 80) : "",
          lectureTitle: typeof m.lectureTitle === "string" ? m.lectureTitle.slice(0, 160) : "",
          savedAt: typeof m.savedAt === "string" ? m.savedAt.slice(0, 20) : ""
        });
      }
      out.mistakes = clean;
    }

    if (parsed.quizHistory !== undefined) {
      if (!Array.isArray(parsed.quizHistory) || parsed.quizHistory.length > 100) {
        return { ok: false, error: "حقل سجل المحاولات غير صالح." };
      }
      const clean = [];
      for (const h of parsed.quizHistory) {
        if (!isPlainObject(h) || typeof h.title !== "string" || typeof h.score !== "number" || typeof h.total !== "number") {
          return { ok: false, error: "عنصر غير صالح داخل سجل المحاولات." };
        }
        clean.push({
          title: h.title.slice(0, 160),
          score: h.score,
          total: h.total,
          pct: typeof h.pct === "number" ? h.pct : 0,
          date: typeof h.date === "string" ? h.date.slice(0, 20) : "",
          seconds: typeof h.seconds === "number" ? h.seconds : 0
        });
      }
      out.quizHistory = clean;
    }

    if (parsed.completedQuizzes !== undefined) {
      if (!isPlainObject(parsed.completedQuizzes)) {
        return { ok: false, error: "حقل الاختبارات المكتملة غير صالح." };
      }
      const cq = {};
      for (const k of Object.keys(parsed.completedQuizzes)) {
        const val = parsed.completedQuizzes[k];
        if (typeof val !== "number" || !Number.isFinite(val) || val < 0 || val > 100) {
          return { ok: false, error: "قيمة درجة اختبار غير صالحة." };
        }
        cq[k.slice(0, 80)] = val;
      }
      out.completedQuizzes = cq;
    }

    if (parsed.quizSessions !== undefined) {
      if (!isPlainObject(parsed.quizSessions)) {
        return { ok: false, error: "حقل جلسات الاختبار المحفوظة غير صالح." };
      }
      const qs = {};
      for (const k of Object.keys(parsed.quizSessions)) {
        const s = parsed.quizSessions[k];
        if (!isPlainObject(s) || typeof s.index !== "number" || !isPlainObject(s.answers)) {
          return { ok: false, error: "جلسة اختبار محفوظة غير صالحة." };
        }
        qs[k.slice(0, 80)] = { index: Math.max(0, Math.floor(s.index)), answers: s.answers };
      }
      out.quizSessions = qs;
    }

    return { ok: true, state: out };
  }

  const SVG_PATHS = {
    book: '<path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/>',
    file: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/>',
    bolt: '<polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/>',
    cards: '<rect x="2" y="7" width="16" height="13" rx="2"/><path d="M6 7V5a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2h-2"/>',
    bookmark: '<path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z"/>',
    download: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/>',
    check: '<polyline points="20 6 9 17 4 12"/>',
    code: '<polyline points="16 18 22 12 16 6"/><polyline points="8 6 2 12 8 18"/>',
    cpu: '<rect x="4" y="4" width="16" height="16" rx="2"/><rect x="9" y="9" width="6" height="6"/><line x1="9" y1="1" x2="9" y2="4"/><line x1="15" y1="1" x2="15" y2="4"/><line x1="9" y1="20" x2="9" y2="23"/><line x1="15" y1="20" x2="15" y2="23"/>',
    bar: '<line x1="18" y1="20" x2="18" y2="10"/><line x1="12" y1="20" x2="12" y2="4"/><line x1="6" y1="20" x2="6" y2="14"/>',
    folder: '<path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"/>',
    refresh: '<polyline points="23 4 23 10 17 10"/><path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10"/>'
  };

  function icon(name, size) {
    const s = size || 16;
    const body = SVG_PATHS[name] || SVG_PATHS.book;
    return '<svg class="t2-svg" width="' + s + '" height="' + s + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + body + "</svg>";
  }

  return {
    escapeHtml: escapeHtml,
    sanitizeUrl: sanitizeUrl,
    normalizeArabic: normalizeArabic,
    getLocalDateKey: getLocalDateKey,
    diffLocalDays: diffLocalDays,
    shuffleArray: shuffleArray,
    validateLectureSchema: validateLectureSchema,
    sanitizeImportedState: sanitizeImportedState,
    icon: icon
  };
})();
