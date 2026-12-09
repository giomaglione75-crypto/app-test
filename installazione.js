"use strict";

window.InstallazioneApp = (() => {
  function detectPlatform({ userAgent = "", platform = "", maxTouchPoints = 0,
    standalone = false, hasInstallPrompt = false } = {}) {
    const ua = String(userAgent);
    const ios = /iPhone|iPad|iPod/i.test(ua) || (platform === "MacIntel" && maxTouchPoints > 1);
    const android = /Android/i.test(ua);
    const chrome = /Chrome|Chromium|CriOS/i.test(ua) && !/EdgA|OPR|SamsungBrowser/i.test(ua);
    const safari = /Safari/i.test(ua) && !/Chrome|Chromium|CriOS|FxiOS|EdgiOS/i.test(ua);
    if (standalone) {
      return { platform: "installata", canPrompt: false,
        title: "App già installata",
        steps: ["Stai già usando l’app dalla schermata Home: non devi installarla di nuovo."] };
    }
    if (android && chrome) {
      return { platform: "android-chrome", canPrompt: Boolean(hasInstallPrompt),
        title: "Installa l’app su Android",
        steps: hasInstallPrompt
          ? ["Tocca il pulsante Installa qui sotto.", "Conferma con Installa nella finestra di Chrome.",
            "Apri Fogli di viaggio dalla nuova icona sulla schermata Home."]
          : ["Apri il menu ⋮ di Chrome, in alto a destra.",
            "Tocca Installa app oppure Aggiungi a schermata Home.",
            "Conferma con Installa o Aggiungi, poi apri la nuova icona."] };
    }
    if (android) {
      return { platform: "android-altro", canPrompt: false,
        title: "Installa l’app su Android",
        steps: ["Apri questa pagina con Chrome: l’installazione completa funziona da lì.",
          "In Chrome apri il menu ⋮ e tocca Installa app oppure Aggiungi a schermata Home.",
          "Conferma e apri la nuova icona sulla schermata Home."] };
    }
    if (ios && safari) {
      return { platform: "iphone-safari", canPrompt: false,
        title: "Installa l’app su iPhone",
        steps: ["Tocca il pulsante Condividi di Safari (il quadrato con la freccia in su).",
          "Scorri e tocca Aggiungi alla schermata Home.",
          "Se compare Apri come app web, attivalo. Poi tocca Aggiungi.",
          "Apri Fogli di viaggio dalla nuova icona e caricala una volta con Internet attivo."] };
    }
    if (ios) {
      return { platform: "iphone-altro", canPrompt: false,
        title: "Installa l’app su iPhone",
        steps: ["Su iPhone l’installazione si fa da Safari: apri questa pagina con Safari.",
          "Tocca Condividi, poi Aggiungi alla schermata Home.",
          "Tocca Aggiungi e apri la nuova icona."] };
    }
    return { platform: "desktop", canPrompt: Boolean(hasInstallPrompt),
      title: "Installa l’app sul computer",
      steps: hasInstallPrompt
        ? ["Tocca il pulsante Installa qui sotto e conferma."]
        : ["In Chrome o Edge cerca Installa app nel menu del browser.",
          "Su Mac con Safari puoi usare File → Aggiungi al Dock.",
          "In alternativa continua a usare l’app dal browser: i dati restano su questo dispositivo."] };
  }

  return { detectPlatform };
})();
