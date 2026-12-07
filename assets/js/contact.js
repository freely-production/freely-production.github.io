/* No form values are persisted or sent to analytics. Only an explicit final click sends a POST. */
(() => {
  'use strict';
  const byId = id => document.getElementById(id);
  const form = byId('contact-form');
  const input = byId('input-panel');
  const review = byId('review-panel');
  const status = byId('form-status');
  const captchaStatus = byId('captcha-status');
  const reviewButton = byId('review-button');
  const editButton = byId('edit-button');
  const sendButton = byId('send-button');
  let state = 'input';
  let snapshot = null;
  let widgetId = null;
  let captchaToken = '';
  let sending = false;
  const mailHelp = '下記のメールアドレスへ直接お問い合わせいただくこともできます。';
  function announce(message) {
    status.textContent = message;
    if (message) status.focus();
  }
  function rejectionHint(response, result) {
    // Classify service errors without exposing an echoed email, token, or message.
    const message = String(result.message || (result.body && result.body.message) || '').toLowerCase();
    let hint = 'サービス側で受け付けられませんでした。';
    if (/captcha|verification token/.test(message)) hint = '認証を確認できませんでした。再認証してください。';
    else if (/access.?key|invalid key|form.*(inactive|disabled|not found)/.test(message)) hint = 'フォームの設定を確認する必要があります。直接メールでお問い合わせください。';
    else if (/spam|blocked|abuse/.test(message)) hint = '不正送信防止の判定により受け付けられませんでした。直接メールでお問い合わせください。';
    else if (/domain|origin|localhost/.test(message)) hint = 'この閲覧環境からの送信がサービス側で許可されていません。直接メールでお問い合わせください。';
    else if (response.status === 429 || /limit|quota/.test(message)) hint = 'サービスの送信上限に達しています。時間をおくか、直接メールでお問い合わせください。';
    return hint + '（HTTP ' + response.status + '）';
  }
  function resetCaptcha() {
    captchaToken = '';
    if (widgetId !== null && window.hcaptcha) window.hcaptcha.reset(widgetId);
    captchaStatus.textContent = '送信するには、再度認証してください。';
  }
  function validCaptcha() {
    return widgetId !== null && window.hcaptcha && captchaToken &&
      window.hcaptcha.getResponse(widgetId) === captchaToken;
  }
  window.initContactCaptcha = () => {
    if (widgetId !== null) return;
    try {
      widgetId = window.hcaptcha.render('contact-captcha', {
        sitekey: '50b2fe65-b00b-4b9e-ad62-3ba471098be2',
        hl: 'ja', size: 'compact',
        callback: token => {
          captchaToken = token;
          captchaStatus.textContent = '認証が完了しました。';
        },
        'expired-callback': () => {
          captchaToken = '';
          captchaStatus.textContent = '認証の有効期限が切れました。再度認証してください。';
        },
        'error-callback': () => {
          captchaToken = '';
          captchaStatus.textContent = '認証を読み込めませんでした。再度お試しいただくか、下記メールアドレスへ直接お問い合わせください。';
        }
      });
      captchaStatus.textContent = '上の認証を完了してください。';
    } catch (_) {
      captchaStatus.textContent = '認証を読み込めませんでした。下記メールアドレスへ直接お問い合わせください。';
    }
  };
  function showInput() {
    state = 'input';
    input.hidden = false;
    review.hidden = true;
    reviewButton.hidden = false;
    editButton.hidden = true;
    sendButton.hidden = true;
  }
  form.addEventListener('submit', event => {
    event.preventDefault();
    if (sending || state !== 'input') return;
    for (const name of ['name', 'email', 'message']) {
      const field = form.elements.namedItem(name);
      field.value = field.value.trim();
    }
    if (!form.reportValidity()) return;
    if (!validCaptcha()) {
      announce('hCaptchaの認証を完了してから、入力内容をご確認ください。');
      return;
    }
    snapshot = Object.fromEntries(new FormData(form));
    const mapping = {type:'consultation_type', company:'company', name:'name', email:'email', message:'message'};
    for (const [id, key] of Object.entries(mapping)) {
      byId('review-' + id).textContent = snapshot[key] || '未入力';
    }
    state = 'review';
    input.hidden = true;
    review.hidden = false;
    reviewButton.hidden = true;
    editButton.hidden = false;
    sendButton.hidden = false;
    announce('');
    byId('review-title').focus();
  });
  editButton.addEventListener('click', () => {
    if (sending) return;
    showInput();
    announce('');
    form.querySelector('input[name="consultation_type"]').focus();
  });
  sendButton.addEventListener('click', async () => {
    if (sending || state !== 'review' || !snapshot) return;
    if (!form.checkValidity()) {
      showInput();
      form.reportValidity();
      return;
    }
    if (!validCaptcha()) {
      announce('認証が未完了、または有効期限が切れています。上のhCaptchaで再認証してから送信してください。');
      return;
    }
    if (form.elements.namedItem('botcheck').checked) {
      announce('送信できませんでした。' + mailHelp);
      return;
    }
    sending = true;
    sendButton.disabled = true;
    editButton.disabled = true;
    form.setAttribute('aria-busy', 'true');
    announce('送信しています。このままお待ちください。');
    const payload = {...snapshot, replyto: snapshot.email, 'h-captcha-response': captchaToken};
    // hCaptcha's reCAPTCHA compatibility field triggers Web3Forms' paid reCAPTCHA path.
    delete payload['g-recaptcha-response'];
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 30000);
    try {
      const response = await fetch('https://api.web3forms.com/submit', {
        method: 'POST',
        headers: {'Content-Type': 'application/json', Accept: 'application/json'},
        body: JSON.stringify(payload),
        signal: controller.signal
      });
      const result = await response.json();
      if (response.ok && result.success === true) {
        state = 'success';
        form.hidden = true;
        byId('success-panel').hidden = false;
        byId('success-title').focus();
        form.reset();
        snapshot = null;
        captchaToken = '';
        // Remove the in-memory review copy after success.
        for (const field of review.querySelectorAll('dd[id]')) field.textContent = '';
      } else {
        resetCaptcha();
        announce(response.status >= 500 || result.success !== false
          ? '送信結果を確認できませんでした。届いている可能性もあるため、重複送信を避けるには直接メールで状況をご確認ください。自動再送信は行いません。'
          : rejectionHint(response, result) + '入力内容は保持しています。' + mailHelp);
      }
    } catch (_) {
      resetCaptcha();
      announce('通信が途切れたため、送信結果を確認できませんでした。届いている可能性もあります。入力内容は保持しています。自動再送信は行いません。下記メールアドレスへ直接お問い合わせいただくか、状況をご確認のうえ再認証して再送信してください。');
    } finally {
      clearTimeout(timeout);
      sending = false;
      sendButton.disabled = false;
      editButton.disabled = false;
      form.removeAttribute('aria-busy');
    }
  });
  reviewButton.disabled = false;
})();
