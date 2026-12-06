/* Ressources à télécharger pour les ambassadeurs et responsables du réseau.
   Les fichiers sont dans private/ressources/ (jamais servis par nginx) et ne sortent que par l'API. */
const fs = require('node:fs');
const path = require('node:path');

const DOSSIER = path.join(__dirname, '..', 'private', 'ressources');

const CATEGORIES = [
  { id: 'manuel', titre: 'Manuel et adhésion', description: 'Pour présenter la vision du CDD ASBL et faire adhérer de nouveaux membres.' },
  { id: 'membres', titre: 'Gestion des membres', description: 'Pour suivre les membres, les cotisations et les réunions de votre province.' },
  { id: 'officiel', titre: 'Documents officiels', description: 'Pour écrire et délivrer des documents au nom de CDD ASBL.' },
  { id: 'visuels', titre: 'Visuels de communication', description: 'Pour partager sur WhatsApp, Facebook ou imprimer en affiche.' }
];

/* nom = nom proposé au téléchargement (ASCII), fichier = nom dans private/ressources/ */
const RESSOURCES = [
  { id: 'manuel', categorie: 'manuel', titre: 'Manuel CDD ASBL', fichier: 'manuel-cdd-asbl.pdf', nom: 'Manuel CDD ASBL.pdf', format: 'A5', pages: 12, icone: 'book',
    description: 'Carnet de 12 pages qui explique la vision de CDD ASBL : qui nous sommes, notre mission, le message à la nation, la jeunesse, les 21 engagements, les présidents de la RDC et comment adhérer. À remettre aux nouveaux membres et aux personnes à convaincre.',
    impression: 'Imprimer en livret A5 (recto verso) ou page par page, en couleur.' },
  { id: 'fiche-adhesion', categorie: 'manuel', titre: 'Fiche d’adhésion', fichier: 'fiche-adhesion-cdd-asbl.pdf', nom: 'Fiche adhesion CDD ASBL.pdf', format: 'A4', pages: 1, icone: 'file-signature',
    description: 'Formulaire papier à faire remplir par chaque personne qui rejoint CDD ASBL : identité, coordonnées, catégorie de membre, déclaration d’engagement et signature. Prévoir une photo d’identité et une copie de la pièce d’identité.',
    impression: 'Imprimer en A4, une fiche par personne.' },
  { id: 'carte-membre', categorie: 'membres', titre: 'Carte de membre', fichier: 'carte-membre-cdd-asbl.pdf', nom: 'Carte de membre CDD ASBL.pdf', format: 'A4 · 8 cartes par feuille', pages: 2, icone: 'id-card',
    description: 'Cartes de membre au format carte bancaire (85,6 × 54 mm), 8 par feuille. La page 1 est le recto (photo et identité), la page 2 le verso (engagement, dates et signatures).',
    impression: 'Imprimer sur carton, page 1 puis page 2 au dos, et découper le long des pointillés.' },
  { id: 'recus-cotisation', categorie: 'membres', titre: 'Reçus de cotisation', fichier: 'recus-cotisation-cdd-asbl.pdf', nom: 'Recus de cotisation CDD ASBL.pdf', format: 'A4 · 3 reçus par page', pages: 1, icone: 'receipt',
    description: 'Reçus numérotés à remettre à chaque membre qui paie une adhésion, une cotisation mensuelle ou un don. Chaque reçu a une souche à garder, des cases pour la signature du membre et du trésorier, et un espace pour le cachet.',
    impression: 'Imprimer en plusieurs exemplaires et numéroter les reçus.' },
  { id: 'registre-membres', categorie: 'membres', titre: 'Registre des membres', fichier: 'registre-membres-cdd-asbl.pdf', nom: 'Registre des membres CDD ASBL.pdf', format: 'A4 paysage', pages: 2, icone: 'table-list',
    description: 'Tableau pour noter chaque membre de la province : numéro, nom, sexe, date d’adhésion, catégorie, commune, téléphone, cotisation et signature. 16 lignes par feuillet.',
    impression: 'Imprimer autant de feuillets que nécessaire et les numéroter.' },
  { id: 'liste-presence', categorie: 'membres', titre: 'Liste de présence', fichier: 'liste-presence-cdd-asbl.pdf', nom: 'Liste de presence CDD ASBL.pdf', format: 'A4', pages: 1, icone: 'clipboard-list',
    description: 'Feuille de présence pour les réunions, assemblées, formations et campagnes de sensibilisation : activité, date, lieu, 22 lignes de signatures et espace pour le secrétaire et le président de séance.',
    impression: 'Imprimer en A4, une feuille pour 22 participants.' },
  { id: 'attestation-membre', categorie: 'officiel', titre: 'Attestation de membre', fichier: 'attestation-membre-cdd-asbl.pdf', nom: 'Attestation de membre CDD ASBL.pdf', format: 'A4', pages: 1, icone: 'certificate',
    description: 'Attestation à remplir pour confirmer qu’une personne est membre de CDD ASBL. Elle porte un numéro, les informations du membre, la date, et les signatures du secrétaire général et du président national avec le cachet.',
    impression: 'Imprimer en A4, de préférence sur papier épais.' },
  { id: 'papier-en-tete', categorie: 'officiel', titre: 'Papier à en-tête', fichier: 'papier-en-tete-cdd-asbl.pdf', nom: 'Papier en-tete CDD ASBL.pdf', format: 'A4', pages: 1, icone: 'envelope-open-text',
    description: 'Feuille officielle avec le logo, le nom de l’association et les coordonnées, pour les lettres, invitations, convocations et correspondances de la province.',
    impression: 'Imprimer en A4 ou écrire dessus avant impression.' },
  { id: 'banniere-president', categorie: 'visuels', titre: 'Bannière du président national', fichier: 'banniere-president-national.jpg', nom: 'Banniere president national CDD ASBL.jpg', format: 'Image 2160 × 2160 px', icone: 'image',
    description: 'Visuel carré avec David Rofino Tshimanga, président national, et le logo de CDD ASBL. Adapté à WhatsApp, Facebook et Instagram.',
    impression: 'Partage en ligne, ou affiche en A4 couleur.' },
  { id: 'banniere-logo', categorie: 'visuels', titre: 'Bannière avec le logo', fichier: 'banniere-logo-cdd-asbl.jpg', nom: 'Banniere logo CDD ASBL.jpg', format: 'Image 2160 × 2160 px', icone: 'image',
    description: 'Visuel carré centré sur le logo de CDD ASBL et sa définition : une association de citoyens engagés pour une RDC unie, responsable et prospère.',
    impression: 'Partage en ligne, ou affiche en A4 couleur.' },
  { id: 'banniere-presentation', categorie: 'visuels', titre: 'Bannière de présentation', fichier: 'banniere-presentation-cdd-asbl.jpg', nom: 'Banniere presentation CDD ASBL.jpg', format: 'Image 2160 × 2700 px (4:5)', icone: 'image',
    description: 'Visuel portrait qui présente CDD ASBL : qui nous sommes, nos 5 missions, nos moyens d’action et le président national. Format idéal pour Facebook et Instagram.',
    impression: 'Partage en ligne, ou affiche en A4 couleur.' }
];

const TYPES = { pdf: 'application/pdf', jpg: 'image/jpeg', png: 'image/png' };
const extension = fichier => path.extname(fichier).slice(1).toLowerCase();

function taille(octets) {
  if (octets >= 1048576) return (octets / 1048576).toFixed(1).replace('.', ',') + ' Mo';
  return Math.max(1, Math.round(octets / 1024)) + ' Ko';
}

module.exports = function createRessources({ access, send, fail, dossier = DOSSIER, ressources = RESSOURCES }) {
  const disponibles = () => ressources.filter(r => fs.existsSync(path.join(dossier, r.fichier)));
  for (const r of ressources) if (!fs.existsSync(path.join(dossier, r.fichier))) console.error('Ressource absente : private/ressources/' + r.fichier);

  /* Un ambassadeur, un responsable nommé du réseau ou un administrateur. */
  async function autorise(req, res) {
    const actor = await access(req);
    if (!actor) { fail(res, 403, 'Accès réservé aux ambassadeurs, aux responsables du réseau et à l’administration.'); return null; }
    return actor;
  }

  const base = req => req.admin ? '/api/admin/ressources' : '/api/ressources';

  async function liste(req, res) {
    const actor = await autorise(req, res);
    if (!actor) return;
    const prefixe = base(req);
    const items = disponibles().map(r => ({
      id: r.id, categorie: r.categorie, titre: r.titre, description: r.description, impression: r.impression,
      format: r.format, pages: r.pages || null, type: extension(r.fichier), icone: r.icone,
      taille: taille(fs.statSync(path.join(dossier, r.fichier)).size),
      telechargement: `${prefixe}/fichier?id=${encodeURIComponent(r.id)}`,
      apercu: `${prefixe}/fichier?id=${encodeURIComponent(r.id)}&mode=ouvrir`
    }));
    send(res, 200, {
      role: actor.admin ? 'administration' : actor.fonction,
      categories: CATEGORIES.map(c => ({ ...c, ressources: items.filter(r => r.categorie === c.id) })).filter(c => c.ressources.length)
    });
  }

  async function fichier(req, res, d, url) {
    const actor = await autorise(req, res);
    if (!actor) return;
    const r = disponibles().find(x => x.id === url.searchParams.get('id'));
    if (!r) return fail(res, 404, 'Fichier introuvable.');
    const chemin = path.join(dossier, r.fichier);
    const ouvrir = url.searchParams.get('mode') === 'ouvrir';
    let stat;
    try { stat = fs.statSync(chemin); } catch { return fail(res, 404, 'Fichier introuvable.'); }
    const flux = fs.createReadStream(chemin);
    flux.once('error', () => { if (!res.headersSent) fail(res, 404, 'Fichier introuvable.'); else res.destroy(); });
    flux.once('open', () => {
      res.writeHead(200, {
        'Content-Type': TYPES[extension(r.fichier)] || 'application/octet-stream',
        'Content-Length': stat.size,
        'Content-Disposition': `${ouvrir ? 'inline' : 'attachment'}; filename="${r.nom}"; filename*=UTF-8''${encodeURIComponent(r.nom)}`,
        'Cache-Control': 'private, no-store',
        'X-Content-Type-Options': 'nosniff'
      });
      flux.pipe(res);
    });
  }

  return { routes: {
    'GET /api/ressources': liste, 'GET /api/ressources/fichier': fichier,
    'GET /api/admin/ressources': liste, 'GET /api/admin/ressources/fichier': fichier
  } };
};
module.exports.RESSOURCES = RESSOURCES;
module.exports.CATEGORIES = CATEGORIES;
