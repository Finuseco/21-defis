import React, { useCallback, useState } from 'react';
import { FlatList, Pressable, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { Ionicons } from '@expo/vector-icons';
import { C, dateFr, heure } from '../theme';
import { api } from '../api';
import { cible } from '../push';
import { Erreur, Vide } from '../components/ui';

const ICONES = { article: 'newspaper', abonne: 'person-add', message: 'chatbubble' };

export default function Notifications({ navigation }) {
  const [liste, setListe] = useState(null), [erreur, setErreur] = useState('');
  const charger = useCallback(async () => {
    try { setListe((await api('/notifications')).notifications); setErreur(''); } catch (e) { setErreur(e.message); }
  }, []);
  useFocusEffect(useCallback(() => { charger(); }, [charger]));
  async function ouvrir(n) {
    api('/notifications/lues', { method: 'POST', corps: { id: n.id } }).catch(() => {});
    const c = cible(n.donnees);
    if (c && c[0] !== 'Notifications') navigation.navigate(c[0], c[1]);
  }
  return (
    <View style={{ flex: 1, backgroundColor: '#fff' }}>
      <Erreur texte={erreur} reessayer={charger} />
      <Pressable onPress={async () => { await api('/notifications/lues', { method: 'POST', corps: {} }).catch(() => {}); charger(); }} style={{ padding: 14, alignItems: 'flex-end' }}>
        <Text style={{ color: C.bleu2, fontWeight: '700' }}>Tout marquer comme lu</Text></Pressable>
      <FlatList data={liste || []} keyExtractor={n => String(n.id)} onRefresh={charger} refreshing={false}
        ListEmptyComponent={liste ? <Vide icone="🔔" titre="Aucune notification" /> : null}
        renderItem={({ item: n }) => (
          <Pressable onPress={() => ouvrir(n)} style={[s.ligne, !n.lue && { backgroundColor: '#f1f5ff' }]}>
            <View style={s.ico}><Ionicons name={ICONES[n.type] || 'notifications'} size={20} color={C.bleu2} /></View>
            <View style={{ flex: 1 }}>
              <Text style={s.titre} numberOfLines={2}>{n.titre}</Text>
              {n.corps ? <Text style={s.corps} numberOfLines={2}>{n.corps}</Text> : null}
              <Text style={s.date}>{dateFr(n.cree_le)} · {heure(n.cree_le)}</Text>
            </View>
            {!n.lue ? <View style={s.point} /> : null}
          </Pressable>)} />
    </View>
  );
}
const s = StyleSheet.create({
  ligne: { flexDirection: 'row', padding: 16, borderBottomWidth: 1, borderBottomColor: '#eef1f8', alignItems: 'center' },
  ico: { width: 42, height: 42, borderRadius: 21, backgroundColor: '#e8eefc', alignItems: 'center', justifyContent: 'center', marginRight: 12 },
  titre: { fontWeight: '800', fontSize: 15, color: C.texte }, corps: { color: C.doux, marginTop: 2 }, date: { color: C.doux, fontSize: 12, marginTop: 4 },
  point: { width: 10, height: 10, borderRadius: 5, backgroundColor: C.rouge, marginLeft: 8 }
});
