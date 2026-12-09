import type { Presenter } from "../../shared/types";

const KEY = "kviz.presenter";

/** The presenter the host picked on the home page; the hostess ("marisol") when nothing was picked yet. */
export function savedPresenter(): Presenter {
  const v = localStorage.getItem(KEY);
  return v === "rik" || v === "none" || v === "marisol" ? v : "marisol";
}

export function savePresenter(p: Presenter): void {
  localStorage.setItem(KEY, p);
}

