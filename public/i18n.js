/* SoundTime Listing — interface translations (no external dependencies). */
(() => {
  "use strict";

  const I18N = {
    en: {
      meta: {
        title: "SoundTime — Public Instance Directory",
        description: "Discover community-run SoundTime instances and find your place in the open, federated music network."
      },
      nav: {
        skip: "Skip to content",
        home: "SoundTime directory home",
        directory: "Directory",
        primary: "Primary navigation",
        docs: "Docs"
      },
      actions: {
        theme: "Toggle color theme",
        language: "Interface language",
        copy: "Copy",
        copied: "Copied",
        copyCode: "Copy JSON example",
        copyFailed: "Copy failed"
      },
      hero: {
        eyebrow: "One network. Countless communities.",
        title: "Find your place in the open music network.",
        subtitle: "Explore independent SoundTime instances, meet their communities and choose the server that sounds like home.",
        ctaExplore: "Explore instances",
        ctaAdd: "List your instance"
      },
      stats: {
        label: "Network at a glance",
        online: "Online nodes",
        tracks: "Tracks across the network",
        users: "Community members"
      },
      directory: {
        kicker: "Public directory",
        title: "Explore the network",
        results: "Instance results"
      },
      search: {
        label: "Search instances",
        placeholder: "Search by name, domain or description…",
        clear: "Clear search"
      },
      filters: {
        label: "Filters",
        open: "Open registration",
        p2p: "P2P enabled",
        offline: "Show offline"
      },
      sort: {
        label: "Sort by",
        tracks: "Tracks ↓",
        users: "Users ↓",
        name: "Name A→Z",
        recent: "Recently seen"
      },
      results: {
        loading: "Loading instances…",
        countOne: "{count} instance",
        countOther: "{count} instances",
        refreshFailed: "Refresh failed — showing the previous results."
      },
      node: {
        online: "Online",
        offline: "Offline",
        open: "Open",
        inviteOnly: "Invite only",
        versionTag: "v{version}",
        version: "Version {version}",
        noDescription: "This instance has not added a description yet.",
        track: "track",
        tracks: "tracks",
        user: "member",
        users: "members",
        peerId: "Peer ID",
        copyPeerId: "Copy peer ID",
        copied: "Peer ID copied",
        visit: "Visit",
        visitLabel: "Visit {name}",
        lastSeen: "Last seen {time}",
        seenUnknown: "Last seen unknown",
        downFor: "Offline for {duration}",
        downUnknown: "Offline — duration unknown"
      },
      time: {
        justNow: "just now",
        unknown: "unknown",
        lessThanHour: "< 1 h",
        minutes: "{count} min",
        hours: "{count} h",
        days: "{count} d",
        daysHours: "{days} d {hours} h"
      },
      empty: {
        title: "No instances match your filters",
        body: "Try another search or reset the filters to see the whole network.",
        reset: "Reset filters"
      },
      error: {
        title: "The directory couldn’t be reached",
        body: "Check your connection and try again. Your filters are safe.",
        retry: "Try again"
      },
      add: {
        kicker: "Grow the network",
        title: "List your instance",
        description: "SoundTime is powered by independent hosts. Register your server and help listeners find their next musical home.",
        adminTitle: "Enable it from your SoundTime admin",
        adminStep1: "Open Admin → Settings on your instance.",
        adminStep2: "Enable",
        adminStep3: "Set Listing Server URL to",
        adminDefaultNote: "The built-in default points to an old server that is offline.",
        adminAutomation: "Your node then registers itself, sends heartbeats every 5 minutes, and delists itself if you disable the toggle. No token to manage manually.",
        manualTitle: "Manual / advanced (API)",
        challenge: "Recommended: use the v2 ownership challenge — POST /api/v2/announce/challenge, publish the nonce at https://<domain>/.well-known/soundtime-listing-challenge, then POST /api/v2/announce/verify. The previous /api/announce method below still works.",
        endpointLabel: "Registration endpoint",
        requirement: "Your instance must be publicly reachable on /healthz before it can join the directory.",
        heartbeat: "For future heartbeats, send the same request with your token instead of null.",
        warningTitle: "Save your token.",
        warning: "The first response contains a secret token. Keep it safe: you will need it for heartbeats and to remove your instance.",
        docs: "Read the setup documentation",
        snippetLabel: "Example JSON body",
        snippetAria: "JSON request body example"
      },
      footer: {
        tagline: "Federated music, independently hosted.",
        license: "Open source under AGPL-3.0",
        rules: "Instances are health-checked every 5 minutes and removed after 48 hours offline."
      }
    },

    fr: {
      meta: {
        title: "SoundTime — Annuaire public d’instances",
        description: "Découvrez les instances SoundTime gérées par la communauté et trouvez votre place dans le réseau musical ouvert et fédéré."
      },
      nav: {
        skip: "Aller au contenu",
        home: "Accueil de l’annuaire SoundTime",
        directory: "Annuaire",
        primary: "Navigation principale",
        docs: "Documentation"
      },
      actions: {
        theme: "Changer de thème",
        language: "Langue de l’interface",
        copy: "Copier",
        copied: "Copié",
        copyCode: "Copier l’exemple JSON",
        copyFailed: "Copie impossible"
      },
      hero: {
        eyebrow: "Un réseau. Une infinité de communautés.",
        title: "Trouvez votre place dans le réseau musical ouvert.",
        subtitle: "Explorez les instances SoundTime indépendantes, découvrez leurs communautés et choisissez le serveur qui vous ressemble.",
        ctaExplore: "Explorer les instances",
        ctaAdd: "Référencer votre instance"
      },
      stats: {
        label: "Le réseau en un coup d’œil",
        online: "Nœuds en ligne",
        tracks: "Morceaux sur le réseau",
        users: "Membres de la communauté"
      },
      directory: {
        kicker: "Annuaire public",
        title: "Explorez le réseau",
        results: "Résultats de l’annuaire"
      },
      search: {
        label: "Rechercher des instances",
        placeholder: "Rechercher par nom, domaine ou description…",
        clear: "Effacer la recherche"
      },
      filters: {
        label: "Filtres",
        open: "Inscription ouverte",
        p2p: "P2P activé",
        offline: "Afficher hors ligne"
      },
      sort: {
        label: "Trier par",
        tracks: "Morceaux ↓",
        users: "Membres ↓",
        name: "Nom A→Z",
        recent: "Activité récente"
      },
      results: {
        loading: "Chargement des instances…",
        countOne: "{count} instance",
        countOther: "{count} instances",
        refreshFailed: "Actualisation impossible — les résultats précédents sont affichés."
      },
      node: {
        online: "En ligne",
        offline: "Hors ligne",
        open: "Ouvert",
        inviteOnly: "Sur invitation",
        versionTag: "v{version}",
        version: "Version {version}",
        noDescription: "Cette instance n’a pas encore ajouté de description.",
        track: "morceau",
        tracks: "morceaux",
        user: "membre",
        users: "membres",
        peerId: "ID de pair",
        copyPeerId: "Copier l’ID de pair",
        copied: "ID de pair copié",
        visit: "Visiter",
        visitLabel: "Visiter {name}",
        lastSeen: "Dernière activité {time}",
        seenUnknown: "Dernière activité inconnue",
        downFor: "Hors ligne depuis {duration}",
        downUnknown: "Hors ligne — durée inconnue"
      },
      time: {
        justNow: "à l’instant",
        unknown: "inconnue",
        lessThanHour: "< 1 h",
        minutes: "{count} min",
        hours: "{count} h",
        days: "{count} j",
        daysHours: "{days} j {hours} h"
      },
      empty: {
        title: "Aucune instance ne correspond à vos filtres",
        body: "Essayez une autre recherche ou réinitialisez les filtres pour afficher tout le réseau.",
        reset: "Réinitialiser les filtres"
      },
      error: {
        title: "Impossible de contacter l’annuaire",
        body: "Vérifiez votre connexion, puis réessayez. Vos filtres sont conservés.",
        retry: "Réessayer"
      },
      add: {
        kicker: "Faites grandir le réseau",
        title: "Référencez votre instance",
        description: "SoundTime vit grâce à des hébergeurs indépendants. Inscrivez votre serveur et aidez les auditeurs à trouver leur prochain foyer musical.",
        adminTitle: "Activez-le depuis l’admin SoundTime",
        adminStep1: "Ouvrez Admin → Settings sur votre instance.",
        adminStep2: "Activez",
        adminStep3: "Réglez Listing Server URL sur",
        adminDefaultNote: "Le défaut intégré pointe vers un ancien serveur hors ligne.",
        adminAutomation: "Votre nœud s’inscrit alors automatiquement, envoie des heartbeats toutes les 5 minutes et se désinscrit de lui-même si vous désactivez l’option. Aucun jeton à gérer manuellement.",
        manualTitle: "Méthode manuelle (API)",
        challenge: "Méthode recommandée : utilisez le challenge de propriété v2 — POST /api/v2/announce/challenge, publiez le nonce sur https://<domain>/.well-known/soundtime-listing-challenge, puis appelez POST /api/v2/announce/verify. L’ancienne méthode /api/announce ci-dessous fonctionne toujours.",
        endpointLabel: "Point d’accès d’inscription",
        requirement: "Votre instance doit être accessible publiquement via /healthz pour pouvoir rejoindre l’annuaire.",
        heartbeat: "Pour les actualisations suivantes, envoyez la même requête avec votre jeton à la place de null.",
        warningTitle: "Sauvegardez votre jeton.",
        warning: "La première réponse contient un jeton secret. Conservez-le précieusement : il sera indispensable pour les actualisations et pour retirer votre instance.",
        docs: "Consulter la documentation d’installation",
        snippetLabel: "Exemple de corps JSON",
        snippetAria: "Exemple de corps de requête JSON"
      },
      footer: {
        tagline: "La musique fédérée, hébergée indépendamment.",
        license: "Logiciel libre sous licence AGPL-3.0",
        rules: "Les instances sont vérifiées toutes les 5 minutes, puis supprimées après 48 h hors ligne."
      }
    }
  };

  function detectLanguage() {
    try {
      const saved = localStorage.getItem("st-lang");
      if (saved === "fr" || saved === "en") return saved;
    } catch (_) { /* Fall back to the browser language. */ }
    const browserLanguage = (navigator.languages && navigator.languages[0]) || navigator.language || "en";
    return browserLanguage.toLowerCase().startsWith("fr") ? "fr" : "en";
  }

  let activeLanguage = detectLanguage();

  function getLanguage() {
    return activeLanguage;
  }

  function lookup(language, key) {
    return key.split(".").reduce((value, part) => value && value[part], I18N[language]);
  }

  function t(key, params = {}) {
    const template = lookup(activeLanguage, key) ?? lookup("en", key) ?? key;
    return String(template).replace(/\{([\w]+)\}/g, (match, name) =>
      Object.prototype.hasOwnProperty.call(params, name) ? String(params[name]) : match
    );
  }

  function applyI18n() {
    document.documentElement.lang = activeLanguage;
    document.title = t("meta.title");

    const description = document.querySelector('meta[name="description"]');
    if (description) description.content = t("meta.description");
    document.querySelectorAll('meta[property="og:title"], meta[name="twitter:title"]').forEach((meta) => {
      meta.content = t("meta.title");
    });
    document.querySelectorAll('meta[property="og:description"], meta[name="twitter:description"]').forEach((meta) => {
      meta.content = t("meta.description");
    });

    document.querySelectorAll("[data-i18n]").forEach((element) => {
      element.textContent = t(element.dataset.i18n);
    });
    document.querySelectorAll("[data-i18n-aria]").forEach((element) => {
      element.setAttribute("aria-label", t(element.dataset.i18nAria));
    });
    document.querySelectorAll("[data-i18n-title]").forEach((element) => {
      element.title = t(element.dataset.i18nTitle);
    });
    document.querySelectorAll("[data-i18n-placeholder]").forEach((element) => {
      element.placeholder = t(element.dataset.i18nPlaceholder);
    });

    const selector = document.getElementById("language-select");
    if (selector) selector.value = activeLanguage;

    if (window.SoundTimeDirectory && typeof window.SoundTimeDirectory.render === "function") {
      window.SoundTimeDirectory.render();
    }
    document.dispatchEvent(new CustomEvent("soundtime:languagechange", {
      detail: { language: activeLanguage }
    }));
  }

  function setLanguage(language) {
    if (language !== "fr" && language !== "en") return;
    activeLanguage = language;
    try {
      localStorage.setItem("st-lang", language);
    } catch (_) { /* The selected language still applies for this session. */ }
    applyI18n();
  }

  window.I18N = I18N;
  window.t = t;
  window.getLanguage = getLanguage;
  window.applyI18n = applyI18n;
  window.setLanguage = setLanguage;
})();
