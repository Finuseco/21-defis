# CDD ASBL
Site HTML léger + API Node et PostgreSQL. Voir `deploy.md`.
- Pages publiques : accueil, vision (message à la nation), programme (chemin), actualités, députés, histoire, adhésion, contact.
- Espace membre (`espace.html`) : carte, grade, défis du CDD ASBL (privés, servis par l'API), abonnements aux députés.
- Administration (`admin.html`) : comptes individuels, gestion des membres et des candidatures, statistiques par province, suggestions et journal. Le rôle rédacteur est limité aux articles. Voir `deploy.md` pour créer le premier compte.
- Images : remplacer `public/images/peuple.svg|enfants.svg|paix.svg` par vos photos (mêmes noms de fichier dans index.html à adapter).
- Contenu privé des défis : `private/defis.json` (jamais servi en fichier).
