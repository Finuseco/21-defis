# Déploiement — CDD ASBL

## 1. Base de données PostgreSQL

Pour une installation depuis Adminer, importez [db/schema.sql](db/schema.sql) dans la base PostgreSQL sélectionnée. Voir [le guide de la base](db/README.md).
```bash
sudo -u postgres createuser defis --pwprompt
sudo -u postgres createdb defis -O defis
psql postgres://defis:MOT_DE_PASSE@localhost/defis -f db/schema.sql
```

## 2. Application
```bash
cd /var/www/cdd-asbl # dépôt Git déjà cloné
npm install --omit=dev
cp .env.example .env     # puis renseigner les valeurs
set -a; . ./.env; set +a
pm2 start api/server.js --name defis-api --update-env
pm2 save
```
Pour mettre à jour une installation existante, chargez les variables de `.env`, puis appliquez le schéma avant de redémarrer l’API.

```bash
git pull --ff-only origin main
npm install --omit=dev
set -a; . ./.env; set +a
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f db/schema.sql
pm2 restart defis-api --update-env
```

## 3. Nginx
```nginx
server {
  server_name votre-domaine.com;
  root /var/www/cdd-asbl;  index index.html;
  client_max_body_size 10m;                 # capture de pièce d'identité
  location ^~ /api/ { proxy_pass http://127.0.0.1:8096; proxy_set_header X-Forwarded-For $remote_addr; proxy_set_header Host $host; proxy_set_header X-Forwarded-Proto $scheme; }
  location ~ /\.(?!well-known(?:/|$)) { deny all; }
  location ~ ^/(?:data|private|db|node_modules)(?:/|$) { deny all; }
  location ~* \.(md|sql|json)$ { deny all; }
}
```

## 4. Configuration à fournir (dans `.env`)
- **Nginx** : activez `TRUST_PROXY=true` avec la configuration ci-dessus pour limiter les connexions par IP cliente. Configurez le certificat HTTPS et laissez l’API écouter sur `127.0.0.1`.
- **Domaine** : `SITE_URL`.
- **CashPay All** : `CASHPAY_API_KEY`, `CASHPAY_API_SECRET`. Enregistrer dans le tableau de bord CashPay le webhook `https://votre-domaine.com/api/webhooks/cashpay`. Les SMS passent par la même clé (solde SMS du compte CashPay).
- **E-mail** : `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS` et `MAIL_FROM` pour la boîte du domaine.
- Tant que ces valeurs manquent, la recharge, les SMS et les e-mails restent désactivés (le reste du site fonctionne).

## 5. Points importants
- **`DATA_KEY`** chiffre les numéros de pièce d'identité : la sauvegarder séparément, la perdre rend ces numéros illisibles.
- Le dossier `data/` (captures de pièces, photos) est hors du site public ; à sauvegarder avec la base (`pg_dump`).
- Tarifs modifiables : table `parametres` (`prix_sms_usd`, `prix_email_usd`, `recharge_min_usd`). Âge minimum : `MIN_AGE`.
## 6. Créer le premier administrateur

Le schéma doit déjà être appliqué. Depuis le dossier du site, utilisez Bash avec `DATABASE_URL` chargé.

```bash
read -rsp 'Mot de passe du compte (12 caractères minimum) : ' defis_admin_password
echo
if defis_admin_hash=$(printf '%s' "$defis_admin_password" | node api/empreinte-admin.js); then
  ADMIN_PASSWORD_HASH="$defis_admin_hash" psql "$DATABASE_URL" \
    -v email='administration@exemple.cd' -v nom='Administration CDD ASBL' \
    -v role=administrateur -f db/creer-compte-admin.sql
fi
unset defis_admin_password defis_admin_hash
```

Renseignez l’adresse réelle avant d’exécuter la requête et ouvrez `/admin.html` sur le domaine correspondant à `SITE_URL`. Utilisez `-v role=redacteur` pour créer un compte qui peut préparer ses propres brouillons. Seul l’administrateur général peut publier, modifier ou retirer un article publié. Pour révoquer l’accès d’un compte interne, passez `actif` à `FALSE` dans `comptes_admin`. L’ancien code partagé est remplacé par ces comptes individuels.

La suspension et le blocage coupent l’accès immédiatement et mettent les campagnes en attente. Rétablir le compte réapplique son état d’adhésion précédent. La suppression retire définitivement l’accès et le profil public depuis l’interface, ferme les campagnes et conserve les données nécessaires à l’historique financier et aux contrôles de doublon. Des messages déjà transmis au fournisseur peuvent encore être distribués.

Pour afficher les abonnés de Patrick et accepter les suggestions sur sa page, attribuez le grade `candidat` à son compte validé et définissez `PATRICK_NUMERO` dans `.env` avec son numéro de membre. Les autres profils publics acceptent les suggestions des membres validés.

## 7. Activer les nouvelles adhésions

Appliquez `db/schema.sql`, puis configurez `PATRICK_NUMERO` avec le numéro du compte présidentiel du mouvement. Ce compte doit être validé, avoir le grade `candidat` et posséder un profil public. Sur une base vierge, le compte présidentiel doit être provisionné ou importé avant d’ouvrir le formulaire public. Sans ce profil, l’API refuse l’adhésion afin de garantir l’abonnement demandé à l’inscription.

Le nouveau membre reçoit son numéro dès son inscription. Le serment, sa version et sa date d’acceptation ainsi que les réponses au questionnaire sont visibles dans **Membres → Voir l’adhésion**. La recherche du numéro exact de la pièce utilise l’empreinte existante. Le tableau de bord affiche les totaux par motif.

Un membre validé peut déposer une candidature de député. Un député validé peut déposer une candidature de gouverneur. Dans **Candidatures**, ouvrez le dossier du membre et contrôlez son identité avant de choisir **Valider et certifier**. La validation met à jour le grade et le badge du profil ensemble. Les anciennes adhésions restent consultables sans réponses inventées. Pour une candidature ancienne sans serment, refusez-la et demandez à la personne de déposer une nouvelle demande avec son engagement.

## 8. SMS et e-mails de bienvenue

- Renseignez `CASHPAY_API_KEY` sur le serveur. Renseignez `SMS_SENDER_ID` uniquement si cet expéditeur est enregistré chez CashPay All. Attribuez une valeur stable et unique à `SMS_IDEMPOTENCY_NAMESPACE` si plusieurs bases utilisent la même clé ou le même domaine. Chaque tentative SMS conserve la même requête et la même clé d’idempotence. Un résultat incertain reste en attente de rapprochement.
- Renseignez la boîte d’envoi du domaine dans `SMTP_HOST`, `SMTP_USER`, `SMTP_PASS` et `MAIL_FROM`. Utilisez les réglages transmis par votre hébergeur, généralement `SMTP_PORT=587` et `SMTP_SECURE=false` pour STARTTLS, ou `SMTP_PORT=465` et `SMTP_SECURE=true` pour TLS dès la connexion.
- Une adhésion confirmée par le serveur crée une notification de bienvenue par SMS et par e-mail avec le nom, le numéro de membre et l’état de la demande. Les notifications partent en arrière-plan lorsque le canal est configuré, indépendamment des campagnes. Le dossier d’adhésion indique l’état de chaque notification.
- Le tableau des campagnes SMS compte les demandes acceptées par CashPay. Un crédit du portefeuille couvre un segment, signature comprise. Les envois de bienvenue utilisent le compte du mouvement.
- WhatsApp requiert un abonnement actif et un modèle approuvé pour le compte partenaire avant toute mise en service.

[Documentation SMS](https://developer.cashpay-all.com/dev/api/sms) · [Authentification](https://developer.cashpay-all.com/dev/docs/authentication) · [Documentation WhatsApp](https://developer.cashpay-all.com/dev/api/whatsapp)

## 9. Relais, nominations et affiliation

Appliquez le schéma puis, depuis **Administration → Relais et nominations**, recherchez un membre validé pour nommer le président national et les responsables provinciaux. Le code d’affiliation est exigé côté serveur pour toute nouvelle adhésion. Nommez donc au moins un ambassadeur avant d’ouvrir les nouvelles inscriptions.

- L’administrateur général nomme ou remplace tous les responsables. Le président national nomme ou remplace les présidents et vice-présidents provinciaux ainsi que les ambassadeurs. Le président provincial nomme ou remplace les ambassadeurs de sa province. Les vice-présidents consultent les relais de leur périmètre.
- Chaque siège de président ou de vice-président a un seul titulaire à la fois. Les nominations sont distinctes des grades de député et de gouverneur. Un président provincial, même déjà gouverneur dans le système, reçoit ses droits provinciaux par nomination.
- L’ambassadeur dispose d’un ID et d’un lien d’adhésion dans **Mon espace membre → Mon réseau**. Il peut accompagner une inscription avec ce formulaire. Le futur membre renseigne ses données et accepte lui-même les engagements. Un membre validé déjà affilié peut transmettre son propre lien de parrainage, qui conserve l’ID de la branche.
- Un ancien membre sans branche, ou dont la branche a été clôturée, peut entrer un ID actif dans **Mon réseau**. L’ancien ID cesse d’accepter les inscriptions quand sa nomination est remplacée.
- Les SMS et e-mails de nomination passent par les fournisseurs déjà configurés. Chaque nomination conserve sa date, son auteur, sa zone et son état.


### Ressources à télécharger (page `ressources.html`)

Les ambassadeurs, les présidents et vice-présidents nommés, et les administrateurs trouvent leurs fiches dans **Mon espace membre → Mon réseau → Ressources à télécharger** (ou **Administration → Vue d’ensemble**). Chaque fiche a une description, son format, sa taille, un bouton **Télécharger** et un bouton **Imprimer** (ouverture du PDF dans un nouvel onglet).

- Les fichiers sont dans `private/ressources/`, dossier déjà interdit par la règle nginx `/private/` : ils ne sortent que par l’API (`GET /api/ressources` et `GET /api/ressources/fichier?id=…`, ou `/api/admin/…` pour l’administration). Un membre sans nomination reçoit une erreur 403.
- Le catalogue (titre, description, catégorie, format) est dans `api/ressources.js`. **Pour ajouter ou remplacer une fiche** : copiez le fichier dans `private/ressources/`, ajoutez ou modifiez son entrée dans `RESSOURCES`, puis redémarrez l’API. Aucun changement de base de données.
- `node --test test/*.test.js` vérifie que chaque fichier du catalogue existe et que l’accès est bien réservé.

## 10. Profils et délégation de promotion

Appliquez `db/schema.sql` avant de redémarrer l’API. Le portrait est demandé lors des nouvelles adhésions. Les anciens membres peuvent l’ajouter depuis **Mon profil**. Le fichier est stocké dans `DATA_DIR/photos`. Les mini-profils de direction affichent les contacts déjà renseignés. Le portrait peut servir au profil public après une promotion vers un grade public. Le numéro et l’e-mail restent limités à l’espace personnel et à l’administration.

Depuis **Administration → Relais et nominations**, cliquez sur une province ou un nom pour ouvrir sa fiche, puis descendez jusqu’aux ambassadeurs et affiliés. L’évolution affiche les six derniers mois. Dans la fiche d’un ambassadeur, la direction générale peut accorder ou retirer la délégation de promotion. Une fois délégué, l’ambassadeur peut approuver la candidature signée d’un membre validé de sa branche et de sa province. La promotion, le badge et le journal sont mis à jour dans la même transaction.

## 11. Vues de pilotage

La direction générale dispose de la vue des 26 provinces dans **Relais et nominations**. Les cartes signalent les présidences non renseignées et les provinces sans ambassadeur actif. Le président national et le vice-président national retrouvent les totaux et l’activité nationale en lecture seule depuis **Mon réseau**. Les responsables provinciaux voient uniquement leur province, et les ambassadeurs suivent leurs affiliations, abonnements, promotions et campagnes dans leur propre périmètre. Les contacts privés restent dans l’espace personnel et l’administration.

## 12. Fiches d’adhésion et newsletter

Appliquez le schéma PostgreSQL et installez les dépendances avant le redémarrage de l’API. Configurez `SITE_URL=https://cdd.cd` lorsque le domaine est actif, ainsi que `CONTACT_EMAIL` lorsqu’une boîte professionnelle est disponible. Le QR utilise le domaine configuré. Une fiche générée avant un changement de domaine ne doit être conservée telle quelle que si l’ancienne URL reste joignable.

Le PDF et l’aperçu imprimable sont réservés au titulaire de la session. La fiche indique le grade et la fonction active au moment de l’édition. Les anciennes adhésions sans nationalité indiquent « Non renseignée » jusqu’à la saisie dans **Mon profil**. La vérification par QR consulte l’état actuel à l’aide d’un code signé, sans afficher l’identité ni les coordonnées. Le code-barres Code 128 contient uniquement le numéro de membre.

La newsletter envoie un lien de confirmation avant tout abonnement. Chaque première publication alimente la file d’envoi des abonnés confirmés. Les envois et confirmations nécessitent le SMTP configuré et les e-mails contiennent un lien de désabonnement distinct des campagnes.

### Connexion Google et Facebook

Après l’import de `db/schema.sql`, créez un client OAuth Google de type
**Application Web** et activez **Facebook Login** dans l’application Meta.
Enregistrez les URL de retour exactes qui correspondent à `SITE_URL`.

- Google — `https://cdd.cd/api/social/retour/google`
- Facebook — `https://cdd.cd/api/social/retour/facebook`

Renseignez `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`,
`FACEBOOK_CLIENT_ID` et `FACEBOOK_CLIENT_SECRET` dans l’environnement privé du
service, puis redémarrez-le. Pour Meta, l’identifiant et le secret de
l’application correspondent aux deux variables Facebook. Configurez l’écran
de consentement Google et les utilisateurs de test ou la mise en ligne dans
les consoles des fournisseurs. Les boutons s’affichent pour les fournisseurs
configurés. Aucun jeton Google ou Facebook n’est enregistré en base.

Un membre existant se connecte une première fois avec son numéro de membre,
puis choisit **Associer Google** ou **Associer Facebook** dans **Comptes
associés**. Une nouvelle personne peut commencer son adhésion avec un
fournisseur et compléter les justificatifs requis.
