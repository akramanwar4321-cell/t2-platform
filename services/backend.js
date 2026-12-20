/* =========================================================
   services/backend.js — الطبقة الوسيطة لعزل الواجهة عن الباك إند
   في v1.0: تعمل محلياً + توجّه البلاغات والتواصل عبر واتساب.
   في v1.1: يتم ربط Firebase Spark هنا فقط دون تعديل الواجهة.
   ========================================================= */
window.T2_BACKEND = (function () {
  function getConfig() {
    return window.T2_CONFIG || {};
  }

  function buildWhatsAppUrl(message) {
    var num = getConfig().whatsappNumber || "967784812456";
    return "https://wa.me/" + num + "?text=" + encodeURIComponent(message);
  }

  function contactAdmin(context) {
    var cfg = getConfig();
    var course = (context && context.course) || "عام";
    var lecture = (context && context.lecture) ? " — " + context.lecture : "";
    var msg = "السلام عليكم، بخصوص (" + (cfg.brandName || "منصة T2") + ") — المقرر: " + course + lecture + ".";
    return buildWhatsAppUrl(msg);
  }

  function reportError(payload) {
    var cfg = getConfig();
    var course = (payload && payload.course) || "غير محدد";
    var lecture = (payload && payload.lecture) || "غير محدد";
    var targetId = (payload && payload.targetId) || "عام";
    var msg =
      "🚩 بلاغ عن خطأ في (" + (cfg.brandName || "منصة T2") + ")\n" +
      "المقرر: " + course + "\n" +
      "المحاضرة: " + lecture + "\n" +
      "المعرّف: " + targetId + "\n" +
      "الملاحظة: ";
    return {
      mode: "whatsapp",
      url: buildWhatsAppUrl(msg)
    };
  }

  function loadLocalState(fallback) {
    var key = getConfig().storageKey || "t2_platform_state_v1";
    try {
      var raw = localStorage.getItem(key);
      if (!raw) return fallback;
      return Object.assign({}, fallback, JSON.parse(raw));
    } catch (e) {
      return fallback;
    }
  }

  function saveLocalState(stateObj) {
    var key = getConfig().storageKey || "t2_platform_state_v1";
    try {
      localStorage.setItem(key, JSON.stringify(stateObj));
      return true;
    } catch (e) {
      return false;
    }
  }

  return {
    contactAdmin: contactAdmin,
    reportError: reportError,
    loadLocalState: loadLocalState,
    saveLocalState: saveLocalState
  };
})();
