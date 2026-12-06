import React from 'react';
import { ActivityIndicator, Image, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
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

export function Champ({ label, aide, erreur, style, ...props }) {
  return (
    <View style={{ marginBottom: 14 }}>
      {label ? <Text style={s.label}>{label}</Text> : null}
      <TextInput placeholderTextColor="#9aa6c4" {...props} style={[s.champ, props.multiline && { height: 120, paddingTop: 14, textAlignVertical: 'top' }, erreur && { borderColor: C.rouge }, style]} />
      {aide ? <Text style={s.aide}>{aide}</Text> : null}
    </View>
  );
}
/* Liste déroulante en ligne : fonctionne de la même façon sur iOS et Android, sans fenêtre modale. */
export function Selecteur({ label, valeur, options, onChange, placeholder = 'Choisir…' }) {
  const [ouvert, setOuvert] = React.useState(false);
  const courant = options.find(o => (Array.isArray(o) ? o[0] : o) === valeur);
  return (
    <View style={{ marginBottom: 14 }}>
      {label ? <Text style={s.label}>{label}</Text> : null}
      <Pressable onPress={() => setOuvert(!ouvert)} style={[s.champ, { justifyContent: 'center' }]}>
        <Text style={{ fontSize: 16, color: courant ? C.texte : '#9aa6c4' }}>{courant ? (Array.isArray(courant) ? courant[1] : courant) : placeholder}</Text>
      </Pressable>
      {ouvert ? (
        <View style={s.liste}><ScrollView nestedScrollEnabled style={{ maxHeight: 220 }}>
          {options.map(o => { const [v, l] = Array.isArray(o) ? o : [o, o]; return (
            <Pressable key={v} onPress={() => { onChange(v); setOuvert(false); }} style={[s.option, v === valeur && { backgroundColor: '#e8eefc' }]}>
              <Text style={{ fontSize: 16, color: C.texte, fontWeight: v === valeur ? '800' : '400' }}>{l}</Text></Pressable>); })}
        </ScrollView></View>) : null}
    </View>
  );
}
export function Case({ coche, onChange, children }) {
  return (
    <Pressable onPress={() => onChange(!coche)} style={{ flexDirection: 'row', alignItems: 'flex-start', marginBottom: 12 }} accessibilityRole="checkbox" accessibilityState={{ checked: coche }}>
      <View style={[s.case, coche && { backgroundColor: C.bleu2, borderColor: C.bleu2 }]}>{coche ? <Text style={{ color: '#fff', fontWeight: '900', fontSize: 14 }}>✓</Text> : null}</View>
      <Text style={{ flex: 1, color: C.texte, lineHeight: 21, marginLeft: 12 }}>{children}</Text>
    </Pressable>
  );
}

const s = StyleSheet.create({
  label: { color: C.bleu, fontWeight: '700', marginBottom: 6, fontSize: 13 },
  champ: { minHeight: 52, borderRadius: R.m, backgroundColor: '#fff', paddingHorizontal: 16, fontSize: 16, color: C.texte, borderWidth: 1, borderColor: C.ligne },
  aide: { color: C.doux, fontSize: 12, marginTop: 5, lineHeight: 17 },
  liste: { backgroundColor: '#fff', borderRadius: R.m, borderWidth: 1, borderColor: C.ligne, marginTop: 6, overflow: 'hidden' },
  option: { paddingHorizontal: 16, paddingVertical: 13 },
  case: { width: 24, height: 24, borderRadius: 7, borderWidth: 2, borderColor: C.ligne, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center', marginTop: 1 },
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
