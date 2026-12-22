/* =========================================================
   config.js — ملف الإعدادات المركزي والهوية المرنة (منصة T2 الأكاديمية)
   التعديل هنا يغيّر الهوية والألوان والإعلانات والميزات دون لمس كود المنصة.
   ========================================================= */
window.T2_CONFIG = {
  appVersion: "1.0.3",
  contentCacheName: "t2-content-cache-v1",
  brandName: "منصة T2 الأكاديمية",
  university: "جامعة الجيل الجديد",
  brandSubtitle: "تقنية المعلومات — جامعة الجيل الجديد",
  defaultTermLabel: "المستوى الأول — الترم الثاني",
  logoText: "T2",
  siteUrl: "https://t2-platform.vercel.app",
  whatsappNumber: "967784812456",
  channelUrl: "",
  defaultTheme: "dark", // "dark" | "light" | "warm"
  colors: {
    primary: "#8b5cf6",
    primaryBright: "#a78bfa",
    amber: "#f59e0b"
  },
  catalogPath: "data/catalog.json",
  storageKey: "t2_platform_state_v1",

  // رابط المعاينة لوضع المسودة: إخفاء واجهة فقط على المستودع العام (للحماية الحقيقية استخدم Firebase في v1.1)
  draftSecretParam: "preview",
  draftSecretValue: "t2-admin-2026",

  // المستويات/الأترام المتاحة في شاشة الترحيب والإعدادات (جاهزة للتوسع دون تعديل الكود)
  availableTerms: [
    { id: "y1-s2", label: "المستوى الأول — الترم الثاني (تقنية المعلومات)" }
  ],

  // شريط إعلان سريع للطلاب (غيّر enabled إلى true واكتب النص ليظهر فوراً)
  announcement: {
    enabled: false,
    id: "ann-01",
    text: "",
    linkText: "",
    linkUrl: ""
  },

  // معرّف Microsoft Clarity (اتركه فارغاً الآن وأضفه متى شئت بدون لمس index.html)
  clarityId: "",

  // مفاتيح تشغيل وإيقاف الميزات (كل مفتاح مرتبط بسلوك فعلي في المنصة)
  features: {
    offlineDownload: true,
    globalSearch: true,
    flashcards: true,
    glossary: true,
    reportError: true,
    deepLinks: true,
    smartPrefetch: true,
    localStreak: true,
    shuffleQuiz: true,
    keyboardShortcuts: true,
    focusMode: true,
    quickSession: true,
    mistakesBook: true,
    dataSaver: true,
    comprehensiveQuiz: true,
    quizTimer: true,
    // محجوزة للإصدارات القادمة (v1.1 / v1.2)
    firebaseBackend: false,
    googleAuth: false,
    leaderboard: false
  }
};
