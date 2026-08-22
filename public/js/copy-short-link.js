document.querySelectorAll('[data-copy-url]').forEach((button) => {
  button.addEventListener('click', async () => {
    const url = button.dataset.copyUrl;
    const status = button.closest('.form-panel')?.querySelector('.copy-status');

    if (!url || !navigator.clipboard) {
      if (status) status.textContent = 'Copy is not available in this browser.';
      return;
    }

    try {
      await navigator.clipboard.writeText(url);
      if (status) status.textContent = 'Copied.';
    } catch {
      if (status)
        status.textContent = 'Copy failed. Select the link to copy it.';
    }
  });
});
