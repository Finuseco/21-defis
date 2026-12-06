# CDD ASBL
Site HTML léger + API Node et PostgreSQL. Voir `deploy.md`.
- Pages publiques : accueil, vision (message à la nation), programme (chemin), actualités, députés, histoire, adhésion, contact.
- Espace membre (`espace.html`) : carte, grade, défis du CDD ASBL (privés, servis par l'API), abonnements aux députés.
- Administration (`admin.html`) : comptes individuels, gestion des membres et des candidatures, statistiques par province, suggestions et journal. Le rôle rédacteur est limité aux articles. Voir `deploy.md` pour créer le premier compte.
- Ressources (`ressources.html`) : fiches, documents et visuels à télécharger ou imprimer, réservés aux ambassadeurs, aux responsables du réseau et à l’administration. Fichiers dans `private/ressources/`, catalogue dans `api/ressources.js`.
- Images : remplacer `public/images/peuple.svg|enfants.svg|paix.svg` par vos photos (mêmes noms de fichier dans index.html à adapter).
- Contenu privé des défis : `private/defis.json` (jamais servi en fichier).

## API réutilisables

- Actualités publiques : `GET /api/articles` et `GET /api/article?id=…`.
- Fiche du titulaire connecté : `GET /api/moi/fiche` et `GET /api/moi/fiche.pdf`.
- Vérification par QR : `POST /api/fiche/verifier` avec `numero` et `code`.
- Newsletter : `POST /api/newsletter/inscrire`, `/api/newsletter/confirmer` et `/api/newsletter/desabonner`.

Les appels privés utilisent la session existante. La configuration du domaine et du SMTP figure dans [le guide de déploiement](deploy.md).
