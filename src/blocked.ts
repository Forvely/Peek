const params = new URLSearchParams(window.location.search);
const destination = params.get('destination');

const continueButton = document.getElementById("continue-site");
continueButton?.addEventListener("click",async function () {
  if (destination) {
    const endsAt = Date.now() + 5 * 60 * 1000;
    await chrome.storage.local.set({ endsAt });
    console.log("endtime: ", endsAt)
    window.location.href = destination
  }
});


