# API Android du CDD ASBL

Base HTTPS de production `https://cdd.cd/api/mobile/v1`. Les requêtes POST utilisent
`Content-Type: application/json`. Les réponses sont JSON, sauf la photo de profil.
Les routes privées attendent `Authorization: Bearer <token>`. Conserver le jeton
dans un stockage chiffré par Android Keystore et l’effacer à la déconnexion.

| Méthode et route | Données et réponse |
| --- | --- |
| POST `/connexion` | `numero` (chaîne), `mot_de_passe`. Renvoie `token`, `token_type`, `expires_in`. |
| POST `/deconnexion` | Corps vide `{}`. Révoque le jeton courant. |
| GET `/adhesion/options` | Serment, version, motifs et profil présidentiel. |
| GET `/adhesion/branche?amb=ID&r=CODE` | Vérifie le code d’affiliation ou le numéro de membre de l’ambassadeur actif. `r` est facultatif. |
| POST `/adhesion` | Enregistre un nouveau membre en attente. Renvoie le numéro et le jeton de ce nouveau compte. |
| GET `/parrainage` | Branche active, identifiant et numéro de l’ambassadeur, code de parrainage du membre connecté. |
| GET `/profil` | Données du membre connecté et sa nomination active, si elle existe. |
| GET `/profil/photo` | Portrait privé du membre connecté. |
| GET `/reseau` | Tableau du relais, selon le périmètre de la nomination active. |
| GET `/activites` | Crédits SMS, compteurs du réseau et 50 dernières campagnes. |
| POST `/campagnes/sms/devis` | Compte des destinataires, crédits SMS disponibles et manquants. |
| POST `/campagnes/sms/lancer` | Même ciblage, avec `cle` (UUID). Renvoie l’identifiant et le total. Réutiliser le même UUID et le même corps lors d’une reprise réseau. |
| POST `/campagnes/annuler` | `id` de la campagne du compte connecté. |

Pour l’adhésion, le contrat reprend le formulaire web. Champs `prenom`, `nom`,
`postnom`, `date_naissance` (AAAA-MM-JJ), `email`, `telephone`, `pays`,
`province`, `region`, `ville`, `nationalite`, `piece_type`, `piece_numero`,
`piece_image`, `portrait`, `mot_de_passe`, `ambassadeur`, `parrain`
(facultatif), `charte`, `rgpd`, `serment`, `serment_version`,
`suivi_president`, `motifs` et `accepte_messages` (facultatif). Les images
sont des URL de données Base64, avec 2 Mio maximum pour le portrait et 5 Mio pour
la pièce. Le mot de passe doit être choisi par la personne qui adhère.

Pour les SMS, transmettre `nom`, `message`, `province`, éventuellement
`secteur` et `role` (`tous`, `membre`, `depute`, `ambassadeur`).
Le secteur correspond à une égalité de libellé, sans tenir compte de la casse,
sur la région, la ville, le territoire ou la commune. `{nom}` personnalise le
message. Seuls les membres validés ayant accepté les communications sont
éligibles. Un député cible ses abonnés dans sa province, un ambassadeur sa
branche, un président provincial sa province, et le président national la
province qu’il sélectionne. Un SMS consomme un crédit.

L’administration générale attribue les crédits et lance ses propres
communications dans le portail web. Lorsqu’elle lance une campagne, elle
sélectionne explicitement le portefeuille à débiter. L’encaissement d’une
cotisation et l’attribution de crédits SMS sont deux opérations distinctes.

Les erreurs renvoient `error`. Traiter notamment 401 (session absente ou expirée),
402 (crédits insuffisants), 403 (autorisation), 409 (conflit) et 429 (limite,
respecter `Retry-After`).

## Application mobile React Native (iOS et Android) : routes ajoutées

Même base `https://cdd.cd/api/mobile/v1` et même jeton Bearer. Code de l'application : `mobile/`.

| Méthode et route | Rôle |
| --- | --- |
| GET `/accueil` | Tableau de bord : membre et rôle, compteurs (notifications, messages non lus, abonnés, parrainages), 5 derniers articles. |
| GET `/articles?cat=&avant=ID&limit=` | Actualités, annonces, communiqués, magazines (`cat` : actualite, politique, visite, evenement, annonce, communique, magazine). Pagination par `suivant`. |
| GET `/article?id=` | Un article ; `document` = lien PDF d'un magazine. |
| POST `/appareils` | `{jeton, plateforme}` : enregistre le jeton Expo Push de l'appareil. POST `/appareils/supprimer` à la déconnexion. |
| GET `/notifications`, POST `/notifications/lues` | Historique ; `{id}` ou `{}` pour tout marquer lu. |
| POST `/profil/photo` | `{photo}` : remplace l'unique photo du membre (l'ancien fichier est supprimé). |
| GET `/membres/photo?numero=` | Photo d'un membre validé (jeton requis). |
| GET `/membres/recherche?numero=` | Recherche par numéro de membre ; `peut_ecrire` indique si une discussion est possible. |
| GET `/conversations`, POST `/conversations` `{numero}` | Liste ; ouvre (ou retrouve) la discussion avec un membre. |
| GET `/conversations/messages?id=&avant=` | 40 messages ; marque les messages reçus comme lus. |
| POST `/messages` | `{conversation, texte, cle (UUID), image?}` : la même `cle` renvoyée après une coupure ne crée pas de doublon. Photo : 700 Ko maximum. |
| GET `/messages/image?id=` | Photo d'un message, réservée aux deux participants. |
| POST `/suivre`, GET `/depute`, GET `/deputes` | Abonnement à un député (le député reçoit une notification) et fiches. |

Règles : un membre écrit aux députés et aux ambassadeurs (ou à quiconque lui a déjà écrit). 30 messages par minute, 20 nouvelles discussions par heure. Les photos de discussion sont supprimées après 90 jours (le texte reste).

Notifications push : à la première publication d'un article, une notification est créée pour chaque membre validé (jamais en double) ; le serveur les envoie toutes les 5 secondes au service Expo, avec `data = {type:'article', id}` : un appui ouvre l'article dans l'application. Une notification est aussi créée pour le député à chaque nouvel abonné, et pour le destinataire d'un message (une seule non lue par discussion). Les jetons refusés par Expo (`DeviceNotRegistered`) sont supprimés.

Mise en service : réappliquer `db/schema.sql` (idempotent) ; aucune variable d'environnement nouvelle.

### Écrans député et adhésion (application mobile)

- **Mes campagnes** : GET `/activites` (crédits, compteurs, 50 dernières campagnes), puis POST `/campagnes/sms/devis` (estimation) et POST `/campagnes/sms/lancer` avec une `cle` UUID créée à chaque modification du formulaire. POST `/campagnes/annuler` pour une campagne en cours. Visible pour les députés, ambassadeurs et présidents.
- **Adhésion** : GET `/adhesion/options`, GET `/adhesion/branche?amb=` (vérifie l'ambassadeur), POST `/adhesion` (corps décrit plus haut). La réponse contient `numero` et `token` : l'application affiche le numéro, puis ouvre la session avec ce jeton. Le compte reste « en attente » jusqu'à la validation.

## Notifications push enrichies (appli + site web)

**Appli mobile** : chaque push porte le logo CDD (icône blanche `assets/notification-icon.png`, couleur #0a2470, canal `cdd`), le titre, le texte et, sur iOS, l'image (`richContent`). Application ouverte, une bannière maison (logo + image) s'affiche. Un clic ouvre la page de l'actualité (`{type:'article', id}`), y compris appli fermée. Limite : sur Android, l'image n'apparaît pas dans la barre système avec Expo Push ; elle est visible dans la bannière interne, la liste des notifications et l'article. iOS : image dans la notification = build EAS avec extension de service.

**Site web (Web Push)** : bouton « Recevoir les notifications » dans le pied de page ; service worker `sw.js` à la racine (HTTPS obligatoire).
Déploiement :
1. `node api/webpush.js` → génère `VAPID_PUBLIC_KEY` / `VAPID_PRIVATE_KEY` ; les mettre dans l'environnement du serveur, avec `VAPID_SUBJECT` (ex. `mailto:contact@cdd.cd`).
2. Réappliquer `db/schema.sql` (idempotent : tables `abonnements_web`, `diffusions_web`).
3. À la publication d'un article, le worker envoie push mobile puis push web (logo, image, ouverture de `/article.html?id=N`).
