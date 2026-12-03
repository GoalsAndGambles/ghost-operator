// Runs in the head of owner.html, before the page is drawn, so an older owner never sees the page at 16 px first
// (Requirement 37.3). It only sets the text size the owner saved on this device, and only for the simple view.
// The desk code in src/web/owner/dashboard.ts sets and clears the same attribute once the data arrives.
(function () {
  try {
    var view = window.localStorage.getItem('ghost-desk-view');
    if (view === 'full') return;
    var size = window.localStorage.getItem('ghost-desk-size') === 'xl' ? 'xl' : 'large';
    document.documentElement.setAttribute('data-desk-size', size);
  } catch (e) {
    // Storage is blocked: the desk sets the size when it draws.
  }
})();
