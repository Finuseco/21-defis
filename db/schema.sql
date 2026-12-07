-- =====================================================================
--  CDD ASBL — Base de données PostgreSQL (version 14+)
--  Installation : importer ce fichier dans une base PostgreSQL via Adminer.
--  Également : psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f db/schema.sql
--  Une seule transaction. Réimportable sur le schéma de cette application.
--  Les données personnelles et les mots de passe réels sont absents.
-- =====================================================================

BEGIN;

-- Numéro de membre : commence à 10000 (5 chiffres) et grandit sans limite (6, 7 chiffres…)
CREATE SEQUENCE IF NOT EXISTS membre_numero_seq START 10000;

CREATE TABLE IF NOT EXISTS membres (
  id               BIGSERIAL PRIMARY KEY,
  numero           BIGINT      NOT NULL UNIQUE DEFAULT nextval('membre_numero_seq'),
  prenom           TEXT        NOT NULL,
  nom              TEXT        NOT NULL,
  postnom          TEXT        NOT NULL DEFAULT '',
  date_naissance   DATE        NOT NULL,
  email            TEXT        NOT NULL,
  telephone        TEXT        NOT NULL,            -- normalisé : chiffres uniquement, avec indicatif (ex. 243812345678)
  pays             TEXT        NOT NULL DEFAULT 'RD Congo',
  province         TEXT        NOT NULL DEFAULT '',
  region           TEXT        NOT NULL DEFAULT '', -- région / territoire / secteur de résidence
  ville            TEXT        NOT NULL DEFAULT '',
  -- Pièce d'identité : le numéro n'est jamais stocké en clair
  piece_type       TEXT        NOT NULL,            -- carte_electeur | passeport | permis | carte_identite
  piece_hash       TEXT        NOT NULL,            -- HMAC-SHA256 du numéro normalisé (sert à interdire les doublons)
  piece_chiffre    TEXT        NOT NULL,            -- numéro chiffré AES-256-GCM (lisible seulement par l'administration)
  piece_masque     TEXT        NOT NULL,            -- ex. « ••••4821 » pour l'affichage
  piece_fichier    TEXT        NOT NULL,            -- nom du fichier de la capture (dossier data/pieces/, hors web)
  type             TEXT        NOT NULL DEFAULT 'membre' CHECK (type IN ('membre','sympathisant','benevole')),
  message          TEXT        NOT NULL DEFAULT '',
  mot_de_passe     TEXT        NOT NULL,
  grade            TEXT        NOT NULL DEFAULT 'membre' CHECK (grade IN ('membre','depute','coordinateur','candidat')),
  statut           TEXT        NOT NULL DEFAULT 'en_attente' CHECK (statut IN ('en_attente','valide','refuse')),
  accepte_messages BOOLEAN     NOT NULL DEFAULT FALSE, -- consentement : recevoir SMS / e-mails du parti et des députés
  code_parrainage  TEXT        NOT NULL UNIQUE DEFAULT substr(md5(random()::text || clock_timestamp()::text), 1, 8),
  parrain_id       BIGINT      REFERENCES membres(id) ON DELETE SET NULL, -- député dont le lien d'invitation a été utilisé
  cree_le          TIMESTAMPTZ NOT NULL DEFAULT now(),
  valide_le        TIMESTAMPTZ
);
-- Aucun doublon, jamais : e-mail, téléphone, numéro de pièce d'identité
CREATE UNIQUE INDEX IF NOT EXISTS membres_email_uniq     ON membres (lower(email));
CREATE UNIQUE INDEX IF NOT EXISTS membres_telephone_uniq ON membres (telephone);
CREATE UNIQUE INDEX IF NOT EXISTS membres_piece_uniq     ON membres (piece_hash);
CREATE INDEX IF NOT EXISTS membres_province_idx          ON membres (province, statut);

-- Profil public des députés (et coordinateurs / candidat)
CREATE TABLE IF NOT EXISTS deputes (
  membre_id    BIGINT PRIMARY KEY REFERENCES membres(id) ON DELETE CASCADE,
  type_mandat  TEXT NOT NULL DEFAULT 'provincial' CHECK (type_mandat IN ('national','provincial')),
  province     TEXT NOT NULL DEFAULT '',
  secteur      TEXT NOT NULL DEFAULT '',
  profession   TEXT NOT NULL DEFAULT '',
  bio          TEXT NOT NULL DEFAULT '',
  slogan       TEXT NOT NULL DEFAULT '',
  photo_fichier TEXT,
  couleur      TEXT NOT NULL DEFAULT 'bleu' CHECK (couleur IN ('bleu','jaune','rouge','tricolore')),
  couverture   TEXT NOT NULL DEFAULT '',
  reseaux      JSONB NOT NULL DEFAULT '{}'::jsonb,  -- {facebook, instagram, x, tiktok, youtube, whatsapp, linkedin, telegram, site}
  cree_le      TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS candidatures (
  id             BIGSERIAL PRIMARY KEY,
  membre_id      BIGINT NOT NULL REFERENCES membres(id) ON DELETE CASCADE,
  type_mandat    TEXT NOT NULL CHECK (type_mandat IN ('national','provincial')),
  province       TEXT NOT NULL,
  secteur        TEXT NOT NULL DEFAULT '',
  profession     TEXT NOT NULL DEFAULT '',
  motivation     TEXT NOT NULL,
  statut         TEXT NOT NULL DEFAULT 'en_attente' CHECK (statut IN ('en_attente','retenue','refusee')),
  cree_le        TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS candidature_en_cours ON candidatures (membre_id) WHERE statut IN ('en_attente','retenue');

CREATE TABLE IF NOT EXISTS sessions (
  token    TEXT PRIMARY KEY,                       -- empreinte SHA-256 du jeton du cookie
  membre_id BIGINT NOT NULL REFERENCES membres(id) ON DELETE CASCADE,
  expire   TIMESTAMPTZ NOT NULL
);

-- Abonnements des membres aux profils de députés
CREATE TABLE IF NOT EXISTS abonnements (
  membre_id BIGINT NOT NULL REFERENCES membres(id) ON DELETE CASCADE,
  depute_id BIGINT NOT NULL REFERENCES membres(id) ON DELETE CASCADE,
  source    TEXT NOT NULL DEFAULT 'profil',        -- profil | lien
  cree_le   TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (membre_id, depute_id)
);
CREATE INDEX IF NOT EXISTS abonnements_depute_idx ON abonnements (depute_id, cree_le);

-- ----------------------------- Portefeuille -----------------------------
CREATE TABLE IF NOT EXISTS parametres (
  cle    TEXT PRIMARY KEY,
  valeur TEXT NOT NULL
);
INSERT INTO parametres (cle, valeur) VALUES
  ('prix_sms_usd',   '0.20'),   -- 10 $ = 50 SMS
  ('prix_email_usd', '0.10'),   -- 10 $ = 100 e-mails
  ('recharge_min_usd','5')
ON CONFLICT (cle) DO NOTHING;

CREATE TABLE IF NOT EXISTS portefeuilles (
  membre_id      BIGINT PRIMARY KEY REFERENCES membres(id) ON DELETE CASCADE,
  solde_usd      NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (solde_usd >= 0),
  credits_sms    INTEGER NOT NULL DEFAULT 0 CHECK (credits_sms >= 0),
  credits_email  INTEGER NOT NULL DEFAULT 0 CHECK (credits_email >= 0),
  maj_le         TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS mouvements (
  id            BIGSERIAL PRIMARY KEY,
  membre_id     BIGINT NOT NULL REFERENCES membres(id) ON DELETE CASCADE,
  type          TEXT NOT NULL,                     -- recharge | achat_sms | achat_email | campagne | remboursement | ajustement
  montant_usd   NUMERIC(12,2) NOT NULL DEFAULT 0,  -- + entrée / − sortie
  credits_sms   INTEGER NOT NULL DEFAULT 0,
  credits_email INTEGER NOT NULL DEFAULT 0,
  reference     TEXT NOT NULL DEFAULT '',
  description   TEXT NOT NULL DEFAULT '',
  cree_le       TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS mouvements_membre_idx ON mouvements (membre_id, cree_le DESC);

-- Paiements CashPay All (carte bancaire / mobile money) pour approvisionner le portefeuille
CREATE TABLE IF NOT EXISTS paiements (
  id                BIGSERIAL PRIMARY KEY,
  reference         TEXT NOT NULL UNIQUE,
  membre_id         BIGINT NOT NULL REFERENCES membres(id) ON DELETE CASCADE,
  montant_usd       NUMERIC(12,2) NOT NULL CHECK (montant_usd > 0),
  statut            TEXT NOT NULL DEFAULT 'en_attente' CHECK (statut IN ('en_attente','reussi','echoue')),
  cashpay_session   TEXT,
  cashpay_tx        TEXT,
  url_paiement      TEXT,
  cree_le           TIMESTAMPTZ NOT NULL DEFAULT now(),
  maj_le            TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ------------------------------ Campagnes ------------------------------
-- Contacts importés par un député (il atteste avoir leur consentement)
CREATE TABLE IF NOT EXISTS contacts (
  id          BIGSERIAL PRIMARY KEY,
  depute_id   BIGINT NOT NULL REFERENCES membres(id) ON DELETE CASCADE,
  nom         TEXT NOT NULL DEFAULT '',
  telephone   TEXT,
  email       TEXT,
  desabonne   BOOLEAN NOT NULL DEFAULT FALSE,
  cree_le     TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (telephone IS NOT NULL OR email IS NOT NULL)
);
CREATE UNIQUE INDEX IF NOT EXISTS contacts_tel_uniq   ON contacts (depute_id, telephone) WHERE telephone IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS contacts_email_uniq ON contacts (depute_id, lower(email)) WHERE email IS NOT NULL;

CREATE TABLE IF NOT EXISTS campagnes (
  id              BIGSERIAL PRIMARY KEY,
  depute_id       BIGINT NOT NULL REFERENCES membres(id) ON DELETE CASCADE,
  canal           TEXT NOT NULL CHECK (canal IN ('sms','email')),
  nom             TEXT NOT NULL,
  sujet           TEXT NOT NULL DEFAULT '',
  message         TEXT NOT NULL,
  signature       TEXT NOT NULL DEFAULT 'depute' CHECK (signature IN ('depute','cdd')),
  sources         TEXT[] NOT NULL DEFAULT '{}',    -- abonnes | province | tous | contacts
  statut          TEXT NOT NULL DEFAULT 'brouillon' CHECK (statut IN ('brouillon','en_cours','terminee','annulee')),
  total           INTEGER NOT NULL DEFAULT 0,
  envoyes         INTEGER NOT NULL DEFAULT 0,
  echecs          INTEGER NOT NULL DEFAULT 0,
  cree_le         TIMESTAMPTZ NOT NULL DEFAULT now(),
  lance_le        TIMESTAMPTZ,
  fini_le         TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS campagnes_depute_idx ON campagnes (depute_id, cree_le DESC);

CREATE TABLE IF NOT EXISTS campagne_envois (
  id           BIGSERIAL PRIMARY KEY,
  campagne_id  BIGINT NOT NULL REFERENCES campagnes(id) ON DELETE CASCADE,
  nom          TEXT NOT NULL DEFAULT '',
  telephone    TEXT,
  email        TEXT,
  statut       TEXT NOT NULL DEFAULT 'attente' CHECK (statut IN ('attente','envoi','envoye','echec','annule')),
  erreur       TEXT,
  envoye_le    TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS envois_file_idx ON campagne_envois (campagne_id, statut);

-- ------------------------------- Média --------------------------------
CREATE TABLE IF NOT EXISTS articles (
  id         BIGSERIAL PRIMARY KEY,
  titre      TEXT NOT NULL,
  categorie  TEXT NOT NULL CHECK (categorie IN ('actualite','politique','visite','evenement','annonce','communique','magazine')),
  resume     TEXT NOT NULL DEFAULT '',
  contenu    TEXT NOT NULL,
  image      TEXT NOT NULL DEFAULT '',
  publie     BOOLEAN NOT NULL DEFAULT FALSE,
  publie_le  TIMESTAMPTZ,
  cree_le    TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ====================== Fonctions (opérations atomiques) ======================

-- Promeut un membre (député, coordinateur, candidat) : crée son profil, son portefeuille.
CREATE OR REPLACE FUNCTION fn_promouvoir(p_membre BIGINT, p_grade TEXT, p_type TEXT, p_province TEXT, p_secteur TEXT, p_profession TEXT)
RETURNS VOID LANGUAGE plpgsql AS $$
BEGIN
  UPDATE membres SET grade = p_grade, province = CASE WHEN p_province <> '' THEN p_province ELSE province END WHERE id = p_membre;
  INSERT INTO deputes (membre_id, type_mandat, province, secteur, profession)
  VALUES (p_membre, p_type, COALESCE(NULLIF(p_province,''), (SELECT province FROM membres WHERE id = p_membre)), p_secteur, p_profession)
  ON CONFLICT (membre_id) DO UPDATE SET
    type_mandat = EXCLUDED.type_mandat,
    province    = CASE WHEN EXCLUDED.province <> '' THEN EXCLUDED.province ELSE deputes.province END,
    secteur     = CASE WHEN EXCLUDED.secteur  <> '' THEN EXCLUDED.secteur  ELSE deputes.secteur  END,
    profession  = CASE WHEN EXCLUDED.profession <> '' THEN EXCLUDED.profession ELSE deputes.profession END;
  INSERT INTO portefeuilles (membre_id) VALUES (p_membre) ON CONFLICT DO NOTHING;
END $$;

-- Confirme un paiement réussi (idempotent : un même paiement ne crédite jamais deux fois)
CREATE OR REPLACE FUNCTION fn_confirmer_paiement(p_reference TEXT, p_tx TEXT)
RETURNS JSON LANGUAGE plpgsql AS $$
DECLARE r paiements%ROWTYPE;
BEGIN
  UPDATE paiements SET statut = 'reussi', cashpay_tx = p_tx, maj_le = now()
   WHERE reference = p_reference AND statut = 'en_attente' RETURNING * INTO r;
  IF NOT FOUND THEN
    RETURN json_build_object('ok', false, 'raison', 'inconnu_ou_deja_traite');
  END IF;
  INSERT INTO portefeuilles (membre_id, solde_usd) VALUES (r.membre_id, r.montant_usd)
    ON CONFLICT (membre_id) DO UPDATE SET solde_usd = portefeuilles.solde_usd + r.montant_usd, maj_le = now();
  INSERT INTO mouvements (membre_id, type, montant_usd, reference, description)
    VALUES (r.membre_id, 'recharge', r.montant_usd, r.reference, 'Recharge CashPay All');
  RETURN json_build_object('ok', true, 'membre_id', r.membre_id, 'montant', r.montant_usd);
END $$;

-- Achète des crédits (SMS ou e-mail) avec le solde en dollars
CREATE OR REPLACE FUNCTION fn_acheter_credits(p_membre BIGINT, p_canal TEXT, p_quantite INTEGER)
RETURNS JSON LANGUAGE plpgsql AS $$
DECLARE prix NUMERIC; cout NUMERIC; w portefeuilles%ROWTYPE;
BEGIN
  IF p_quantite < 1 OR p_canal NOT IN ('sms','email') THEN RETURN json_build_object('ok', false, 'erreur', 'Quantité invalide'); END IF;
  SELECT valeur::numeric INTO prix FROM parametres WHERE cle = 'prix_' || p_canal || '_usd';
  cout := round(prix * p_quantite, 2);
  UPDATE portefeuilles SET solde_usd = solde_usd - cout,
         credits_sms   = credits_sms   + CASE WHEN p_canal = 'sms'   THEN p_quantite ELSE 0 END,
         credits_email = credits_email + CASE WHEN p_canal = 'email' THEN p_quantite ELSE 0 END, maj_le = now()
   WHERE membre_id = p_membre AND solde_usd >= cout RETURNING * INTO w;
  IF NOT FOUND THEN RETURN json_build_object('ok', false, 'erreur', 'Solde insuffisant : rechargez votre portefeuille.', 'cout', cout); END IF;
  INSERT INTO mouvements (membre_id, type, montant_usd, credits_sms, credits_email, description)
    VALUES (p_membre, 'achat_' || p_canal, -cout,
            CASE WHEN p_canal = 'sms' THEN p_quantite ELSE 0 END, CASE WHEN p_canal = 'email' THEN p_quantite ELSE 0 END,
            p_quantite || ' crédits ' || p_canal);
  RETURN json_build_object('ok', true, 'cout', cout, 'solde_usd', w.solde_usd, 'credits_sms', w.credits_sms, 'credits_email', w.credits_email);
END $$;

-- Met à niveau également les installations existantes.
ALTER TABLE campagnes DROP CONSTRAINT IF EXISTS campagnes_signature_check;
UPDATE campagnes SET signature='cdd' WHERE signature NOT IN ('depute','cdd');
ALTER TABLE campagnes ADD CONSTRAINT campagnes_signature_check CHECK (signature IN ('depute','cdd'));
ALTER TABLE campagnes ADD COLUMN IF NOT EXISTS ciblage_sms JSONB;
ALTER TABLE campagnes ADD COLUMN IF NOT EXISTS cle_lancement UUID;
CREATE UNIQUE INDEX IF NOT EXISTS campagnes_lancement_idx ON campagnes(depute_id,cle_lancement);
ALTER TABLE sessions ADD COLUMN IF NOT EXISTS mobile BOOLEAN NOT NULL DEFAULT FALSE;

-- Lance une campagne : réserve les crédits (1 par destinataire) puis passe en « en_cours »
CREATE OR REPLACE FUNCTION fn_lancer_campagne(p_campagne BIGINT)
RETURNS JSON LANGUAGE plpgsql AS $$
DECLARE c campagnes%ROWTYPE; n INTEGER; w portefeuilles%ROWTYPE;
BEGIN
  SELECT * INTO c FROM campagnes WHERE id = p_campagne AND statut = 'brouillon' FOR UPDATE;
  IF NOT FOUND THEN RETURN json_build_object('ok', false, 'erreur', 'Campagne introuvable'); END IF;
  SELECT count(*)::int INTO n FROM campagne_envois WHERE campagne_id = p_campagne;
  IF n = 0 THEN RETURN json_build_object('ok', false, 'erreur', 'Aucun destinataire'); END IF;
  UPDATE portefeuilles SET
         credits_sms   = credits_sms   - CASE WHEN c.canal = 'sms'   THEN n ELSE 0 END,
         credits_email = credits_email - CASE WHEN c.canal = 'email' THEN n ELSE 0 END, maj_le = now()
   WHERE membre_id = c.depute_id
     AND (CASE WHEN c.canal = 'sms' THEN credits_sms ELSE credits_email END) >= n RETURNING * INTO w;
  IF NOT FOUND THEN
    SELECT * INTO w FROM portefeuilles WHERE membre_id = c.depute_id;
    RETURN json_build_object('ok', false, 'erreur', 'Crédits insuffisants', 'besoin', n,
           'credits', CASE WHEN c.canal = 'sms' THEN COALESCE(w.credits_sms,0) ELSE COALESCE(w.credits_email,0) END);
  END IF;
  UPDATE campagnes SET statut = 'en_cours', total = n, lance_le = now() WHERE id = p_campagne;
  INSERT INTO mouvements (membre_id, type, credits_sms, credits_email, reference, description)
    VALUES (c.depute_id, 'campagne', CASE WHEN c.canal = 'sms' THEN -n ELSE 0 END, CASE WHEN c.canal = 'email' THEN -n ELSE 0 END,
            'campagne-' || p_campagne, 'Campagne « ' || c.nom || ' »');
  RETURN json_build_object('ok', true, 'total', n);
END $$;

-- Rembourse 1 crédit pour un envoi échoué
CREATE OR REPLACE FUNCTION fn_rembourser_envoi(p_envoi BIGINT, p_erreur TEXT)
RETURNS VOID LANGUAGE plpgsql AS $$
DECLARE c campagnes%ROWTYPE; e campagne_envois%ROWTYPE;
BEGIN
  UPDATE campagne_envois SET statut = 'echec', erreur = left(p_erreur, 300), envoye_le = now()
   WHERE id = p_envoi AND statut IN ('envoi','attente') RETURNING * INTO e;
  IF NOT FOUND THEN RETURN; END IF;
  SELECT * INTO c FROM campagnes WHERE id = e.campagne_id;
  UPDATE portefeuilles SET credits_sms = credits_sms + CASE WHEN c.canal = 'sms' THEN 1 ELSE 0 END,
                           credits_email = credits_email + CASE WHEN c.canal = 'email' THEN 1 ELSE 0 END WHERE membre_id = c.depute_id;
  UPDATE campagnes SET echecs = echecs + 1 WHERE id = c.id;
END $$;

-- Annule une campagne : les envois non partis sont remboursés
CREATE OR REPLACE FUNCTION fn_annuler_campagne(p_campagne BIGINT, p_depute BIGINT)
RETURNS JSON LANGUAGE plpgsql AS $$
DECLARE c campagnes%ROWTYPE; n INTEGER;
BEGIN
  SELECT * INTO c FROM campagnes WHERE id = p_campagne AND depute_id = p_depute AND statut = 'en_cours' FOR UPDATE;
  IF NOT FOUND THEN RETURN json_build_object('ok', false, 'erreur', 'Campagne introuvable ou déjà terminée'); END IF;
  UPDATE campagne_envois SET statut = 'annule' WHERE campagne_id = p_campagne AND statut = 'attente';
  GET DIAGNOSTICS n = ROW_COUNT;
  UPDATE portefeuilles SET credits_sms = credits_sms + CASE WHEN c.canal = 'sms' THEN n ELSE 0 END,
                           credits_email = credits_email + CASE WHEN c.canal = 'email' THEN n ELSE 0 END WHERE membre_id = p_depute;
  INSERT INTO mouvements (membre_id, type, credits_sms, credits_email, reference, description)
    VALUES (p_depute, 'remboursement', CASE WHEN c.canal = 'sms' THEN n ELSE 0 END, CASE WHEN c.canal = 'email' THEN n ELSE 0 END,
            'campagne-' || p_campagne, 'Annulation de « ' || c.nom || ' »');
  UPDATE campagnes SET statut = 'annulee', fini_le = now() WHERE id = p_campagne;
  RETURN json_build_object('ok', true, 'rembourses', n);
END $$;

-- Administration et rédaction. Le grade public reste distinct du rôle interne.
ALTER TABLE membres DROP CONSTRAINT IF EXISTS membres_statut_check;
ALTER TABLE membres ADD CONSTRAINT membres_statut_check
  CHECK (statut IN ('en_attente','valide','refuse','suspendu','bloque','supprime'));
ALTER TABLE membres ADD COLUMN IF NOT EXISTS statut_avant_restriction TEXT;

CREATE TABLE IF NOT EXISTS comptes_admin (
  id BIGSERIAL PRIMARY KEY,
  nom TEXT NOT NULL,
  email TEXT NOT NULL,
  mot_de_passe TEXT NOT NULL CHECK (mot_de_passe ~ '^[a-f0-9]{32}:[a-f0-9]{128}$'),
  role TEXT NOT NULL CHECK (role IN ('administrateur','redacteur')),
  actif BOOLEAN NOT NULL DEFAULT TRUE,
  cree_le TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS comptes_admin_email_idx ON comptes_admin (lower(email));

CREATE TABLE IF NOT EXISTS sessions_admin (
  token TEXT PRIMARY KEY,
  compte_id BIGINT NOT NULL REFERENCES comptes_admin(id) ON DELETE CASCADE,
  expire TIMESTAMPTZ NOT NULL
);
CREATE INDEX IF NOT EXISTS sessions_admin_expire_idx ON sessions_admin(expire);

CREATE TABLE IF NOT EXISTS journal_admin (
  id BIGSERIAL PRIMARY KEY,
  compte_id BIGINT REFERENCES comptes_admin(id) ON DELETE SET NULL,
  acteur TEXT NOT NULL,
  action TEXT NOT NULL,
  cible TEXT NOT NULL DEFAULT '',
  cree_le TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE articles ADD COLUMN IF NOT EXISTS auteur TEXT NOT NULL DEFAULT '';
ALTER TABLE articles ADD COLUMN IF NOT EXISTS auteur_id BIGINT REFERENCES comptes_admin(id) ON DELETE SET NULL;

CREATE TABLE IF NOT EXISTS suggestions_profils (
  id BIGSERIAL PRIMARY KEY,
  membre_id BIGINT NOT NULL REFERENCES membres(id) ON DELETE CASCADE,
  profil_id BIGINT NOT NULL REFERENCES membres(id) ON DELETE CASCADE,
  texte TEXT NOT NULL CHECK (char_length(texte) BETWEEN 1 AND 1000),
  traitee BOOLEAN NOT NULL DEFAULT FALSE,
  cree_le TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS suggestions_profils_etat_idx ON suggestions_profils(traitee, id DESC);

-- Adhésion, engagement et certification après examen du dossier.
ALTER TABLE membres DROP CONSTRAINT IF EXISTS membres_grade_check;
ALTER TABLE membres ADD CONSTRAINT membres_grade_check
  CHECK (grade IN ('membre','depute','gouverneur','coordinateur','candidat'));

CREATE TABLE IF NOT EXISTS motifs_adhesion (
  code TEXT PRIMARY KEY,
  libelle TEXT NOT NULL,
  ordre SMALLINT NOT NULL UNIQUE
);
INSERT INTO motifs_adhesion (code,libelle,ordre) VALUES
  ('servir','Servir mon pays',1), ('contribuer','Contribuer aux actions du mouvement',2),
  ('depute','Préparer une candidature de député',3), ('membre','Participer en tant que membre',4),
  ('sensibiliser','Sensibiliser ma communauté',5), ('reseau','Créer un réseau',6)
ON CONFLICT (code) DO NOTHING;

CREATE TABLE IF NOT EXISTS engagements_adhesion (
  membre_id BIGINT PRIMARY KEY REFERENCES membres(id) ON DELETE CASCADE,
  profil_president_id BIGINT NOT NULL REFERENCES membres(id),
  version TEXT NOT NULL,
  texte TEXT NOT NULL,
  accepte_le TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (membre_id <> profil_president_id)
);
CREATE INDEX IF NOT EXISTS engagements_adhesion_president_idx ON engagements_adhesion(profil_president_id);

CREATE TABLE IF NOT EXISTS reponses_adhesion (
  membre_id BIGINT NOT NULL REFERENCES engagements_adhesion(membre_id) ON DELETE CASCADE,
  motif_code TEXT NOT NULL REFERENCES motifs_adhesion(code),
  PRIMARY KEY (membre_id, motif_code)
);
CREATE INDEX IF NOT EXISTS reponses_adhesion_motif_idx ON reponses_adhesion(motif_code);

ALTER TABLE candidatures ADD COLUMN IF NOT EXISTS fonction TEXT NOT NULL DEFAULT 'depute'
  CHECK (fonction IN ('depute','gouverneur'));
ALTER TABLE candidatures ADD COLUMN IF NOT EXISTS engagement_texte TEXT;
ALTER TABLE candidatures ADD COLUMN IF NOT EXISTS engagement_le TIMESTAMPTZ;
ALTER TABLE candidatures ADD COLUMN IF NOT EXISTS examine_par BIGINT REFERENCES comptes_admin(id) ON DELETE SET NULL;
ALTER TABLE candidatures ADD COLUMN IF NOT EXISTS examine_le TIMESTAMPTZ;
ALTER TABLE candidatures ADD COLUMN IF NOT EXISTS verifie BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE candidatures ADD COLUMN IF NOT EXISTS revoque_le TIMESTAMPTZ;
ALTER TABLE candidatures DROP CONSTRAINT IF EXISTS candidatures_verification_check;
ALTER TABLE candidatures ADD CONSTRAINT candidatures_verification_check CHECK (NOT verifie OR
  (statut='retenue' AND examine_le IS NOT NULL AND engagement_le IS NOT NULL AND engagement_texte IS NOT NULL));
DROP INDEX IF EXISTS candidature_en_cours;
CREATE UNIQUE INDEX IF NOT EXISTS candidature_attente_unique ON candidatures(membre_id) WHERE statut='en_attente';
CREATE INDEX IF NOT EXISTS candidatures_certification_idx ON candidatures(membre_id,fonction) WHERE statut='retenue' AND verifie;
CREATE INDEX IF NOT EXISTS candidatures_examine_par_idx ON candidatures(examine_par);

ALTER TABLE campagne_envois ADD COLUMN IF NOT EXISTS sms_requete JSONB;
ALTER TABLE campagne_envois ADD COLUMN IF NOT EXISTS sms_operation TEXT;
ALTER TABLE campagne_envois ADD COLUMN IF NOT EXISTS nouvel_essai TIMESTAMPTZ NOT NULL DEFAULT now();

CREATE TABLE IF NOT EXISTS notifications_adhesion (
  id BIGSERIAL PRIMARY KEY,
  membre_id BIGINT NOT NULL REFERENCES membres(id) ON DELETE CASCADE,
  canal TEXT NOT NULL CHECK (canal IN ('sms','email')),
  statut TEXT NOT NULL DEFAULT 'attente' CHECK (statut IN ('attente','envoi','acceptee','echec')),
  requete JSONB,
  operation TEXT,
  erreur TEXT,
  nouvel_essai TIMESTAMPTZ NOT NULL DEFAULT now(),
  cree_le TIMESTAMPTZ NOT NULL DEFAULT now(),
  traite_le TIMESTAMPTZ,
  UNIQUE (membre_id, canal)
);
CREATE INDEX IF NOT EXISTS notifications_adhesion_file_idx ON notifications_adhesion(canal,nouvel_essai,id)
  WHERE statut IN ('attente','envoi');

CREATE TABLE IF NOT EXISTS nominations_relais (
  id BIGSERIAL PRIMARY KEY,
  membre_id BIGINT NOT NULL REFERENCES membres(id),
  fonction TEXT NOT NULL CHECK (fonction IN ('president_national','vice_national','president_provincial','vice_provincial','ambassadeur')),
  province TEXT NOT NULL DEFAULT '',
  territoire TEXT NOT NULL DEFAULT '',
  commune TEXT NOT NULL DEFAULT '',
  titre TEXT NOT NULL,
  code TEXT UNIQUE,
  nomme_par_admin BIGINT REFERENCES comptes_admin(id),
  nomme_par_membre BIGINT REFERENCES membres(id),
  nomme_le TIMESTAMPTZ NOT NULL DEFAULT now(),
  fin_le TIMESTAMPTZ,
  CHECK (num_nonnulls(nomme_par_admin,nomme_par_membre)=1),
  CHECK ((fonction IN ('president_national','vice_national')) = (province='')),
  CHECK ((fonction='ambassadeur') = (code IS NOT NULL)),
  CHECK (fonction<>'ambassadeur' OR territoire<>'')
);
CREATE UNIQUE INDEX IF NOT EXISTS relais_membre_actif_unique ON nominations_relais(membre_id) WHERE fin_le IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS relais_siege_actif_unique ON nominations_relais(fonction,province)
  WHERE fin_le IS NULL AND fonction<>'ambassadeur';
CREATE INDEX IF NOT EXISTS relais_province_idx ON nominations_relais(province,fonction) WHERE fin_le IS NULL;

CREATE TABLE IF NOT EXISTS affiliations_relais (
  membre_id BIGINT PRIMARY KEY REFERENCES membres(id),
  nomination_id BIGINT NOT NULL REFERENCES nominations_relais(id),
  parrain_id BIGINT REFERENCES membres(id),
  cree_le TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (membre_id IS DISTINCT FROM parrain_id)
);
CREATE INDEX IF NOT EXISTS affiliations_relais_branche_idx ON affiliations_relais(nomination_id,membre_id);
CREATE INDEX IF NOT EXISTS affiliations_relais_parrain_idx ON affiliations_relais(parrain_id) WHERE parrain_id IS NOT NULL;

ALTER TABLE notifications_adhesion ADD COLUMN IF NOT EXISTS nomination_id BIGINT REFERENCES nominations_relais(id);
ALTER TABLE notifications_adhesion DROP CONSTRAINT IF EXISTS notifications_adhesion_membre_id_canal_key;
CREATE UNIQUE INDEX IF NOT EXISTS notification_adhesion_unique ON notifications_adhesion(membre_id,canal) WHERE nomination_id IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS notification_nomination_unique ON notifications_adhesion(nomination_id,canal) WHERE nomination_id IS NOT NULL;

ALTER TABLE membres ADD COLUMN IF NOT EXISTS portrait_fichier TEXT;
ALTER TABLE nominations_relais ADD COLUMN IF NOT EXISTS delegation_depute BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE nominations_relais ADD COLUMN IF NOT EXISTS delegation_par BIGINT REFERENCES comptes_admin(id);
ALTER TABLE nominations_relais ADD COLUMN IF NOT EXISTS delegation_le TIMESTAMPTZ;
ALTER TABLE candidatures ADD COLUMN IF NOT EXISTS examine_par_relais BIGINT REFERENCES nominations_relais(id);
CREATE INDEX IF NOT EXISTS candidatures_examine_relais_idx ON candidatures(examine_par_relais);

ALTER TABLE membres ADD COLUMN IF NOT EXISTS nationalite TEXT;

CREATE TABLE IF NOT EXISTS newsletter_abonnements (
  id BIGSERIAL PRIMARY KEY,
  email TEXT NOT NULL UNIQUE CHECK (email=lower(email)),
  etat TEXT NOT NULL DEFAULT 'attente' CHECK (etat IN ('attente','confirme','desabonne')),
  confirmation_hash TEXT UNIQUE,
  expire_le TIMESTAMPTZ,
  confirme_le TIMESTAMPTZ,
  cree_le TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS newsletter_abonnements_confirmes_idx ON newsletter_abonnements(id) WHERE etat='confirme';

CREATE TABLE IF NOT EXISTS newsletter_envois (
  article_id BIGINT NOT NULL REFERENCES articles(id) ON DELETE CASCADE,
  abonne_id BIGINT NOT NULL REFERENCES newsletter_abonnements(id) ON DELETE CASCADE,
  statut TEXT NOT NULL DEFAULT 'attente' CHECK (statut IN ('attente','envoi','accepte','echec','annule')),
  tentatives SMALLINT NOT NULL DEFAULT 0,
  prochain_essai TIMESTAMPTZ NOT NULL DEFAULT now(),
  traite_le TIMESTAMPTZ,
  PRIMARY KEY (article_id,abonne_id)
);
CREATE INDEX IF NOT EXISTS newsletter_envois_file_idx ON newsletter_envois(prochain_essai,article_id,abonne_id)
  WHERE statut IN ('attente','envoi');

-- Préserve les dossiers existants tout en exigeant une empreinte pour les nouveaux comptes.
ALTER TABLE membres DROP CONSTRAINT IF EXISTS membres_empreinte_scrypt_check;
ALTER TABLE membres ADD CONSTRAINT membres_empreinte_scrypt_check
  CHECK (mot_de_passe ~ '^[a-f0-9]{32}:[a-f0-9]{128}$') NOT VALID;

-- Compteurs persistants, sans adresse IP ni identifiant en clair.
CREATE TABLE IF NOT EXISTS limites_connexion (
  cle TEXT NOT NULL CHECK (cle ~ '^[a-f0-9]{64}$'),
  fenetre TIMESTAMPTZ NOT NULL,
  tentatives INTEGER NOT NULL DEFAULT 1 CHECK (tentatives>0),
  PRIMARY KEY (cle,fenetre)
);
CREATE INDEX IF NOT EXISTS limites_connexion_fenetre_idx ON limites_connexion(fenetre);
CREATE INDEX IF NOT EXISTS sessions_expire_idx ON sessions(expire);
CREATE INDEX IF NOT EXISTS sessions_membre_idx ON sessions(membre_id);
CREATE INDEX IF NOT EXISTS sessions_admin_compte_idx ON sessions_admin(compte_id);
CREATE INDEX IF NOT EXISTS membres_parrain_idx ON membres(parrain_id) WHERE parrain_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS candidatures_membre_idx ON candidatures(membre_id);
CREATE INDEX IF NOT EXISTS journal_admin_compte_idx ON journal_admin(compte_id);
CREATE INDEX IF NOT EXISTS articles_auteur_idx ON articles(auteur_id);
CREATE INDEX IF NOT EXISTS suggestions_profils_auteur_idx ON suggestions_profils(membre_id);
CREATE INDEX IF NOT EXISTS suggestions_profils_profil_idx ON suggestions_profils(profil_id);
CREATE INDEX IF NOT EXISTS nominations_relais_membre_idx ON nominations_relais(membre_id);
CREATE INDEX IF NOT EXISTS nominations_relais_admin_idx ON nominations_relais(nomme_par_admin);
CREATE INDEX IF NOT EXISTS nominations_relais_auteur_idx ON nominations_relais(nomme_par_membre);
CREATE INDEX IF NOT EXISTS nominations_relais_delegation_idx ON nominations_relais(delegation_par);
CREATE INDEX IF NOT EXISTS newsletter_envois_abonne_idx ON newsletter_envois(abonne_id,article_id);

-- L'identité d'un fournisseur est liée au membre. La session reste révocable.
CREATE TABLE IF NOT EXISTS identites_sociales (
  fournisseur TEXT NOT NULL CHECK (fournisseur IN ('google','facebook')),
  sujet TEXT NOT NULL CHECK (length(sujet) BETWEEN 1 AND 255),
  membre_id BIGINT NOT NULL REFERENCES membres(id) ON DELETE CASCADE,
  lie_le TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (fournisseur,sujet),
  UNIQUE (membre_id,fournisseur)
);
CREATE TABLE IF NOT EXISTS oauth_temporaires (
  empreinte TEXT PRIMARY KEY CHECK (empreinte ~ '^[a-f0-9]{64}$'),
  fournisseur TEXT NOT NULL CHECK (fournisseur IN ('google','facebook')),
  usage TEXT NOT NULL CHECK (usage IN ('autorisation','adhesion')),
  donnees JSONB NOT NULL,
  expire TIMESTAMPTZ NOT NULL
);
CREATE INDEX IF NOT EXISTS oauth_temporaires_expire_idx ON oauth_temporaires(expire);

COMMIT;

-- PREMIER ADMINISTRATEUR VIA ADMINER (à exécuter séparément).
-- Générez l'empreinte scrypt avec api/empreinte-admin.js, puis remplacez les
-- trois valeurs dans la requête suivante. N'insérez jamais le mot de passe.
-- INSERT INTO comptes_admin(nom,email,mot_de_passe,role)
-- VALUES ('NOM_ADMIN',lower('EMAIL_ADMIN'),'EMPREINTE_SCRYPT','administrateur');


-- ====================== Application mobile (React Native) ======================
-- Catégories de communication : annonces, communiqués, magazines (lien vers un PDF).
ALTER TABLE articles DROP CONSTRAINT IF EXISTS articles_categorie_check;
ALTER TABLE articles ADD CONSTRAINT articles_categorie_check
  CHECK (categorie IN ('actualite','politique','visite','evenement','annonce','communique','magazine'));
ALTER TABLE articles ADD COLUMN IF NOT EXISTS document TEXT NOT NULL DEFAULT '';

-- Appareils (jeton Expo Push) : un membre peut avoir plusieurs appareils, un jeton n'appartient qu'à un membre.
CREATE TABLE IF NOT EXISTS appareils_push (
  id         BIGSERIAL PRIMARY KEY,
  membre_id  BIGINT NOT NULL REFERENCES membres(id) ON DELETE CASCADE,
  jeton      TEXT   NOT NULL UNIQUE,
  plateforme TEXT   NOT NULL CHECK (plateforme IN ('ios','android')),
  cree_le    TIMESTAMPTZ NOT NULL DEFAULT now(),
  vu_le      TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS appareils_push_membre_idx ON appareils_push (membre_id);

-- Boîte de notifications : sert à la fois d'historique dans l'application et de file d'envoi des push.
CREATE TABLE IF NOT EXISTS notifications (
  id         BIGSERIAL PRIMARY KEY,
  membre_id  BIGINT NOT NULL REFERENCES membres(id) ON DELETE CASCADE,
  type       TEXT   NOT NULL CHECK (type IN ('article','abonne','message')),
  titre      TEXT   NOT NULL,
  corps      TEXT   NOT NULL DEFAULT '',
  image      TEXT   NOT NULL DEFAULT '',
  donnees    JSONB  NOT NULL DEFAULT '{}'::jsonb,   -- ex. {"type":"article","id":12} : ouverture directe dans l'application
  lue        BOOLEAN NOT NULL DEFAULT FALSE,
  push_etat  TEXT   NOT NULL DEFAULT 'attente' CHECK (push_etat IN ('attente','envoye','abandonne')),
  cree_le    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS notifications_membre_idx ON notifications (membre_id, id DESC);
CREATE INDEX IF NOT EXISTS notifications_push_idx   ON notifications (id) WHERE push_etat = 'attente';
-- Une notification d'article par membre : republier ou rejouer ne la duplique jamais.
CREATE UNIQUE INDEX IF NOT EXISTS notifications_article_uniq ON notifications (membre_id, ((donnees->>'id'))) WHERE type = 'article';

-- Discussions entre deux membres (a < b, une seule discussion par paire).
CREATE TABLE IF NOT EXISTS conversations (
  id          BIGSERIAL PRIMARY KEY,
  membre_a    BIGINT NOT NULL REFERENCES membres(id) ON DELETE CASCADE,
  membre_b    BIGINT NOT NULL REFERENCES membres(id) ON DELETE CASCADE,
  initiateur  BIGINT NOT NULL REFERENCES membres(id) ON DELETE CASCADE,
  cree_le     TIMESTAMPTZ NOT NULL DEFAULT now(),
  dernier_le  TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (membre_a < membre_b),
  UNIQUE (membre_a, membre_b)
);
CREATE INDEX IF NOT EXISTS conversations_b_idx ON conversations (membre_b, dernier_le DESC);
CREATE INDEX IF NOT EXISTS conversations_a_idx ON conversations (membre_a, dernier_le DESC);

CREATE TABLE IF NOT EXISTS messages (
  id              BIGSERIAL PRIMARY KEY,
  conversation_id BIGINT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  expediteur_id   BIGINT NOT NULL REFERENCES membres(id) ON DELETE CASCADE,
  texte           TEXT   NOT NULL DEFAULT '' CHECK (char_length(texte) <= 2000),
  image_fichier   TEXT,                       -- fichier dans data/chat/ ; supprimé après la durée de conservation
  cle             TEXT,                       -- UUID client : un renvoi après coupure réseau ne duplique pas le message
  cree_le         TIMESTAMPTZ NOT NULL DEFAULT now(),
  lu_le           TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS messages_conv_idx ON messages (conversation_id, id DESC);
CREATE UNIQUE INDEX IF NOT EXISTS messages_cle_uniq ON messages (expediteur_id, cle) WHERE cle IS NOT NULL;

-- ====================== Notifications push du site web ======================
CREATE TABLE IF NOT EXISTS abonnements_web (
  id        BIGSERIAL PRIMARY KEY,
  endpoint  TEXT NOT NULL UNIQUE CHECK (char_length(endpoint) <= 1000),
  p256dh    TEXT NOT NULL,
  auth      TEXT NOT NULL,
  membre_id BIGINT REFERENCES membres(id) ON DELETE SET NULL,
  cree_le   TIMESTAMPTZ NOT NULL DEFAULT now(),
  vu_le     TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS diffusions_web (
  article_id BIGINT PRIMARY KEY REFERENCES articles(id) ON DELETE CASCADE,
  etat       TEXT NOT NULL DEFAULT 'attente' CHECK (etat IN ('attente','encours','envoye','abandonne')),
  envoyes    INT  NOT NULL DEFAULT 0,
  cree_le    TIMESTAMPTZ NOT NULL DEFAULT now(),
  debut_le   TIMESTAMPTZ
);
