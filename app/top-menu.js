// Phone header menu: on narrow (<=760px) or short (<=500px tall) screens the toolbar is a disclosure opened by the "⋯" button.
import { topMenuEl, topMenuToggleBtn, localeSelect } from "./dom-manager.js";

const COMPACT_HEADER_QUERY = "(max-width: 760px), (max-height: 500px)";
// Items that dismiss the menu once activated; the sound toggle stays to show its new state.
const CLOSING_ITEMS = "a[href], #newGameMenuBtn, #fullscreenToggle";

export function initTopMenu() {
  const menu = topMenuEl;
  const toggle = topMenuToggleBtn;
  if (!menu || !toggle) return;

  const isOpen = () => menu.classList.contains("is-open");
  const setOpen = (open) => {
    menu.classList.toggle("is-open", open);
    toggle.setAttribute("aria-expanded", String(open));
  };
  const isInside = (node) => menu.contains(node) || toggle.contains(node);

  toggle.addEventListener("click", () => setOpen(!isOpen()));

  // Capture phase: runs before the item's own handler, so a dialog opened by it (New game)
  // remembers the still-visible toggle as the element to give focus back to.
  menu.addEventListener(
    "click",
    (e) => {
      if (!isOpen() || !e.target.closest?.(CLOSING_ITEMS)) return;
      toggle.focus();
      setOpen(false);
    },
    true,
  );

  document.addEventListener("keydown", (e) => {
    if (e.key !== "Escape" || !isOpen()) return;
    setOpen(false);
    toggle.focus();
  });
  const closeIfOutside = (e) => {
    if (isOpen() && !isInside(e.target)) setOpen(false);
  };
  document.addEventListener("pointerdown", closeIfOutside);
  document.addEventListener("focusin", closeIfOutside);

  localeSelect?.addEventListener("change", () => {
    if (!isOpen()) return;
    toggle.focus();
    setOpen(false);
  });

  if (typeof window.matchMedia === "function") {
    window.matchMedia(COMPACT_HEADER_QUERY).addEventListener?.("change", (e) => {
      if (!e.matches) setOpen(false);
    });
  }
}
