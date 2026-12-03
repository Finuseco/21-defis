# Déploiement — Les 21 Défis

## 1. Base de données PostgreSQL
```bash
sudo -u postgres createuser defis --pwprompt
sudo -u postgres createdb defis -O defis
psql postgres://defis:MOT_DE_PASSE@localhost/defis -f db/schema.sql
```

## 2. Application
```bash
git clone https://github.com/Finuseco/21-defis.git /var/www/21defis && cd /var/www/21defis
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
  root /var/www/21defis;  index index.html;
  client_max_body_size 10m;                 # capture de pièce d'identité
  location ^~ /api/ { proxy_pass http://127.0.0.1:8096; proxy_set_header X-Forwarded-For $remote_addr; proxy_set_header Host $host; proxy_set_header X-Forwarded-Proto $scheme; }
  location ~ ^/(data|private|db|\.git|node_modules)  { deny all; }
  location ~* \.(md|sql|json)$ { deny all; }
  location /public/data/ { allow all; }
}
```

## 4. Configuration à fournir (dans `.env`)
- **Domaine** : `SITE_URL`.
- **CashPay All** : `CASHPAY_API_KEY`, `CASHPAY_API_SECRET`. Enregistrer dans le tableau de bord CashPay le webhook `https://votre-domaine.com/api/webhooks/cashpay`. Les SMS passent par la même clé (solde SMS du compte CashPay).
- **E-mail** : `SMTP_HOST`, `SMTP_USER`, `SMTP_PASS`, `MAIL_FROM`.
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
    -v email='administration@exemple.cd' -v nom='Administration 21 Défis' \
    -v role=administrateur -f db/creer-compte-admin.sql
fi
unset defis_admin_password defis_admin_hash
```

Renseignez l’adresse réelle avant d’exécuter la requête et ouvrez `/admin.html` sur le domaine correspondant à `SITE_URL`. Utilisez `-v role=redacteur` pour créer un compte qui peut rédiger et publier ses propres articles. Pour révoquer l’accès d’un compte interne, passez `actif` à `FALSE` dans `comptes_admin`. L’ancien code partagé est remplacé par ces comptes individuels.

La suspension et le blocage coupent l’accès immédiatement et mettent les campagnes en attente. Rétablir le compte réapplique son état d’adhésion précédent. La suppression retire définitivement l’accès et le profil public depuis l’interface, ferme les campagnes et conserve les données nécessaires à l’historique financier et aux contrôles de doublon. Des messages déjà transmis au fournisseur peuvent encore être distribués.

Pour afficher les abonnés de Patrick et accepter les suggestions sur sa page, attribuez le grade `candidat` à son compte validé et définissez `PATRICK_NUMERO` dans `.env` avec son numéro de membre. Les autres profils publics acceptent les suggestions des membres validés.
