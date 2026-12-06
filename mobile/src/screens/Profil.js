import React, { useState } from 'react';
import { Alert, ScrollView, StyleSheet, Text, View } from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import * as ImageManipulator from 'expo-image-manipulator';
import { C, ROLES, dateFr } from '../theme';
import { useAuth } from '../auth';
import { api } from '../api';
import { Avatar, Bouton, Carte, Erreur } from '../components/ui';

export default function Profil() {
  const { profil, recharger, sortir } = useAuth();
  const m = profil.membre, n = profil.nomination;
  const [erreur, setErreur] = useState(''), [charge, setCharge] = useState(false), [version, setVersion] = useState(0);

  /* Une seule photo par membre : le serveur remplace l'ancienne et supprime l'ancien fichier. On envoie un carré de 512 px (environ 60 Ko). */
  async function changerPhoto() {
    setErreur('');
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) return setErreur('Autorisez l’accès aux photos dans les réglages.');
    const r = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], allowsEditing: true, aspect: [1, 1], quality: 0.9 });
    if (r.canceled) return;
    setCharge(true);
    try {
      const p = await ImageManipulator.manipulateAsync(r.assets[0].uri, [{ resize: { width: 512, height: 512 } }], { compress: 0.7, format: ImageManipulator.SaveFormat.JPEG, base64: true });
      await api('/profil/photo', { method: 'POST', corps: { photo: 'data:image/jpeg;base64,' + p.base64 } });
      await recharger(); setVersion(v => v + 1);
    } catch (e) { setErreur(e.message); }
    setCharge(false);
  }
  const ligne = (l, v) => v ? <View style={s.ligne}><Text style={s.l}>{l}</Text><Text style={s.v}>{v}</Text></View> : null;
  return (
    <ScrollView style={{ backgroundColor: C.fond }} contentContainerStyle={{ padding: 16 }}>
      <Carte style={{ alignItems: 'center', paddingVertical: 26 }}>
        <Avatar key={version} source={m.photo ? m.photo + (m.photo.includes('?') ? '&' : '?') + 'v=' + version : null} nom={`${m.prenom} ${m.nom}`} taille={110} />
        <Text style={s.nom}>{m.prenom} {m.nom}</Text>
        <Text style={s.role}>{n ? n.titre : 'Membre'} · N° {m.numero}</Text>
        <Bouton titre="Changer ma photo" onPress={changerPhoto} charge={charge} style={{ marginTop: 16, alignSelf: 'stretch' }} />
        <Erreur texte={erreur} />
      </Carte>
      <Carte style={{ marginTop: 14 }}>
        {ligne('Province', m.province)}{ligne('Téléphone', m.telephone)}{ligne('E-mail', m.email)}
        {ligne('Code de parrainage', m.code)}{ligne('Membre depuis', m.valide_le ? dateFr(m.valide_le) : '')}
        {n ? ligne('Mission', `${ROLES[n.fonction] || n.fonction}${n.territoire ? ' · ' + n.territoire : ''}`) : null}
      </Carte>
      <Bouton titre="Se déconnecter" onPress={() => Alert.alert('Déconnexion', 'Voulez-vous vous déconnecter ?', [{ text: 'Annuler', style: 'cancel' }, { text: 'Se déconnecter', style: 'destructive', onPress: () => sortir() }])}
        style={{ marginTop: 18, backgroundColor: C.bleu }} secondaire />
      <Text style={s.pied}>CITOYENS POUR LE DÉVELOPPEMENT DURABLE</Text>
    </ScrollView>
  );
}
const s = StyleSheet.create({
  nom: { fontSize: 24, fontWeight: '800', color: C.texte, marginTop: 14 }, role: { color: C.rouge, fontWeight: '700', marginTop: 4 },
  ligne: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 11, borderBottomWidth: 1, borderBottomColor: '#eef1f8' },
  l: { color: C.doux }, v: { color: C.texte, fontWeight: '700', flexShrink: 1, marginLeft: 16, textAlign: 'right' },
  pied: { color: C.doux, textAlign: 'center', fontSize: 11, fontWeight: '800', letterSpacing: 1, marginTop: 26 }
});
