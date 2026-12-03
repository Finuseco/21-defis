\set ON_ERROR_STOP on
-- Variables psql : email, nom, role (administrateur ou redacteur).
-- L'empreinte scrypt est lue depuis ADMIN_PASSWORD_HASH.
\getenv empreinte ADMIN_PASSWORD_HASH
INSERT INTO comptes_admin(nom,email,mot_de_passe,role)
VALUES (:'nom', lower(trim(:'email')), :'empreinte', :'role');
