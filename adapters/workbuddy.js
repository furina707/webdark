// WebDark Site Adapter — WorkBuddy and its embedded WeChat login frame.
// Loaded only on matching hosts via manifest.json.
(function () {
  'use strict';
  const OWNER_HOST = 'www.workbuddy.cn';
  const EMBEDDED_HOSTS = ['open.weixin.qq.com'];
  const ATTRIBUTE = 'data-webdark-workbuddy';

  function ancestorHosts() {
    if (!location.ancestorOrigins) return [];
    const hosts = [];
    for (const origin of location.ancestorOrigins) {
      try {
        const host = new URL(origin).hostname;
        if (host) hosts.push(host);
      } catch (e) {}
    }
    return hosts;
  }

  const adapter = {
    id: 'workbuddy',
    policyVersion: 1,
    ownerHosts: [OWNER_HOST],
    embeddedHosts: EMBEDDED_HOSTS,
    attribute: ATTRIBUTE,
    isContext() {
      if (location.hostname === OWNER_HOST) return true;
      return EMBEDDED_HOSTS.includes(location.hostname) &&
        ancestorHosts().includes(OWNER_HOST);
    }
  };

  (self.WebDarkSiteAdapters = self.WebDarkSiteAdapters || []).push(adapter);
})();
