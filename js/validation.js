/*
 * Form validation with the jQuery Validation Plugin (js/vendor/jquery.validate.min.js).
 *
 * Each form a member fills in (log in, sign up, reset password, the Help contact form,
 * create post, edit profile) declares its rules and messages with
 * Findit.validation.validate(form, options). That is $(form).validate(options) plus
 * Findit's way of showing problems:
 *
 * - A message appears in the field's own <p class="error-text" id="<field id>-error">,
 *   or in the element `fields[name].message` names, with an icon. The field gets
 *   aria-invalid="true", and its aria-describedby already points at the message, so
 *   screen readers read the problem with the field.
 * - A field is checked when you leave it (if you typed something) and when you submit.
 *   Once it has been checked, it's checked again as you type, so an error disappears
 *   as soon as it's fixed.
 * - When a submit fails, the first field with a problem gets focus.
 *
 * The checks that core.js also makes (usernames, emails, passwords) are added as plugin
 * methods below, so the form and core.js always agree. core.js still checks everything
 * again when the data is saved: the plugin is there for quick, friendly feedback.
 *
 * Extra options this wrapper understands, per field name, in `fields`:
 *   message      CSS selector of the element for its messages (false: none)
 *   hint         text the message element shows when there's no problem
 *   success      (el) => text shown in green when the field is valid, e.g. "Passwords match"
 *   live         check while typing even before the first error (a number = wait that many ms)
 *   whileTyping  (el) => softer hint shown instead of the error while typing (null = show the error)
 *   onCheck      (el, message) => called after each check, message '' when valid
 */
(function () {
  'use strict';

  const F = window.Findit;
  const { util, auth } = F;
  const $ = window.jQuery;
  const esc = util.esc;
  const icon = (name) => F.ui.icon(name); // ui.js loads after this file

  /* ======================================================================
   * Messages and methods
   * ==================================================================== */

  // Friendlier wording for the plugin's built-in rules. Forms set their own per field.
  $.extend($.validator.messages, {
    required: 'Fill in this field.',
    minlength: $.validator.format('Write at least {0} characters.'),
    maxlength: $.validator.format('Keep it to {0} characters or fewer.'),
    equalTo: 'These don’t match.',
  });

  // Findit's own email check replaces the plugin's built-in one (which type="email"
  // fields get automatically), so every form accepts the same addresses as core.js.
  $.validator.addMethod('email',
    function (value, el) { return this.optional(el) || !auth.emailError(value); },
    (param, el) => auth.emailError(el.value));

  $.validator.addMethod('usernameOk',
    function (value, el) { return this.optional(el) || !auth.usernameError(value); },
    (param, el) => auth.usernameError(el.value));

  $.validator.addMethod('emailFree',
    function (value, el) { return this.optional(el) || !auth.emailTaken(value); },
    'An account with this email already exists. Log in instead?');

  // The password rules (length, a letter and a number, no spaces) are listed under the field.
  $.validator.addMethod('strongPassword',
    function (value, el) { return this.optional(el) || auth.passwordOk(value); },
    'Choose a password that meets all the requirements.');

  // A picture upload: the parameter is the largest size allowed, in MB.
  const IMAGE_TYPES = /^image\/(png|jpe?g|webp|gif|bmp|avif)$/i;
  $.validator.addMethod('imageFile',
    function (value, el, maxMB) {
      if (this.optional(el)) return true;
      const file = el.files && el.files[0];
      return !!file && IMAGE_TYPES.test(file.type) && file.size <= maxMB * 1024 * 1024;
    },
    (maxMB, el) => {
      const file = el.files && el.files[0];
      return file && IMAGE_TYPES.test(file.type) ? 'That image is over ' + maxMB + ' MB. Choose a smaller one.' : 'Choose a PNG, JPEG, WebP or GIF image.';
    });

  /** For rules: compare text without the spaces around it. */
  const trim = (value) => (typeof value === 'string' ? value.trim() : value);

  /* ======================================================================
   * Showing problems
   * ==================================================================== */

  let typing = false; // true while a check runs because someone is typing in the field
  const softened = new WeakSet(); // fields showing a "Keep typing…" hint instead of an error

  const fieldOptions = (v, el) => (v.settings.fields || {})[el.name] || {};

  /** The element that shows this field's messages, or null. */
  function messageBox(v, el) {
    const opt = fieldOptions(v, el);
    if (opt.message === false) return null;
    return opt.message ? v.currentForm.querySelector(opt.message) : document.getElementById(el.id + '-error');
  }

  function showHint(box, opt) {
    if ('hint' in opt) {
      box.className = 'hint';
      box.textContent = opt.hint;
    } else box.textContent = '';
  }

  function paint(v, el, box, message) {
    const opt = fieldOptions(v, el);
    const soft = message && typing && opt.whileTyping ? opt.whileTyping(el) : null;
    const bad = !!message && soft == null;
    if (soft != null) softened.add(el);
    // Radio buttons share one message for the group (their fieldset points at it).
    if (!v.checkable(el)) {
      if (bad) el.setAttribute('aria-invalid', 'true');
      else el.removeAttribute('aria-invalid');
    }
    if (box) {
      const ok = !message && opt.success && el.value ? opt.success(el) : '';
      if (bad) {
        if ('hint' in opt) box.className = 'error-text';
        box.innerHTML = icon('alert-circle') + '<span>' + esc(message) + '</span>';
      } else if (ok) {
        box.className = 'success-text';
        box.innerHTML = icon('check-circle') + esc(ok);
      } else if (soft != null) {
        box.className = 'hint';
        box.textContent = soft;
      } else showHint(box, opt);
    }
    if (opt.onCheck) opt.onCheck(el, bad ? message : '');
  }

  /* The plugin calls this (as its `showErrors` option) after every check, with the
     problems it found. The fields it checked without a problem are validElements(). */
  function showErrors(errorMap, errorList) {
    const v = this;
    const used = new Set();
    errorList.forEach(({ element, message }) => {
      const box = messageBox(v, element);
      paint(v, element, box, message);
      if (box) used.add(box);
    });
    // Fields can share a message (log in has one for both): keep it while any of them has a problem.
    const stillInvalid = (el, box) => v.elements().toArray().some((o) => o !== el && v.invalid[o.name] && messageBox(v, o) === box);
    v.validElements().each((i, el) => {
      const box = messageBox(v, el);
      if (box && (used.has(box) || stillInvalid(el, box))) el.removeAttribute('aria-invalid');
      else paint(v, el, box, '');
    });
  }

  /* ======================================================================
   * Public API
   * ==================================================================== */

  /** Check one field now, as the plugin does when you leave it. Returns true when it's valid. */
  function check(el, { whileTyping = false } = {}) {
    const v = el.form && $.data(el.form, 'validator');
    if (!v) return true;
    typing = whileTyping;
    softened.delete(el);
    try {
      return v.element(el) !== false;
    } finally {
      typing = false;
      // The plugin marks the field invalid after showing the hint; "Keep typing…" isn't an error yet.
      if (softened.has(el)) el.removeAttribute('aria-invalid');
    }
  }

  /** Set up the jQuery Validation Plugin on a form. Returns the plugin's validator. */
  function validate(form, options = {}) {
    const settings = Object.assign({
      ignore: ':not([name])', // fields without a name have no rules
      ignoreTitle: true, // never use a field's title attribute as its message
      onfocusin: false, // so a failed submit focuses the first problem, not the last field used
      onkeyup: false, // checked on input instead (below), which also catches paste and autofill
      onclick: false, // and on change, for select menus, radio buttons and files
      showErrors,
    }, options);
    // The plugin returns false from submit when there's a submitHandler, which stops the
    // browser from sending the form. Keep it that way even if a handler returns a value.
    if (options.submitHandler) {
      settings.submitHandler = function (f, e) {
        options.submitHandler.call(this, f, e);
        return false;
      };
    }
    const v = $(form).validate(settings);

    const timers = {};
    const edited = (e) => {
      const el = e.target;
      if (!el.name || el.form !== form || $(el).is(v.settings.ignore)) return;
      if (e.type === 'change' && !/^(select|radio|checkbox|file)/.test(el.type)) return;
      const opt = fieldOptions(v, el);
      if (opt.live) {
        clearTimeout(timers[el.name]);
        if (typeof opt.live === 'number') timers[el.name] = setTimeout(() => check(el, { whileTyping: true }), opt.live);
        else check(el, { whileTyping: true });
      } else if (el.name in v.submitted || el.name in v.invalid) {
        check(el, { whileTyping: true });
      }
    };
    form.addEventListener('input', edited);
    form.addEventListener('change', edited);
    return v;
  }

  /** Show problems found after the form was sent (by core.js), as { fieldName: message }. */
  function showServerErrors(form, errors) {
    const v = $.data(form, 'validator');
    Object.keys(errors).forEach((name) => { v.invalid[name] = true; });
    v.showErrors(errors);
    v.focusInvalid();
  }

  /** Forget earlier checks and put every message back to its hint (after a form is reset). */
  function reset(form) {
    const v = $.data(form, 'validator');
    if (!v) return;
    v.resetForm();
    v.elements().each((i, el) => {
      el.removeAttribute('aria-invalid');
      const box = messageBox(v, el);
      if (box) showHint(box, fieldOptions(v, el));
    });
  }

  F.validation = { validate, check, showServerErrors, reset, trim };
})();
