export const C = {
  bleu: '#0a2470', bleu2: '#1440a8', bleu3: '#0d36a0', ciel: '#007fff',
  jaune: '#f7d000', rouge: '#ce1021',
  fond: '#f2f5fb', carte: '#ffffff', texte: '#0f1b3d', doux: '#5b6788', ligne: '#dde3f1', ok: '#12805c'
};
export const R = { s: 10, m: 16, l: 24 };
export const ombre = { shadowColor: '#0a2470', shadowOpacity: 0.12, shadowRadius: 14, shadowOffset: { width: 0, height: 6 }, elevation: 4 };
export const ROLES = {
  depute: 'Député', ambassadeur: 'Ambassadeur', president_national: 'Président national', vice_national: 'Vice-président national',
  president_provincial: 'Président provincial', vice_provincial: 'Vice-président provincial', membre: 'Membre'
};
export const CATEGORIES = [
  ['', 'Tout'], ['actualite', 'Actualités'], ['annonce', 'Annonces'], ['communique', 'Communiqués'],
  ['magazine', 'Magazines'], ['politique', 'Politique'], ['evenement', 'Événements'], ['visite', 'Visites']
];
export const dateFr = iso => new Date(iso).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' });
export const heure = iso => new Date(iso).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
