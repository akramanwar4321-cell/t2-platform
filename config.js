/* =========================================================
   config.js — ملف الإعدادات المركزي والهوية المرنة (منصة T2 الأكاديمية)
   التعديل هنا يغيّر الهوية والألوان والإعلانات والميزات دون لمس كود المنصة.
   ========================================================= */
window.T2_CONFIG = {
  appVersion: "1.0.1",
  brandName: "منصة T2 الأكاديمية",
  university: "جامعة الجيل الجديد",
  brandSubtitle: "تقنية المعلومات — جامعة الجيل الجديد",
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

  // الرابط السري لوضع المسودة (تفتحه أنت فقط: ?preview=t2-admin-2026)
  draftSecretParam: "preview",
  draftSecretValue: "t2-admin-2026",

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

  // مفاتيح تشغيل وإيقاف الميزات (Feature Flags)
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
    // محجوزة للإصدارات القادمة (v1.1 / v1.2)
    firebaseBackend: false,
    leaderboard: false
  }
};
