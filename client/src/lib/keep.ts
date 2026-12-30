const ASKED = "protolab:asked-to-keep";
/** Asks the browser not to clear guest projects when it runs low on space. Only once, because some browsers show a question. */
export async function keepStorage() {
  try {
    if (localStorage.getItem(ASKED) || !navigator.storage?.persist || (await navigator.storage.persisted())) return;
    localStorage.setItem(ASKED, "1");
    await navigator.storage.persist();
  } catch { /* It's only a request: projects are saved either way. */ }
}
