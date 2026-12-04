(function () {
  'use strict';
  var TA = window.TA;

  function boot() {
    TA.initTheme();
    TA.loadSettings();
    TA.ui.init();
    TA.ui.updateConfigState();

    var status = TA.configStatus();

    if (!status.deepseek || !status.web) {
      TA.toast('请先在"配置"里填写 DeepSeek 与高德 Key', 'err');
    }

    window.addEventListener('error', function (event) {
      if (event && event.message) console.error('[出行小助手]', event.message);
    });
    window.addEventListener('unhandledrejection', function (event) {
      if (event && event.reason) console.error('[出行小助手]', event.reason);
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();
