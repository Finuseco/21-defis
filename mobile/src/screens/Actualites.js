import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, FlatList, Image, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { C, CATEGORIES, dateFr } from '../theme';
import { api, image } from '../api';
import { Carte, Erreur, Vide } from '../components/ui';

export default function Actualites({ navigation, route }) {
  const [cat, setCat] = useState(route.params?.cat || '');
  const [liste, setListe] = useState([]), [suivant, setSuivant] = useState(null), [charge, setCharge] = useState(true), [erreur, setErreur] = useState('');
  const enCours = useRef(0);

  const charger = useCallback(async (reset = true, avant = 0) => {
    const n = ++enCours.current;
    setCharge(true);
    try {
      const r = await api(`/articles?cat=${cat}&limit=15${avant ? `&avant=${avant}` : ''}`);
      if (n !== enCours.current) return;
      setListe(l => reset ? r.articles : [...l, ...r.articles]); setSuivant(r.suivant); setErreur('');
    } catch (e) { if (n === enCours.current) setErreur(e.message); }
    if (n === enCours.current) setCharge(false);
  }, [cat]);
  useEffect(() => { setListe([]); charger(true); }, [charger]);
  useEffect(() => { if (route.params?.cat !== undefined) setCat(route.params.cat); }, [route.params?.cat]);

  return (
    <View style={{ flex: 1, backgroundColor: C.fond }}>
      <View style={s.barre}><ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: 12 }}>
        {CATEGORIES.map(([k, l]) => (
          <Pressable key={k} onPress={() => setCat(k)} style={[s.puce, cat === k && s.puceOn]}><Text style={[s.puceT, cat === k && { color: C.bleu }]}>{l}</Text></Pressable>))}
      </ScrollView></View>
      <Erreur texte={erreur} reessayer={() => charger(true)} />
      <FlatList data={liste} keyExtractor={a => String(a.id)} contentContainerStyle={{ padding: 16 }}
        onEndReached={() => suivant && !charge && charger(false, suivant)} onEndReachedThreshold={0.4}
        onRefresh={() => charger(true)} refreshing={false}
        ListEmptyComponent={!charge && !erreur ? <Vide icone="📰" titre="Rien à lire pour le moment" texte="Les nouvelles publications apparaîtront ici." /> : null}
        ListFooterComponent={charge ? <ActivityIndicator color={C.bleu} style={{ margin: 20 }} /> : null}
        renderItem={({ item: a }) => (
          <Pressable onPress={() => navigation.navigate('Article', { id: a.id })} style={{ marginBottom: 14 }}>
            <Carte style={{ padding: 0, overflow: 'hidden' }}>
              {a.image ? <Image source={image(a.image)} style={s.img} /> : null}
              <View style={{ padding: 14 }}>
                <Text style={s.cat}>{(CATEGORIES.find(c => c[0] === a.categorie)?.[1] || a.categorie).toUpperCase()} · {dateFr(a.publie_le)}</Text>
                <Text style={s.titre}>{a.titre}</Text>
                {a.resume ? <Text style={s.resume} numberOfLines={2}>{a.resume}</Text> : null}
              </View>
            </Carte>
          </Pressable>)} />
    </View>
  );
}
const s = StyleSheet.create({
  barre: { backgroundColor: '#fff', paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: C.ligne },
  puce: { paddingHorizontal: 16, height: 36, borderRadius: 18, backgroundColor: '#eef2fb', justifyContent: 'center', marginHorizontal: 4 },
  puceOn: { backgroundColor: C.jaune }, puceT: { fontWeight: '700', color: C.doux },
  img: { width: '100%', height: 160, backgroundColor: C.ligne },
  cat: { color: C.rouge, fontSize: 11, fontWeight: '800', letterSpacing: 0.6 },
  titre: { fontSize: 17, fontWeight: '800', color: C.texte, marginTop: 5, lineHeight: 23 },
  resume: { color: C.doux, marginTop: 5, lineHeight: 19 }
});
