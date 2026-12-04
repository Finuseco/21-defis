# Base PostgreSQL de CDD ASBL

[`schema.sql`](schema.sql) est le fichier SQL d’installation de l’application. Il regroupe les tables, clés étrangères, contraintes, index, valeurs initiales et fonctions PostgreSQL utilisées par l’API. Il s’importe dans PostgreSQL 14+ en une seule transaction. Il peut être rejoué sur une installation de cette même application. Il contient 26 tables et 34 clés étrangères. Il ne remplace pas une sauvegarde des données de production.

## Installer depuis Adminer

1. Connectez-vous à Adminer avec le pilote PostgreSQL et sélectionnez la base destinée à CDD ASBL. Utilisez un compte ayant les droits de création et de modification du schéma.
2. Dans **Importer**, sélectionnez `db/schema.sql` et lancez l’import. Un résultat sans erreur valide la transaction. Sur une installation existante, sauvegardez la base et les fichiers privés avant l’import.
3. Pour le premier compte d’administration, générez une empreinte scrypt avec `node api/empreinte-admin.js`, qui lit le mot de passe sur l’entrée standard. Dans **Commande SQL**, exécutez l’INSERT commenté à la fin de `schema.sql` en remplaçant les valeurs. La colonne `mot_de_passe` reçoit l’empreinte, composée du sel et du résultat scrypt. Le script `creer-compte-admin.sql` est réservé à `psql`.
4. Configurez l’environnement du serveur et démarrez l’API. La première adhésion publique nécessite déjà un profil présidentiel validé et un ambassadeur actif. Voir le [guide de déploiement](../deploy.md).

## Relations principales

| Fonction | Tables et relations |
| --- | --- |
| Adhésion et connexion | `membres` fournit le numéro unique via `membre_numero_seq`. `sessions` référence le membre. L’e-mail normalisé, le téléphone et l’empreinte du numéro de pièce sont uniques. `limites_connexion` limite les tentatives par empreinte de l’origine et de l’identifiant. |
| Questionnaire et serment | `engagements_adhesion` relie le membre au profil présidentiel suivi. `reponses_adhesion` relie le serment et les `motifs_adhesion`. |
| Administration | `comptes_admin`, `sessions_admin` et `journal_admin` gèrent les rôles administrateur et rédacteur, les accès et les décisions. |
| Relais et parrainage | `nominations_relais` relie chaque responsable à son membre, à l’auteur de la nomination et à sa délégation. `affiliations_relais` relie le membre à une nomination d’ambassadeur et, le cas échéant, à son parrain. Les annonces de nomination rejoignent `notifications_adhesion`. |
| Députés et communication | `candidatures` relie le candidat à l’administration ou au relais qui l’a examiné. `deputes`, `abonnements`, `suggestions_profils` et `contacts` gèrent le profil, les abonnés, les retours et les contacts déclarés. |
| Portefeuille et campagnes | `portefeuilles`, `mouvements` et `paiements` sont rattachés aux membres. `campagnes` appartient à un responsable et `campagne_envois` à une campagne. `parametres` contient les réglages tarifaires. Les fonctions SQL gèrent les opérations financières et les états d’envoi. |
| Articles et newsletter | `articles` référence son compte auteur. `newsletter_envois` relie chaque article aux abonnés de `newsletter_abonnements`, avec une seule entrée par article et par abonné. |

Les pièces et portraits sont stockés dans le répertoire privé `DATA_DIR`. La fiche d’adhésion est générée à la demande à partir de `membres` et de la nomination active. Les préférences du navigateur restent dans un cookie.

## Portail de connexion

L’adhérent utilise son **numéro de membre** et le mot de passe défini à l’inscription. Le portail accepte uniquement des chiffres et normalise les zéros placés en tête. Le numéro n’est pas un secret. L’API accepte les nouveaux mots de passe entre **7 et 128 caractères** et conserve les empreintes scrypt existantes.

Les deux portails utilisent des compteurs PostgreSQL distincts par numéro ou e-mail administratif et par IP, avec une fenêtre de 15 minutes. Une réponse générique couvre les identifiants incorrects et les comptes bloqués, suspendus ou supprimés. La connexion renouvelle la session et les requêtes provenant d’un autre site sont refusées, hors webhook authentifié. Les cookies de session sont `HttpOnly`, et `Secure` lorsque `SITE_URL` utilise HTTPS.

Avec Nginx, activez `TRUST_PROXY=true` si le proxy remplace l’en-tête `X-Forwarded-For` par `$remote_addr` et si l’API reste sur l’interface locale. Utilisez les règles du guide pour exclure `.env`, `db/`, `private/` et les fichiers de données de la racine HTTP. Les tests applicatifs ne vérifient pas la configuration effective du serveur de production.
