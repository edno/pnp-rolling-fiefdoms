/* @vitest-environment jsdom */

import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

let menu;
let toggle;
let onWidthChange;

const byId = (id) => document.getElementById(id);
const isOpen = () => menu.classList.contains("is-open");

beforeEach(async () => {
  document.body.innerHTML = `
    <button id="topMenuToggle" aria-expanded="false"></button>
    <nav id="topMenu">
      <a href="#rules">Rules</a>
      <select id="localeSelect"><option>en</option></select>
      <button id="newGameMenuBtn"><span>New game</span></button>
      <button id="sfxToggle">Sound</button>
    </nav>
    <button id="outside">Outside</button>`;
  window.matchMedia = vi.fn(() => ({
    addEventListener: (_type, listener) => {
      onWidthChange = listener;
    },
  }));
  vi.resetModules();
  const { initTopMenu } = await import("../app/top-menu.js");
  initTopMenu();
  menu = byId("topMenu");
  toggle = byId("topMenuToggle");
});

afterEach(() => {
  delete window.matchMedia;
});

describe("phone header menu", () => {
  it("opens and closes from the toggle", () => {
    toggle.click();
    expect(isOpen()).toBe(true);
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    toggle.click();
    expect(isOpen()).toBe(false);
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
  });

  it("closes on Escape and returns focus to the toggle", () => {
    toggle.click();
    byId("sfxToggle").focus();
    byId("sfxToggle").dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    expect(isOpen()).toBe(false);
    expect(document.activeElement).toBe(toggle);
  });

  it("leaves focus alone on Escape when closed", () => {
    byId("outside").focus();
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    expect(document.activeElement).toBe(byId("outside"));
  });

  it("closes on a pointerdown or focus move outside", () => {
    toggle.click();
    byId("outside").dispatchEvent(new Event("pointerdown", { bubbles: true }));
    expect(isOpen()).toBe(false);
    toggle.click();
    byId("outside").focus();
    expect(isOpen()).toBe(false);
  });

  it("closes on New game, focusing the toggle before its handler runs", () => {
    let seen;
    byId("newGameMenuBtn").onclick = () => {
      seen = { focused: document.activeElement, open: isOpen() };
    };
    toggle.click();
    byId("newGameMenuBtn").focus();
    byId("newGameMenuBtn").querySelector("span").click();
    expect(seen).toEqual({ focused: toggle, open: false });
  });

  it("closes on a link and on a language change", () => {
    toggle.click();
    menu.querySelector("a").click();
    expect(isOpen()).toBe(false);
    toggle.click();
    byId("localeSelect").dispatchEvent(new Event("change"));
    expect(isOpen()).toBe(false);
  });

  it("stays open for the sound toggle", () => {
    toggle.click();
    byId("sfxToggle").click();
    expect(isOpen()).toBe(true);
  });

  it("closes when the layout becomes wide", () => {
    toggle.click();
    onWidthChange({ matches: false });
    expect(isOpen()).toBe(false);
  });

  it("does not move focus on item clicks while closed", () => {
    byId("newGameMenuBtn").focus();
    byId("newGameMenuBtn").click();
    expect(document.activeElement).toBe(byId("newGameMenuBtn"));
  });
});
