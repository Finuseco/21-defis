import React from 'react';
import { ActivityIndicator, Image, Pressable, StyleSheet, Text, View } from 'react-native';
import { C, R, ombre } from '../theme';
import { image } from '../api';

export function Bouton({ titre, onPress, charge, secondaire, style }) {
  return (
    <Pressable onPress={onPress} disabled={charge} accessibilityRole="button"
      style={({ pressed }) => [s.bouton, secondaire && s.boutonSec, pressed && { opacity: 0.85 }, charge && { opacity: 0.6 }, style]}>
      {charge ? <ActivityIndicator color={secondaire ? C.bleu : C.bleu} /> : <Text style={[s.boutonTxt, secondaire && { color: '#fff' }]}>{titre}</Text>}
    </Pressable>
  );
}
export function Avatar({ source, nom = '', taille = 44 }) {
  const initiales = nom.split(' ').map(x => x[0]).filter(Boolean).slice(0, 2).join('').toUpperCase();
  const base = { width: taille, height: taille, borderRadius: taille / 2 };
  return source
    ? <Image source={image(source)} style={[base, { backgroundColor: C.ligne }]} />
    : <View style={[base, s.avatar]}><Text style={{ color: '#fff', fontWeight: '700', fontSize: taille * 0.38 }}>{initiales || '?'}</Text></View>;
}
export const Carte = ({ children, style }) => <View style={[s.carte, style]}>{children}</View>;
export function Vide({ icone = '·', titre, texte }) {
  return <View style={s.vide}><Text style={{ fontSize: 40 }}>{icone}</Text><Text style={s.videT}>{titre}</Text>{texte ? <Text style={s.videP}>{texte}</Text> : null}</View>;
}
export const Erreur = ({ texte, reessayer }) => texte ? (
  <View style={s.erreur}><Text style={{ color: C.rouge, fontWeight: '600' }}>{texte}</Text>
    {reessayer ? <Pressable onPress={reessayer}><Text style={{ color: C.bleu2, fontWeight: '700', marginTop: 6 }}>Réessayer</Text></Pressable> : null}</View>) : null;
export const Pastille = ({ n }) => n > 0 ? <View style={s.pastille}><Text style={s.pastilleT}>{n > 99 ? '99+' : n}</Text></View> : null;

const s = StyleSheet.create({
  bouton: { backgroundColor: C.jaune, height: 54, borderRadius: R.m, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 20 },
  boutonSec: { backgroundColor: 'rgba(255,255,255,.14)', borderWidth: 1, borderColor: 'rgba(255,255,255,.4)' },
  boutonTxt: { color: C.bleu, fontSize: 16, fontWeight: '800', letterSpacing: 0.3 },
  avatar: { backgroundColor: C.bleu2, alignItems: 'center', justifyContent: 'center' },
  carte: { backgroundColor: C.carte, borderRadius: R.l, padding: 16, ...ombre },
  vide: { alignItems: 'center', padding: 40 },
  videT: { fontSize: 17, fontWeight: '700', color: C.texte, marginTop: 8, textAlign: 'center' },
  videP: { color: C.doux, textAlign: 'center', marginTop: 6, lineHeight: 20 },
  erreur: { backgroundColor: '#fdecee', borderRadius: R.s, padding: 12, margin: 16 },
  pastille: { minWidth: 20, height: 20, borderRadius: 10, backgroundColor: C.rouge, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 5 },
  pastilleT: { color: '#fff', fontSize: 11, fontWeight: '800' }
});
