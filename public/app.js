document.addEventListener("DOMContentLoaded", () => {
  const params = new URLSearchParams(location.search);
  if (params.has("error")) {
    const notice = document.getElementById("notice");
    if (notice) {
      notice.hidden = false;
      notice.textContent = "Discord sign-in could not be completed. Check the OAuth configuration and try again.";
    }
  }
});
