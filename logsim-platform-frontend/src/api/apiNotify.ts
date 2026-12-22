type ErrorNotifier = (text: string) => void;

let notifyError: ErrorNotifier | null = null;
let lastText = '';
let lastAt = 0;

/** Wire Antd App.message from a root component (see ApiErrorToastBridge). */
export function setApiErrorNotifier(notifier: ErrorNotifier | null) {
  notifyError = notifier;
}

/** Show a debounced global toast for API / backend failures. */
export function notifyApiError(text: string) {
  const msg = text.trim();
  if (!msg || !notifyError) return;
  const now = Date.now();
  if (msg === lastText && now - lastAt < 2500) return;
  lastText = msg;
  lastAt = now;
  notifyError(msg);
}
