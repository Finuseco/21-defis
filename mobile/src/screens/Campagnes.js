import React, { useCallback, useState } from 'react';
import { Alert, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { useFocusEffect } from '@react-navigation/native';
import { Ionicons } from '@expo/vector-icons';
import { C, R, ombre, dateFr } from '../theme';
import { api } from '../api';
import { Bouton, Carte, Erreur, Vide } from '../components/ui';

const STATUTS = { brouillon: ['Brouillon', '#8a95b3'], en_cours: ['En cours', C.bleu2], terminee: ['Terminée', C.ok], annulee: ['Annulée', C.rouge] };

export default function Campagnes({ navigation }) {
  const [d, setD] = useState(null), [erreur, setErreur] = useState(''), [rafraichit, setRafraichit] = useState(false);
  const charger = useCallback(async () => {
    try { setD(await api('/activites')); setErreur(''); } catch (e) { setErreur(e.message); }
    setRafraichit(false);
  }, []);
  useFocusEffect(useCallback(() => { charger(); const t = setInterval(charger, 15000); return () => clearInterval(t); }, [charger]));

  function annuler(c) {
    Alert.alert('Annuler la campagne ?', `« ${c.nom} » : les SMS non encore envoyés seront annulés et leurs crédits restitués.`, [
      { text: 'Non', style: 'cancel' },
      { text: 'Annuler la campagne', style: 'destructive', onPress: async () => { try { await api('/campagnes/annuler', { method: 'POST', corps: { id: c.id } }); charger(); } catch (e) { setErreur(e.message); } } }]);
  }
  const r = d?.reseau;
  return (
    <ScrollView style={{ flex: 1, backgroundColor: C.fond }} refreshControl={<RefreshControl refreshing={rafraichit} onRefresh={() => { setRafraichit(true); charger(); }} tintColor={C.bleu} />}>
      <LinearGradient colors={[C.bleu, C.bleu2]} style={s.haut}>
        <Text style={s.petit}>Crédits SMS disponibles</Text>
        <Text style={s.credits}>{d ? d.credits_sms.toLocaleString('fr-FR') : '–'}</Text>
        <View style={s.kpis}>
          {[[r?.abonnes, 'Abonnés'], [r?.parrainages, 'Parrainages'], [r?.affilies, 'Affiliés']].map(([n, l]) => (
            <View key={l} style={s.kpi}><Text style={s.kpiN}>{n ?? '–'}</Text><Text style={s.kpiL}>{l}</Text></View>))}
        </View>
      </LinearGradient>
      <View style={{ padding: 16 }}>
        <Bouton titre="＋  Nouvelle campagne SMS" onPress={() => navigation.navigate('NouvelleCampagne')} />
        <Erreur texte={erreur} reessayer={charger} />
        <Text style={s.titre}>Mes campagnes</Text>
        {d && !d.campagnes.length ? <Vide icone="📣" titre="Aucune campagne" texte="Écrivez à vos abonnés et à votre réseau : annonces, réunions, rappels." /> : null}
        {d?.campagnes.map(c => {
          const [lib, couleur] = STATUTS[c.statut] || [c.statut, C.doux];
          const pct = c.total ? Math.min(100, Math.round(((c.envoyes + c.echecs) / c.total) * 100)) : 0;
          return (
            <Carte key={c.id} style={{ marginBottom: 12 }}>
              <View style={s.ligne}><Text style={s.nom} numberOfLines={1}>{c.nom}</Text><View style={[s.puce, { backgroundColor: couleur }]}><Text style={s.puceT}>{lib}</Text></View></View>
              <Text style={s.meta}>{dateFr(c.cree_le)} · {c.ciblage_sms?.province}{c.ciblage_sms?.secteur ? ' · ' + c.ciblage_sms.secteur : ''}</Text>
              <View style={s.barre}><View style={[s.rempli, { width: pct + '%', backgroundColor: c.statut === 'annulee' ? '#c4cbdd' : C.ok }]} /></View>
              <View style={s.ligne}>
                <Text style={s.compte}><Text style={{ fontWeight: '800', color: C.ok }}>{c.envoyes}</Text> envoyés  ·  <Text style={{ fontWeight: '800', color: c.echecs ? C.rouge : C.doux }}>{c.echecs}</Text> échecs  ·  {c.total} au total</Text>
              </View>
              {c.statut === 'en_cours' ? <Pressable onPress={() => annuler(c)} style={{ marginTop: 10 }}><Text style={{ color: C.rouge, fontWeight: '700' }}>Annuler cette campagne</Text></Pressable> : null}
            </Carte>);
        })}
      </View>
    </ScrollView>
  );
}
const s = StyleSheet.create({
  haut: { paddingHorizontal: 20, paddingTop: 22, paddingBottom: 24, borderBottomLeftRadius: 28, borderBottomRightRadius: 28 },
  petit: { color: 'rgba(255,255,255,.78)', fontSize: 13 }, credits: { color: C.jaune, fontSize: 46, fontWeight: '900', marginTop: 2 },
  kpis: { flexDirection: 'row', marginTop: 14, backgroundColor: 'rgba(255,255,255,.12)', borderRadius: R.m },
  kpi: { flex: 1, alignItems: 'center', paddingVertical: 11 }, kpiN: { color: '#fff', fontSize: 20, fontWeight: '800' }, kpiL: { color: 'rgba(255,255,255,.75)', fontSize: 12 },
  titre: { fontSize: 20, fontWeight: '800', color: C.bleu, marginTop: 22, marginBottom: 12 },
  ligne: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  nom: { flex: 1, fontSize: 16, fontWeight: '800', color: C.texte, marginRight: 8 }, meta: { color: C.doux, marginTop: 4, fontSize: 13 },
  puce: { borderRadius: 12, paddingHorizontal: 10, paddingVertical: 3 }, puceT: { color: '#fff', fontSize: 11, fontWeight: '800' },
  barre: { height: 8, borderRadius: 4, backgroundColor: '#e6eaf5', marginVertical: 12, overflow: 'hidden' }, rempli: { height: 8, borderRadius: 4 },
  compte: { color: C.doux, fontSize: 13 }
});
