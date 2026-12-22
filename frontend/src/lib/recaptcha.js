const siteKey = import.meta.env.VITE_RECAPTCHA_SITE_KEY?.trim();
let scriptPromise;
const failure = () => new Error("Security verification is unavailable. Please try again or reload the page.");

function withTimeout(promise) {
  let timer;
  return Promise.race([
    promise,
    new Promise((_, reject) => { timer = setTimeout(() => reject(failure()), 10000); }),
  ]).finally(() => clearTimeout(timer));
}

export function loadRecaptcha() {
  if (!siteKey?.trim()) return Promise.reject(new Error(
    "Security verification is unavailable: VITE_RECAPTCHA_SITE_KEY is missing. Configure the public site key in frontend/.env and restart the frontend."
  ));
  if (!scriptPromise) {
    let script;
    scriptPromise = withTimeout(new Promise((resolve, reject) => {
      script = document.createElement("script");
      script.src = `https://www.google.com/recaptcha/api.js?render=${encodeURIComponent(siteKey)}`;
      script.async = true;
      script.onload = () => {
        if (!window.grecaptcha?.ready) return reject(failure());
        window.grecaptcha.ready(() => resolve(window.grecaptcha));
      };
      script.onerror = () => reject(failure());
      document.head.appendChild(script);
    })).catch(error => {
      script?.remove();
      scriptPromise = undefined;
      throw error;
    });
  }
  return scriptPromise;
}

// Execute only on submission. No tokens are retained or reused on retries.
export async function getRecaptchaToken(action) {
  // Preserve configuration errors so a missing key is actionable.
  const captcha = await loadRecaptcha();
  try {
    const token = await withTimeout(captcha.execute(siteKey, { action }));
    if (typeof token !== "string" || !token) throw failure();
    return token;
  } catch {
    throw failure();
  }
}
