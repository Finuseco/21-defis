import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Image, Linking, ScrollView, Share, StyleSheet, Text, View } from 'react-native';
import { C, dateFr } from '../theme';
import { api, image, lienSite } from '../api';
import { Bouton, Erreur } from '../components/ui';

export default function Article({ route, navigation }) {
  const [a, setA] = useState(null), [erreur, setErreur] = useState('');
  useEffect(() => {
    api('/article?id=' + route.params.id).then(x => { setA(x); navigation.setOptions({ title: '' }); }).catch(e => setErreur(e.message));
  }, [route.params.id, navigation]);
  if (erreur) return <Erreur texte={erreur} />;
  if (!a) return <ActivityIndicator color={C.bleu} style={{ marginTop: 60 }} />;
  const paragraphes = String(a.contenu).split(/\n\s*\n/).filter(Boolean);
  return (
    <ScrollView style={{ backgroundColor: '#fff' }}>
      {a.image ? <Image source={image(a.image)} style={{ width: '100%', height: 230, backgroundColor: C.ligne }} /> : null}
      <View style={{ padding: 20 }}>
        <Text style={s.cat}>{a.categorie.toUpperCase()} · {dateFr(a.publie_le)}</Text>
        <Text style={s.titre}>{a.titre}</Text>
        {a.auteur ? <Text style={s.auteur}>Par {a.auteur}</Text> : null}
        {a.resume ? <Text style={s.chapeau}>{a.resume}</Text> : null}
        {paragraphes.map((p, i) => <Text key={i} style={s.p}>{p.trim()}</Text>)}
        {a.document ? <Bouton titre="Lire le magazine (PDF)" onPress={() => Linking.openURL(a.document)} style={{ marginTop: 18 }} /> : null}
        <Bouton titre="Partager" secondaire onPress={() => Share.share({ message: `${a.titre}\n${lienSite('article.html?id=' + a.id)}` })}
          style={{ marginTop: 12, backgroundColor: C.bleu }} />
      </View>
    </ScrollView>
  );
}
const s = StyleSheet.create({
  cat: { color: C.rouge, fontSize: 12, fontWeight: '800', letterSpacing: 0.6 },
  titre: { fontSize: 26, fontWeight: '800', color: C.texte, marginTop: 8, lineHeight: 33 },
  auteur: { color: C.doux, marginTop: 8 },
  chapeau: { fontSize: 17, fontWeight: '600', color: C.bleu, lineHeight: 25, marginTop: 16 },
  p: { fontSize: 16.5, lineHeight: 27, color: C.texte, marginTop: 16 }
});
