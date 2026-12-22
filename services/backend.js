/* =========================================================
   services/backend.js — الطبقة الوسيطة لعزل الواجهة عن الباك إند
   في v1.0.3: تعمل محلياً 100% أوفلاين + واتساب للبلاغات والتواصل.
   في v1.1: يتم ربط Firebase Spark + تسجيل الدخول بحساب Google هنا دون تعديل الواجهة.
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
    var student = (context && context.studentName) ? " (الطالب: " + context.studentName + ")" : "";
    var msg = "السلام عليكم، بخصوص (" + (cfg.brandName || "منصة T2") + ")" + student + " — المقرر: " + course + lecture + ".";
    return buildWhatsAppUrl(msg);
  }

  function reportError(payload) {
    var cfg = getConfig();
    var course = (payload && payload.course) || "غير محدد";
    var lecture = (payload && payload.lecture) || "غير محدد";
    var targetId = (payload && payload.targetId) || "عام";
    var student = (payload && payload.studentName) ? "\nالطالب: " + payload.studentName : "";
    var note = (payload && payload.note) ? payload.note : "";
    var msg =
      "بلاغ عن خطأ في (" + (cfg.brandName || "منصة T2") + ")" + student + "\n" +
      "المقرر: " + course + "\n" +
      "المحاضرة: " + lecture + "\n" +
      "الموضع/المعرّف: " + targetId + "\n" +
      "وصف الخطأ: " + note;
    return {
      mode: "whatsapp",
      url: buildWhatsAppUrl(msg)
    };
  }

  function loadLocalState(fallback) {
    var key = getConfig().storageKey || "t2_platform_state_v1";
    try {
      var raw = localStorage.getItem(key);
      if (!raw) return Object.assign({}, fallback);
      return Object.assign({}, fallback, JSON.parse(raw));
    } catch (e) {
      return Object.assign({}, fallback);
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
