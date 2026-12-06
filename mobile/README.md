# Application CDD ASBL (React Native, iOS et Android)

Expo SDK 52. API : `https://cdd.cd/api/mobile/v1` (voir `api/ANDROID.md`).

    cd mobile
    npm install
    npx expo install --fix      # aligne les versions des modules natifs
    npx eas init                # renseigne extra.eas.projectId dans app.json (nécessaire aux notifications)
    npx expo start              # test avec Expo Go ou un build de développement
    npm run build:android       # APK/AAB via EAS ; npm run build:ios

Notifications : EAS gère les clés FCM (Android) et APNs (iOS). Les notifications ne fonctionnent pas sur simulateur.
Écrans : Connexion, Accueil (menu), Actualités/Annonces/Magazines, Article, Messages, Discussion (photos), Recherche par numéro, Notifications, Profil (photo).
