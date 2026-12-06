import React, { useRef, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { C, R } from '../theme';
import { api } from '../api';
import { PROVINCES } from '../provinces';
import { useAuth } from '../auth';
import { Bouton, Carte, Champ, Erreur, Selecteur } from '../components/ui';

const ROLES = [['tous', 'Tous les membres'], ['membre', 'Membres seulement'], ['depute', 'Députés'], ['ambassadeur', 'Ambassadeurs']];
const uuid = () => 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => { const r = Math.random() * 16 | 0; return (c === 'x' ? r : (r & 0x3 | 0x8)).toString(16); });

export default function NouvelleCampagne({ navigation }) {
  const { profil } = useAuth();
  const [f, setF] = useState({ nom: '', message: '', province: profil?.membre?.province || '', secteur: '', role: 'tous' });
  const [devis, setDevis] = useState(null), [erreur, setErreur] = useState(''), [charge, setCharge] = useState(false);
  const cle = useRef(uuid());           // une clé par campagne : un renvoi après coupure réseau ne lance jamais deux fois
  const maj = (k, v) => { setF(x => ({ ...x, [k]: v })); setDevis(null); cle.current = uuid(); };
  const restant = 320 - f.message.length;

  async function estimer() {
    setErreur(''); setCharge(true);
    try { setDevis(await api('/campagnes/sms/devis', { method: 'POST', corps: f })); } catch (e) { setErreur(e.message); }
    setCharge(false);
  }
  async function lancer() {
    setErreur(''); setCharge(true);
    try { await api('/campagnes/sms/lancer', { method: 'POST', corps: { ...f, cle: cle.current } }); navigation.goBack(); }
    catch (e) { setErreur(e.statut === 402 ? 'Crédits SMS insuffisants. Rechargez vos crédits auprès de l’administration.' : e.message); setCharge(false); }
  }
  const pret = f.nom.trim() && f.message.trim().length >= 5 && f.province;
  return (
    <ScrollView style={{ backgroundColor: C.fond }} contentContainerStyle={{ padding: 16 }} keyboardShouldPersistTaps="handled">
      <Champ label="Nom de la campagne" value={f.nom} onChangeText={t => maj('nom', t)} placeholder="Ex. Réunion de quartier samedi" maxLength={150} />
      <Champ label="Message SMS" value={f.message} onChangeText={t => maj('message', t)} multiline maxLength={320} placeholder="Bonjour {nom}, …"
        aide={`${restant} caractères restants · écrivez {nom} pour personnaliser. Chaque envoi doit tenir dans un seul SMS.`} />
      <Selecteur label="Province" valeur={f.province} options={PROVINCES} onChange={v => maj('province', v)} />
      <Champ label="Secteur (facultatif)" value={f.secteur} onChangeText={t => maj('secteur', t)} placeholder="Commune, ville, territoire ou région" />
      <Selecteur label="Destinataires" valeur={f.role} options={ROLES} onChange={v => maj('role', v)} />
      <Erreur texte={erreur} />
      {devis ? (
        <Carte style={{ marginBottom: 14, borderWidth: 2, borderColor: devis.manque ? C.rouge : C.ok }}>
          <View style={s.l}><Text style={s.k}>Destinataires</Text><Text style={s.v}>{devis.destinataires.toLocaleString('fr-FR')}</Text></View>
          <View style={s.l}><Text style={s.k}>Crédits disponibles</Text><Text style={s.v}>{devis.credits_sms.toLocaleString('fr-FR')}</Text></View>
          <View style={s.l}><Text style={s.k}>Crédits à utiliser</Text><Text style={s.v}>{devis.destinataires.toLocaleString('fr-FR')}</Text></View>
          {devis.manque ? <Text style={{ color: C.rouge, fontWeight: '700', marginTop: 8 }}>Il manque {devis.manque.toLocaleString('fr-FR')} crédits.</Text>
            : <Text style={{ color: C.ok, fontWeight: '700', marginTop: 8 }}>Crédits suffisants : prêt à lancer.</Text>}
        </Carte>) : null}
      {!devis ? <Bouton titre="Estimer les destinataires" onPress={estimer} charge={charge} style={!pret && { opacity: 0.5 }} />
        : <Bouton titre={`Lancer l’envoi à ${devis.destinataires.toLocaleString('fr-FR')} personnes`} onPress={lancer} charge={charge} style={(devis.manque || !devis.destinataires) && { opacity: 0.5 }} />}
      <Text style={s.note}>Seuls les membres validés qui ont accepté de recevoir des messages sont contactés.</Text>
    </ScrollView>
  );
}
const s = StyleSheet.create({
  l: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 6 }, k: { color: C.doux }, v: { color: C.texte, fontWeight: '800' },
  note: { color: C.doux, textAlign: 'center', marginTop: 14, fontSize: 12, lineHeight: 17 }
});
