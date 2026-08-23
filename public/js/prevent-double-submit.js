document.querySelectorAll('form[data-single-submit]').forEach((form) => {
  form.addEventListener('submit', (event) => {

    const submitButton = form.querySelector('button[type="submit"]');
    const urlInput =
      form.querySelector('input[type="url"]') ||
      form.querySelector('input[name="originalUrl"]');
    const value = urlInput.value.trim();

    if (!submitButton || !urlInput || value === '') {
      event.preventDefault();

      return;
    }

    submitButton.disabled = true;
    submitButton.textContent = 'Creating...';
  });
});
