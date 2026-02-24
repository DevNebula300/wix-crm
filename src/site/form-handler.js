(function () {
  function getUtmParams() {
    const params = new URLSearchParams(window.location.search);
    return {
      utm_source: params.get('utm_source') || '',
      utm_medium: params.get('utm_medium') || '',
      utm_campaign: params.get('utm_campaign') || '',
      utm_term: params.get('utm_term') || '',
      utm_content: params.get('utm_content') || '',
    };
  }

  function collectFormData(formElement) {
    const fields = [];
    const inputs = formElement.querySelectorAll('input, select, textarea');
    inputs.forEach(function (el) {
      const name = el.name || el.id;
      const value = el.value;
      if (name && value !== undefined) {
        fields.push({ id: name, label: name, value: value });
      }
    });
    return fields;
  }

  window.wixHubSpotFormSubmit = function (apiBase, instanceId, formFields) {
    var payload = {
      instanceId: instanceId,
      formFields: formFields || [],
      utm: getUtmParams(),
      pageUrl: window.location.href,
      referrer: document.referrer || '',
      timestamp: new Date().toISOString(),
    };
    return fetch(apiBase + '/api/form-submit', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }).then(function (r) {
      return r.json();
    });
  };

  window.wixHubSpotAttachForm = function (formElement, apiBase, instanceId, options) {
    options = options || {};
    formElement.addEventListener('submit', function (e) {
      if (options.preventDefault !== false) e.preventDefault();
      var fields = collectFormData(formElement);
      window.wixHubSpotFormSubmit(apiBase, instanceId, fields).then(function (res) {
        if (options.onSuccess) options.onSuccess(res);
        if (options.submitAfter && res.ok) formElement.submit();
      }).catch(function (err) {
        if (options.onError) options.onError(err);
      });
    });
  };
})();
