// Login + sign-up page (one form, two modes). Supabase Auth does the real work.

import { isLoggedIn, signIn, signUp } from './auth.js';
import { mountChrome, renderToast } from './components.js';
import { PAGES } from './config.js';
import { isSupabaseConfigured, NOT_CONFIGURED_MESSAGE } from './supabase.js';
import { emailLooksValid, esc, getParams, passwordProblem, safeNext } from './utils.js';

const params = getParams();
const next = safeNext(params.get('next')) || PAGES.home;
let mode = params.get('mode') === 'signup' ? 'signup' : 'login';

const card = document.getElementById('auth-card');

mountChrome({ active: '' }).then(() => {
  if (isLoggedIn()) {
    window.location.replace(next);
    return;
  }
  render();
});

function render(notice = '') {
  const signup = mode === 'signup';
  document.title = `${signup ? 'Create account' : 'Log in'} | QUEST`;
  card.innerHTML = `
    <h1>${signup ? 'Create your account' : 'Welcome back'}</h1>
    <p class="muted" style="margin-bottom:24px">${signup ? 'Save games, build a wishlist and write reviews.' : 'Log in to open your library and wishlist.'}</p>
    ${!isSupabaseConfigured ? `<div class="form-alert form-alert--error" role="alert">${esc(NOT_CONFIGURED_MESSAGE)}</div>` : ''}
    ${notice ? `<div class="form-alert form-alert--success" role="status">${esc(notice)}</div>` : ''}
    <div class="form-alert form-alert--error" id="form-error" role="alert" hidden></div>
    <form id="auth-form" novalidate>
      <div class="field">
        <label for="email">Email</label>
        <input class="input" id="email" name="email" type="email" autocomplete="email" inputmode="email" required aria-describedby="email-error" />
        <span class="field-error" id="email-error"></span>
      </div>
      <div class="field">
        <label for="password">Password</label>
        <input class="input" id="password" name="password" type="password" autocomplete="${signup ? 'new-password' : 'current-password'}" required aria-describedby="password-error ${signup ? 'password-hint' : ''}" />
        ${signup ? '<span class="field-hint" id="password-hint">At least 8 characters, with a letter and a number.</span>' : ''}
        <span class="field-error" id="password-error"></span>
      </div>
      ${
        signup
          ? `<div class="field">
              <label for="confirm">Confirm password</label>
              <input class="input" id="confirm" name="confirm" type="password" autocomplete="new-password" required aria-describedby="confirm-error" />
              <span class="field-error" id="confirm-error"></span>
            </div>`
          : ''
      }
      <button class="btn btn-primary btn-lg btn-block" type="submit" id="auth-submit" ${isSupabaseConfigured ? '' : 'disabled'}>${signup ? 'Create account' : 'Log in'}</button>
    </form>
    <p class="auth-switch">${signup ? 'Already have an account?' : 'New to QUEST?'}
      <button type="button" id="switch-mode">${signup ? 'Log in' : 'Create an account'}</button></p>`;

  card.querySelector('#switch-mode').addEventListener('click', () => {
    mode = signup ? 'login' : 'signup';
    history.replaceState(null, '', `${window.location.pathname}?${new URLSearchParams({ ...(mode === 'signup' ? { mode } : {}), ...(params.get('next') ? { next: params.get('next') } : {}) })}`);
    render();
  });
  card.querySelector('#auth-form').addEventListener('submit', onSubmit);
  card.querySelector('#email').focus();
}

function setError(id, message) {
  const el = card.querySelector(`#${id}-error`);
  const input = card.querySelector(`#${id}`);
  if (el) el.textContent = message;
  if (input) input.setAttribute('aria-invalid', message ? 'true' : 'false');
}

function validate(email, password, confirm) {
  let ok = true;
  setError('email', '');
  setError('password', '');
  if (mode === 'signup') setError('confirm', '');

  if (!email) {
    setError('email', 'Enter your email.');
    ok = false;
  } else if (!emailLooksValid(email)) {
    setError('email', 'Enter a valid email, like name@example.com.');
    ok = false;
  }
  if (!password) {
    setError('password', 'Enter your password.');
    ok = false;
  } else if (mode === 'signup') {
    const problem = passwordProblem(password);
    if (problem) {
      setError('password', problem);
      ok = false;
    }
  }
  if (mode === 'signup') {
    if (!confirm) {
      setError('confirm', 'Type your password again.');
      ok = false;
    } else if (confirm !== password) {
      setError('confirm', 'The passwords do not match.');
      ok = false;
    }
  }
  return ok;
}

async function onSubmit(e) {
  e.preventDefault();
  const formError = card.querySelector('#form-error');
  formError.hidden = true;

  const email = card.querySelector('#email').value.trim();
  const password = card.querySelector('#password').value;
  const confirm = card.querySelector('#confirm')?.value ?? '';
  if (!validate(email, password, confirm)) {
    card.querySelector('[aria-invalid="true"]')?.focus();
    return;
  }

  const submit = card.querySelector('#auth-submit');
  const label = submit.textContent;
  submit.disabled = true;
  submit.innerHTML = `<span class="spinner" aria-hidden="true"></span><span>${mode === 'signup' ? 'Creating account' : 'Logging in'}</span>`;

  try {
    if (mode === 'signup') {
      const { needsConfirmation } = await signUp(email, password);
      if (needsConfirmation) {
        mode = 'login';
        render(`Account created. Check ${email} for a confirmation link, then log in.`);
        return;
      }
      renderToast('Account created. Welcome to QUEST!');
    } else {
      await signIn(email, password);
      renderToast('Logged in successfully');
    }
    setTimeout(() => window.location.assign(next), 450);
  } catch (err) {
    formError.textContent = err.message;
    formError.hidden = false;
    submit.disabled = false;
    submit.textContent = label;
  }
}
