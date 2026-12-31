/**
 * Decides when a new service worker may take over, so an update never reloads
 * the page while doing so would lose something (see `isSafe`).
 * `container` is `navigator.serviceWorker`.
 */
export function createUpdateManager({ container, isSafe, reload } = {}) {
  let hadController = Boolean(container?.controller);
  let waiting = null;
  let posted = null;
  let reloadOwed = false;
  let reloaded = false;

  function flush() {
    if (reloaded || !isSafe?.()) return;
    if (reloadOwed) {
      reloaded = true;
      reload?.();
      return;
    }
    if (waiting && waiting !== posted && waiting.state !== "redundant") {
      posted = waiting;
      waiting.postMessage?.({ type: "SKIP_WAITING" });
    }
  }

  // Without a controller this is a first install, which activates by itself.
  function offer(worker) {
    if (!worker || !container?.controller) return;
    waiting = worker;
    flush();
  }

  function follow(worker) {
    if (!worker) return;
    if (worker.state === "installed") offer(worker);
    worker.addEventListener?.("statechange", () => {
      if (worker.state === "installed") offer(worker);
    });
  }

  function track(reg) {
    if (!reg) return;
    offer(reg.waiting);
    follow(reg.installing);
    reg.addEventListener?.("updatefound", () => follow(reg.installing));
  }

  container?.addEventListener?.("controllerchange", () => {
    if (!hadController) {
      // First install claiming this page: nothing to reload.
      hadController = true;
      return;
    }
    // Also reached when another tab activates the update.
    reloadOwed = true;
    flush();
  });

  return { track, flush };
}
