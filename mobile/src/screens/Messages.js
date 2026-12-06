import React, { useCallback, useState } from 'react';
import { FlatList, Pressable, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { Ionicons } from '@expo/vector-icons';
import { C, heure } from '../theme';
import { api } from '../api';
import { Avatar, Erreur, Pastille, Vide } from '../components/ui';

export default function Messages({ navigation }) {
  const [liste, setListe] = useState(null), [erreur, setErreur] = useState('');
  const charger = useCallback(async () => {
    try { setListe((await api('/conversations')).conversations); setErreur(''); } catch (e) { setErreur(e.message); }
  }, []);
  useFocusEffect(useCallback(() => { charger(); const t = setInterval(charger, 15000); return () => clearInterval(t); }, [charger]));
  return (
    <View style={{ flex: 1, backgroundColor: '#fff' }}>
      <Erreur texte={erreur} reessayer={charger} />
      <FlatList data={liste || []} keyExtractor={c => String(c.id)} onRefresh={charger} refreshing={false}
        ListEmptyComponent={liste ? <Vide icone="💬" titre="Aucune discussion" texte="Cherchez un député ou un ambassadeur par son numéro de membre pour lui écrire." /> : null}
        renderItem={({ item: c }) => (
          <Pressable onPress={() => navigation.navigate('Discussion', { id: c.id, avec: c.avec })} style={s.ligne}>
            <Avatar source={c.avec?.photo} nom={c.avec?.nom} taille={52} />
            <View style={{ flex: 1, marginHorizontal: 12 }}>
              <Text style={s.nom} numberOfLines={1}>{c.avec?.nom}</Text>
              <Text style={[s.dernier, c.non_lus > 0 && { color: C.texte, fontWeight: '700' }]} numberOfLines={1}>
                {c.dernier?.moi ? 'Vous : ' : ''}{c.dernier?.image && !c.dernier.texte ? '📷 Photo' : c.dernier?.texte}</Text>
            </View>
            <View style={{ alignItems: 'flex-end' }}><Text style={s.heure}>{c.dernier ? heure(c.dernier.cree_le) : ''}</Text><Pastille n={c.non_lus} /></View>
          </Pressable>)} />
      <Pressable style={s.fab} onPress={() => navigation.navigate('Recherche')} accessibilityLabel="Nouvelle discussion">
        <Ionicons name="create-outline" size={26} color={C.bleu} /></Pressable>
    </View>
  );
}
const s = StyleSheet.create({
  ligne: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: '#eef1f8' },
  nom: { fontSize: 16, fontWeight: '800', color: C.texte }, dernier: { color: C.doux, marginTop: 3 }, heure: { color: C.doux, fontSize: 12, marginBottom: 4 },
  fab: { position: 'absolute', right: 20, bottom: 24, width: 58, height: 58, borderRadius: 29, backgroundColor: C.jaune, alignItems: 'center', justifyContent: 'center', elevation: 6, shadowColor: '#000', shadowOpacity: 0.25, shadowRadius: 8, shadowOffset: { width: 0, height: 4 } }
});
