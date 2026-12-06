import React, { useState } from 'react';
import { StyleSheet, Text, TextInput, View } from 'react-native';
import { C, ROLES } from '../theme';
import { api } from '../api';
import { Avatar, Bouton, Carte, Erreur } from '../components/ui';

export default function Recherche({ navigation }) {
  const [numero, setNumero] = useState(''), [r, setR] = useState(null), [erreur, setErreur] = useState(''), [charge, setCharge] = useState(false);
  async function chercher() {
    setErreur(''); setR(null);
    if (!/^\d{1,18}$/.test(numero)) return setErreur('Saisissez un numéro de membre (chiffres uniquement).');
    setCharge(true);
    try { setR(await api('/membres/recherche?numero=' + numero)); } catch (e) { setErreur(e.message); }
    setCharge(false);
  }
  async function ecrire() {
    setCharge(true);
    try { const c = await api('/conversations', { method: 'POST', corps: { numero } }); navigation.replace('Discussion', { id: c.id, avec: c.avec }); }
    catch (e) { setErreur(e.message); setCharge(false); }
  }
  return (
    <View style={{ flex: 1, backgroundColor: C.fond, padding: 16 }}>
      <Text style={s.aide}>Entrez le numéro de membre d’un député ou d’un ambassadeur pour lui écrire.</Text>
      <TextInput style={s.champ} value={numero} onChangeText={t => setNumero(t.replace(/\D/g, ''))} keyboardType="number-pad" placeholder="Numéro de membre" placeholderTextColor="#9aa6c4" returnKeyType="search" onSubmitEditing={chercher} />
      <Bouton titre="Rechercher" onPress={chercher} charge={charge && !r} />
      <Erreur texte={erreur} />
      {r ? (
        <Carte style={{ marginTop: 18, alignItems: 'center' }}>
          <Avatar source={r.membre.photo} nom={r.membre.nom} taille={84} />
          <Text style={s.nom}>{r.membre.nom}</Text>
          <Text style={s.role}>{ROLES[r.membre.role] || 'Membre'} · {r.membre.province}</Text>
          <Text style={s.num}>N° {r.membre.numero}</Text>
          {r.peut_ecrire ? <Bouton titre="Écrire un message" onPress={ecrire} charge={charge} style={{ alignSelf: 'stretch', marginTop: 16 }} />
            : <Text style={s.refus}>Ce membre n’est ni député ni ambassadeur : il pourra vous écrire en premier.</Text>}
        </Carte>) : null}
    </View>
  );
}
const s = StyleSheet.create({
  aide: { color: C.doux, lineHeight: 21, marginBottom: 14 },
  champ: { height: 54, borderRadius: 16, backgroundColor: '#fff', paddingHorizontal: 18, fontSize: 18, marginBottom: 14, borderWidth: 1, borderColor: C.ligne, color: C.texte },
  nom: { fontSize: 21, fontWeight: '800', color: C.texte, marginTop: 12 }, role: { color: C.rouge, fontWeight: '700', marginTop: 4 }, num: { color: C.doux, marginTop: 4 },
  refus: { color: C.doux, textAlign: 'center', marginTop: 16, lineHeight: 20 }
});
