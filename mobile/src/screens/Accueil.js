import React, { useCallback, useState } from 'react';
import { Image, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { useFocusEffect } from '@react-navigation/native';
import { Ionicons } from '@expo/vector-icons';
import { C, R, ROLES, dateFr } from '../theme';
import { api, image } from '../api';
import { Avatar, Carte, Erreur, Pastille } from '../components/ui';

export default function Accueil({ navigation }) {
  const [d, setD] = useState(null), [erreur, setErreur] = useState(''), [rafraichit, setRafraichit] = useState(false);
  const charger = useCallback(async () => {
    try { setD(await api('/accueil')); setErreur(''); } catch (e) { setErreur(e.message); }
    setRafraichit(false);
  }, []);
  useFocusEffect(useCallback(() => { charger(); }, [charger]));

  const m = d?.membre, c = d?.compteurs;
  const menu = [
    ['newspaper-outline', 'Actualités', () => navigation.navigate('Actualites')],
    ['megaphone-outline', 'Annonces', () => navigation.navigate('Actualites', { cat: 'annonce' })],
    ['book-outline', 'Magazines', () => navigation.navigate('Actualites', { cat: 'magazine' })],
    ['chatbubbles-outline', 'Messages', () => navigation.navigate('Messages'), c?.messages],
    ...(d?.peut_ecrire_a_tous ? [['megaphone', 'Mes campagnes', () => navigation.navigate('Campagnes')]] : []),
    ['search-outline', 'Trouver un membre', () => navigation.navigate('Recherche')],
    ['notifications-outline', 'Notifications', () => navigation.navigate('Notifications'), c?.notifications]
  ];
  return (
    <ScrollView style={{ flex: 1, backgroundColor: C.fond }} refreshControl={<RefreshControl refreshing={rafraichit} onRefresh={() => { setRafraichit(true); charger(); }} tintColor={C.bleu} />}>
      <LinearGradient colors={[C.bleu, C.bleu2]} style={s.entete}>
        <View style={s.haut}>
          <Avatar source={m?.photo} nom={`${m?.prenom || ''} ${m?.nom || ''}`} taille={58} />
          <View style={{ flex: 1, marginLeft: 14 }}>
            <Text style={s.bonjour}>Bonjour,</Text>
            <Text style={s.nom} numberOfLines={1}>{m ? `${m.prenom} ${m.nom}` : '…'}</Text>
            {m ? <View style={s.role}><Text style={s.roleT}>{ROLES[m.role] || 'Membre'} · N° {m.numero}</Text></View> : null}
          </View>
          <Pressable onPress={() => navigation.navigate('Notifications')} style={s.cloche} accessibilityLabel="Notifications">
            <Ionicons name="notifications-outline" size={24} color="#fff" />
            {c?.notifications > 0 ? <View style={{ position: 'absolute', top: 2, right: 2 }}><Pastille n={c.notifications} /></View> : null}
          </Pressable>
        </View>
        <View style={s.stats}>
          {[[c?.abonnes, 'Abonnés'], [c?.parrainages, 'Parrainages'], [c?.messages, 'Non lus']].map(([n, l]) => (
            <View key={l} style={s.stat}><Text style={s.statN}>{n ?? '–'}</Text><Text style={s.statL}>{l}</Text></View>))}
        </View>
      </LinearGradient>

      <Erreur texte={erreur} reessayer={charger} />

      <View style={s.grille}>
        {menu.map(([icone, titre, action, n]) => (
          <Pressable key={titre} onPress={action} style={({ pressed }) => [s.tuile, pressed && { opacity: 0.8 }]}>
            <View style={s.icone}><Ionicons name={icone} size={26} color={C.bleu2} /></View>
            <Text style={s.tuileT}>{titre}</Text>
            {n > 0 ? <View style={{ position: 'absolute', top: 10, right: 10 }}><Pastille n={n} /></View> : null}
          </Pressable>
        ))}
      </View>

      <View style={s.sectionTete}>
        <Text style={s.section}>À la une</Text>
        <Pressable onPress={() => navigation.navigate('Actualites')}><Text style={s.voirTout}>Tout voir</Text></Pressable>
      </View>
      {d?.articles?.map(a => (
        <Pressable key={a.id} onPress={() => navigation.navigate('Article', { id: a.id })} style={{ marginHorizontal: 16, marginBottom: 14 }}>
          <Carte style={{ padding: 0, overflow: 'hidden' }}>
            {a.image ? <Image source={image(a.image)} style={s.une} /> : null}
            <View style={{ padding: 16 }}>
              <Text style={s.cat}>{a.categorie.toUpperCase()} · {dateFr(a.publie_le)}</Text>
              <Text style={s.titreA}>{a.titre}</Text>
              {a.resume ? <Text style={s.resume} numberOfLines={2}>{a.resume}</Text> : null}
            </View>
          </Carte>
        </Pressable>
      ))}
      <View style={{ height: 24 }} />
    </ScrollView>
  );
}
const s = StyleSheet.create({
  entete: { paddingTop: 56, paddingHorizontal: 20, paddingBottom: 26, borderBottomLeftRadius: 32, borderBottomRightRadius: 32 },
  haut: { flexDirection: 'row', alignItems: 'center' },
  bonjour: { color: 'rgba(255,255,255,.75)', fontSize: 13 },
  nom: { color: '#fff', fontSize: 21, fontWeight: '800' },
  role: { alignSelf: 'flex-start', backgroundColor: C.jaune, borderRadius: 20, paddingHorizontal: 10, paddingVertical: 3, marginTop: 5 },
  roleT: { color: C.bleu, fontSize: 11, fontWeight: '800' },
  cloche: { width: 44, height: 44, borderRadius: 22, backgroundColor: 'rgba(255,255,255,.14)', alignItems: 'center', justifyContent: 'center' },
  stats: { flexDirection: 'row', marginTop: 22, backgroundColor: 'rgba(255,255,255,.12)', borderRadius: R.m },
  stat: { flex: 1, alignItems: 'center', paddingVertical: 12 },
  statN: { color: '#fff', fontSize: 22, fontWeight: '800' },
  statL: { color: 'rgba(255,255,255,.75)', fontSize: 12, marginTop: 2 },
  grille: { flexDirection: 'row', flexWrap: 'wrap', paddingHorizontal: 11, marginTop: 18 },
  tuile: { width: '31.3%', margin: '1%', backgroundColor: '#fff', borderRadius: R.m, paddingVertical: 16, alignItems: 'center', shadowColor: C.bleu, shadowOpacity: 0.08, shadowRadius: 8, shadowOffset: { width: 0, height: 3 }, elevation: 2 },
  icone: { width: 48, height: 48, borderRadius: 24, backgroundColor: '#e8eefc', alignItems: 'center', justifyContent: 'center' },
  tuileT: { marginTop: 8, fontSize: 12, fontWeight: '700', color: C.texte, textAlign: 'center', paddingHorizontal: 4 },
  sectionTete: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginHorizontal: 20, marginTop: 22, marginBottom: 12 },
  section: { fontSize: 20, fontWeight: '800', color: C.bleu },
  voirTout: { color: C.bleu2, fontWeight: '700' },
  une: { width: '100%', height: 170, backgroundColor: C.ligne },
  cat: { color: C.rouge, fontSize: 11, fontWeight: '800', letterSpacing: 0.6 },
  titreA: { fontSize: 18, fontWeight: '800', color: C.texte, marginTop: 6, lineHeight: 24 },
  resume: { color: C.doux, marginTop: 6, lineHeight: 20 }
});
